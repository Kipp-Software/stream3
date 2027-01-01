import { OperationError } from "@stream3/workflows/errors";
import { flag, id, invalid, list, object, text } from "./connector-values.ts";
import {
  accepted,
  page,
  stale,
  type Channel,
  type LocalOperation,
  type StudioClient,
  type Packet,
} from "./studio-channel.ts";

function destination(
  op: Extract<
    LocalOperation,
    { type: "meld-browser" | "meld-media" | "meld-text" }
  >,
) {
  if (op.type === "meld-text") return ["text", op.text] as const;
  const media = op.type === "meld-media";
  const value = media ? op.mediaSource : op.url;
  const url = URL.parse(value);
  if (
    !url ||
    url.username ||
    url.password ||
    (media
      ? url.protocol !== "file:" || !!url.hostname
      : !["https:", "http:"].includes(url.protocol))
  )
    throw new OperationError(
      "failure",
      media
        ? "Enter a local file URL for the media layer."
        : "Enter an HTTP or HTTPS browser URL without credentials.",
    );
  return [media ? "mediaSource" : "url", url.href] as const;
}
function goal(state: "on" | "off" | "toggle", current: unknown) {
  const value = flag(current);
  return state === "toggle" ? !value : state === "on";
}
// Qt WebChannel sends an indexed meta-object, then batched property deltas.
// Resolve methods and properties by name on every new connection.
const qt = { update: 2, init: 3, idle: 4, invoke: 6, response: 10 };
export function meldClient({ send, exchange, emit }: Channel): StudioClient {
  const methods = new Map<string, number>();
  const properties = new Map<string, number>();
  let streaming = false,
    recording = false;
  let items: Record<string, Packet> = {};
  let sequence = 0;
  const rows = (kind: string, parent?: string) =>
    Object.entries(items).filter(
      ([, row]) =>
        row.type === kind && (parent === undefined || row.parent === parent),
    );
  const current = () => rows("scene").find(([, row]) => row.current)?.[0] ?? "";
  function layerIdentity(idValue: unknown) {
    if (typeof idValue !== "string") return undefined;
    const layer = items[idValue];
    if (
      layer?.type !== "layer" ||
      typeof layer.parent !== "string" ||
      items[layer.parent]?.type !== "scene"
    )
      return undefined;
    return { scene_id: layer.parent, layer_id: idValue };
  }
  function update(values: Packet, initial = false) {
    const stream = values[properties.get("isStreaming")!];
    const record = values[properties.get("isRecording")!];
    const session = values[properties.get("session")!];
    if (stream !== undefined) {
      const active = flag(stream);
      if (!initial && streaming !== active) emit("streaming", { active });
      streaming = active;
    }
    if (record !== undefined) {
      const active = flag(record);
      if (!initial && recording !== active) emit("recording", { active });
      recording = active;
    }
    if (session !== undefined) {
      const previous = items,
        scene = current();
      items = Object.fromEntries(
        Object.entries(object(object(session).items)).map(([key, row]) => [
          id(key),
          object(row),
        ]),
      );
      if (initial) return;
      const selected = current();
      if (selected && scene !== selected)
        emit("scene", {
          scene_id: selected,
          scene_name: text(items[selected]!.name),
        });
      for (const [key, item] of Object.entries(items)) {
        const prior = previous[key];
        if (!prior || prior.type !== item.type || prior.parent !== item.parent)
          continue;
        if (item.type === "layer" && prior.visible !== item.visible)
          emit("visibility", {
            scene_id: id(item.parent),
            layer_id: key,
            visible: flag(item.visible),
          });
        if (item.type === "track") {
          const fields = { ...layerIdentity(item.parent), track_id: key };
          if (
            typeof prior.muted === "boolean" &&
            typeof item.muted === "boolean" &&
            prior.muted !== item.muted
          )
            emit("mute", { ...fields, muted: item.muted });
          if (
            typeof prior.monitoring === "boolean" &&
            typeof item.monitoring === "boolean" &&
            prior.monitoring !== item.monitoring
          )
            emit("monitor", { ...fields, monitoring: item.monitoring });
        }
        if (
          item.type === "effect" &&
          typeof prior.enabled === "boolean" &&
          typeof item.enabled === "boolean" &&
          prior.enabled !== item.enabled
        ) {
          const layer = layerIdentity(item.parent);
          if (layer)
            emit("effect", { ...layer, effect_id: key, enabled: item.enabled });
        }
      }
    }
  }
  async function apply(
    name: string,
    args: (string | boolean)[],
    confirmed: () => boolean,
  ) {
    if (confirmed()) return accepted;
    const method = methods.get(name);
    if (method === undefined)
      throw new OperationError(
        "failure",
        "This Meld version does not expose " + name + ".",
      );
    // A void Qt response only means the slot returned. Confirm the actual
    // property change even if it arrives after the method response.
    await exchange(
      { type: qt.invoke, object: "meld", method, args, id: ++sequence },
      (p) => p.type === qt.update && confirmed(),
      true,
    );
    return accepted;
  }
  return {
    async start() {
      const reply = await exchange(
        { type: qt.init, id: ++sequence },
        (p) => p.type === qt.response && p.id === sequence,
      );
      const model = object(object(reply.data).meld);
      for (const value of list(model.methods)) {
        const [name, index] = list(value);
        if (typeof index === "number") methods.set(id(name), index);
      }
      const initial: Packet = {};
      for (const value of list(model.properties)) {
        const [index, name, , current] = list(value);
        if (typeof index !== "number") invalid();
        properties.set(id(name), index);
        initial[index] = current;
      }
      for (const name of ["session", "isRecording", "isStreaming"])
        if (!properties.has(name)) invalid();
      update(initial, true);
      send({ type: qt.idle });
    },
    receive(packet) {
      if (packet.type !== qt.update) return;
      for (const change of list(packet.data).map(object))
        if (change.object === "meld" && change.properties)
          update(object(change.properties));
      send({ type: qt.idle });
    },
    async execute(op) {
      if ("sceneId" in op && items[op.sceneId]?.type !== "scene") stale();
      if ("layerId" in op && layerIdentity(op.layerId)?.scene_id !== op.sceneId)
        stale();
      switch (op.type) {
        case "meld-status":
          return { streaming, recording, sceneId: current() };
        case "meld-scenes":
          return page(
            rows("scene").map(([id, r]) => ({
              id,
              name: text(r.name),
              active: flag(r.current),
            })),
            op,
          );
        case "meld-layers":
          return page(
            rows("layer", op.sceneId).map(([id, r]) => ({
              id,
              name: text(r.name),
              active: flag(r.visible),
            })),
            op,
          );
        case "meld-effects":
        case "meld-layer-tracks":
        case "meld-tracks": {
          const effects = op.type === "meld-effects";
          return page(
            rows(
              effects ? "effect" : "track",
              op.type === "meld-tracks" ? undefined : op.layerId,
            ).map(([id, r]) => ({
              id,
              name: text(r.name),
              active: flag(effects ? r.enabled : r.muted),
            })),
            op,
          );
        }
        case "meld-browser":
        case "meld-media":
        case "meld-text": {
          const [key, value] = destination(op);
          if (typeof items[op.layerId]?.[key] !== "string")
            throw new OperationError(
              "failure",
              "The selected layer does not expose " +
                key +
                " on this version of Meld.",
            );
          return apply(
            "setProperty",
            [op.layerId, key, value],
            () =>
              layerIdentity(op.layerId)?.scene_id === op.sceneId &&
              items[op.layerId]?.[key] === value,
          );
        }
        case "meld-effect": {
          const effect = items[op.effectId];
          if (
            effect?.type !== "effect" ||
            effect.parent !== op.layerId ||
            typeof effect.enabled !== "boolean"
          )
            return stale();
          const enabled = goal(op.state, effect.enabled);
          return apply(
            "toggleEffect",
            [op.sceneId, op.layerId, op.effectId],
            () =>
              layerIdentity(op.layerId)?.scene_id === op.sceneId &&
              items[op.effectId]?.type === "effect" &&
              items[op.effectId]?.parent === op.layerId &&
              items[op.effectId]?.enabled === enabled,
          );
        }
        case "meld-scene":
          return apply(
            "showScene",
            [op.sceneId],
            () => current() === op.sceneId,
          );
        case "meld-visibility": {
          const item = items[op.layerId];
          if (
            item?.type !== "layer" ||
            item.parent !== op.sceneId ||
            typeof item.visible !== "boolean"
          )
            stale();
          const direct = methods.has("setProperty");
          return apply(
            direct ? "setProperty" : "toggleLayer",
            direct
              ? [op.layerId, "visible", op.visible]
              : [op.sceneId, op.layerId],
            () =>
              items[op.layerId]?.parent === op.sceneId &&
              items[op.layerId]?.visible === op.visible,
          );
        }
        case "meld-monitor":
        case "meld-layer-mute":
        case "meld-mute": {
          const item = items[op.trackId];
          const monitor = op.type === "meld-monitor";
          const key = monitor ? "monitoring" : "muted";
          if (
            item?.type !== "track" ||
            typeof item[key] !== "boolean" ||
            (op.type === "meld-layer-mute" && item.parent !== op.layerId)
          )
            return stale();
          const active =
            op.type === "meld-mute" ? op.muted : goal(op.state, item[key]);
          return apply(
            monitor ? "toggleMonitor" : "toggleMute",
            [op.trackId],
            () =>
              items[op.trackId]?.type === "track" &&
              items[op.trackId]?.parent === item.parent &&
              (op.type !== "meld-layer-mute" ||
                layerIdentity(op.layerId)?.scene_id === op.sceneId) &&
              items[op.trackId]?.[key] === active,
          );
        }
        case "meld-stream":
          return apply("toggleStream", [], () => streaming === op.active);
        case "meld-record":
          return apply("toggleRecord", [], () => recording === op.active);
        default:
          return stale();
      }
    },
  };
}
