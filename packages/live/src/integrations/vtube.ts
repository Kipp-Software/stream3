import type { AutomationRuntimeFields } from "@stream3/contracts";
import { randomUUID } from "node:crypto";
import { OperationError, RequestError } from "@stream3/workflows/errors";
import type { PluginWebhookVault } from "../plugins/vault.ts";
import {
  count,
  flag,
  id,
  invalid,
  list,
  object,
  text,
} from "./connector-values.ts";
import {
  accepted,
  page,
  stale,
  type Channel,
  type LocalOperation,
  type StudioClient,
  type Packet,
} from "./studio-channel.ts";

const plugin = { pluginName: "stream3", pluginDeveloper: "Kipp Software" };
const reference = "integration:vtube:authorization";
const subscriptions = [
  "ModelLoadedEvent",
  "HotkeyTriggeredEvent",
  "ExpressionToggledEvent",
  "TrackingStatusChangedEvent",
  "BackgroundChangedEvent",
  "ModelConfigChangedEvent",
  "ModelAnimationEvent",
  "ItemEvent",
  "ModelClickedEvent",
];
const required = new Set([
  "ModelLoadedEvent",
  "HotkeyTriggeredEvent",
  "TrackingStatusChangedEvent",
  "BackgroundChangedEvent",
]);
function eventConfig(name: string) {
  switch (name) {
    case "ExpressionToggledEvent":
      return {
        ignoreLive2DItems: true,
        sendAllActiveStatesOnSubscription: false,
      };
    case "ModelAnimationEvent":
      return { ignoreLive2DItems: true, ignoreIdleAnimations: false };
    case "ModelClickedEvent":
      return { onlyClicksOnModel: true };
    default:
      return {};
  }
}
function finite(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : invalid();
}
function position(value: unknown) {
  const point = object(value);
  return { position_x: finite(point.x), position_y: finite(point.y) };
}
function meshMatcher(
  op: Extract<LocalOperation, { type: "vtube-tint-meshes" }>,
) {
  const { meshFilter, meshTargets } = op;
  const filters = {
    name: "nameExact",
    "name-contains": "nameContains",
    tag: "tagExact",
    "tag-contains": "tagContains",
    number: "artMeshNumber",
  };
  const targets =
    meshFilter === "number"
      ? meshTargets.map((value) => {
          if (
            !/^(?:0|[1-9][0-9]{0,9})$/u.test(value) ||
            Number(value) > 2147483647
          )
            throw new OperationError(
              "failure",
              "Use one non-negative mesh number per entry.",
            );
          return Number(value);
        })
      : meshTargets;
  return { tintAll: false, [filters[meshFilter]]: targets };
}
export function avatarClient(
  { exchange, emit }: Channel,
  vault: PluginWebhookVault,
): StudioClient {
  let changes = 0;
  async function call(name: string, data: Packet = {}, write = false) {
    const requestID = randomUUID();
    const packet = await exchange(
      {
        apiName: "VTubeStudioPublicAPI",
        apiVersion: "1.0",
        requestID,
        messageType: name + "Request",
        data,
      },
      (p) =>
        p.requestID === requestID &&
        (p.messageType === name + "Response" || p.messageType === "APIError"),
      write,
    );
    if (
      packet.apiName !== "VTubeStudioPublicAPI" ||
      packet.apiVersion !== "1.0"
    )
      invalid();
    if (packet.messageType === "APIError") {
      const code = object(packet.data).errorID;
      if (
        code === 950 &&
        name === "EventSubscription" &&
        !required.has(String(data.eventName))
      )
        return { unsupported: true };
      if (
        name.startsWith("Authentication") ||
        code === 1 ||
        code === 8 ||
        code === 50
      )
        throw new RequestError(
          "Approve stream3 in VTube Studio and restart the connection.",
          401,
        );
      throw new OperationError(
        "failure",
        "VTube Studio declined " +
          name +
          ". Check the avatar and plugin permissions.",
      );
    }
    return object(packet.data);
  }
  const authenticate = async (authenticationToken: string) =>
    flag(
      (await call("Authentication", { ...plugin, authenticationToken }))
        .authenticated,
    );
  return {
    async start() {
      const token = await vault.read(reference);
      if (!token || !(await authenticate(token))) {
        const result = await call("AuthenticationToken", plugin);
        const issued = text(result.authenticationToken, 8192);
        if (!issued || !(await authenticate(issued)))
          throw new RequestError("VTube Studio approval required.", 401);
        await vault.write(reference, issued);
      }
      for (const eventName of subscriptions) {
        const result = await call("EventSubscription", {
          eventName,
          subscribe: true,
          config: eventConfig(eventName),
        });
        if (
          !result.unsupported &&
          !list(result.subscribedEvents).includes(eventName)
        )
          invalid();
      }
    },
    receive(packet) {
      if (
        packet.apiName !== "VTubeStudioPublicAPI" ||
        packet.apiVersion !== "1.0" ||
        !subscriptions.includes(String(packet.messageType))
      )
        return;
      const d = object(packet.data);
      switch (packet.messageType) {
        case "ModelLoadedEvent":
          changes++;
          return emit("model", {
            model_id: text(d.modelID),
            model_name: text(d.modelName),
            loaded: flag(d.modelLoaded),
          });
        case "ModelConfigChangedEvent":
          changes++;
          return emit("configuration", {
            model_id: id(d.modelID),
            model_name: text(d.modelName),
            hotkeys_changed: flag(d.hotkeyConfigChanged),
          });
        case "ModelAnimationEvent":
          if (d.isLive2DItem) return;
          return emit("animation", {
            model_id: id(d.modelID),
            model_name: text(d.modelName),
            animation_event: id(d.animationEventType),
            animation_name: id(d.animationName),
            ...(d.animationEventData === undefined
              ? {}
              : { animation_data: text(d.animationEventData, 2000) }),
            idle: flag(d.isIdleAnimation),
            time_seconds: finite(d.animationEventTime),
            length_seconds: finite(d.animationLength),
          });
        case "ItemEvent":
          return emit("item", {
            item_id: id(d.itemInstanceID),
            item_file: id(d.itemFileName),
            item_event: id(d.itemEventType),
            ...position(d.itemPosition),
          });
        case "ModelClickedEvent": {
          if (!d.modelLoaded || !d.modelWasClicked) return;
          const modelId = id(d.loadedModelID);
          const hits = list(d.artMeshHits).map(object);
          const top = hits.find((hit) => hit.artMeshOrder === 0);
          const info = top && object(top.hitInfo);
          if (info && info.modelID !== modelId) invalid();
          return emit("click", {
            model_id: modelId,
            model_name: text(d.loadedModelName),
            mouse_button: count(d.mouseButtonID),
            ...position(d.clickPosition),
            mesh_count: count(d.clickedArtMeshCount),
            ...(info ? { top_mesh_id: id(info.artMeshID) } : {}),
          });
        }
        case "HotkeyTriggeredEvent":
          if (!d.isLive2DItem)
            emit("hotkey", {
              model_id: text(d.modelID),
              hotkey_id: id(d.hotkeyID),
              hotkey_name: text(d.hotkeyName),
              by_api: flag(d.hotkeyTriggeredByAPI),
            });
          return;
        case "ExpressionToggledEvent":
          if (!d.isLive2DItem && !d.justLoaded)
            emit("expression", {
              model_id: id(d.modelID),
              expression_file: id(d.expressionFile),
              active: flag(d.active),
            });
          return;
        case "TrackingStatusChangedEvent":
          return emit("tracking", {
            face: flag(d.faceFound),
            left_hand: flag(d.leftHandFound),
            right_hand: flag(d.rightHandFound),
          });
        case "BackgroundChangedEvent":
          return emit("background", {
            background_name: text(d.backgroundName),
          });
      }
    },
    async execute(op): Promise<AutomationRuntimeFields> {
      switch (op.type) {
        case "vtube-current": {
          const d = await call("CurrentModel");
          return {
            modelId: text(d.modelID),
            modelName: text(d.modelName),
            loaded: flag(d.modelLoaded),
            ...(d.hasPhysicsFile === undefined
              ? {}
              : { hasPhysicsFile: flag(d.hasPhysicsFile) }),
            ...(d.numberOfTextures === undefined
              ? {}
              : { textureCount: count(d.numberOfTextures) }),
            ...(d.textureResolution === undefined
              ? {}
              : { textureResolution: count(d.textureResolution) }),
            ...(d.numberOfLive2DArtmeshes === undefined
              ? {}
              : { meshCount: count(d.numberOfLive2DArtmeshes) }),
            ...(d.numberOfLive2DParameters === undefined
              ? {}
              : { parameterCount: count(d.numberOfLive2DParameters) }),
          };
        }
        case "vtube-position":
        case "vtube-move":
        case "vtube-meshes":
        case "vtube-tags":
        case "vtube-tint-meshes":
        case "vtube-tint": {
          const epoch = changes;
          const current = await call("CurrentModel");
          if (
            !flag(current.modelLoaded) ||
            current.modelID !== op.modelId ||
            changes !== epoch
          )
            stale();
          if (op.type === "vtube-meshes" || op.type === "vtube-tags") {
            const mesh = await call("ArtMeshList");
            if (!flag(mesh.modelLoaded) || changes !== epoch) stale();
            // ArtMeshList omits the model ID. Check both sides of the read.
            const latest = await call("CurrentModel");
            if (
              !flag(latest.modelLoaded) ||
              latest.modelID !== op.modelId ||
              changes !== epoch
            )
              stale();
            const names = list(
              op.type === "vtube-meshes" ? mesh.artMeshNames : mesh.artMeshTags,
            );
            return page(
              names.map((v) => ({ id: id(v), name: id(v), active: false })),
              op,
            );
          }
          if (op.type === "vtube-position") {
            const { positionX, positionY, rotation, size } = object(
              current.modelPosition,
            );
            if (
              typeof positionX !== "number" ||
              typeof positionY !== "number" ||
              typeof rotation !== "number" ||
              typeof size !== "number" ||
              ![positionX, positionY, rotation, size].every(Number.isFinite)
            )
              return invalid();
            return {
              modelId: op.modelId,
              positionX,
              positionY,
              rotation,
              size,
            };
          }
          if (op.type === "vtube-move") {
            const {
              positionX,
              positionY,
              rotation,
              size,
              timeInSeconds,
              relative,
            } = op;
            await call(
              "MoveModel",
              {
                timeInSeconds,
                valuesAreRelativeToModel: relative,
                positionX,
                positionY,
                rotation,
                size,
              },
              true,
            );
            return accepted;
          }
          const { colorR, colorG, colorB, colorA, lightingMix } = op;
          const result = await call(
            "ColorTint",
            {
              colorTint: {
                colorR,
                colorG,
                colorB,
                colorA,
                mixWithSceneLightingColor: lightingMix,
              },
              artMeshMatcher:
                op.type === "vtube-tint" ? { tintAll: true } : meshMatcher(op),
            },
            true,
          );
          return { matchedArtMeshes: count(result.matchedArtMeshes) };
        }
        case "vtube-models":
          return page(
            list((await call("AvailableModels")).availableModels)
              .map(object)
              .map((m) => ({
                id: id(m.modelID),
                name: text(m.modelName),
                active: flag(m.modelLoaded),
              })),
            op,
          );
        case "vtube-load": {
          const d = await call("ModelLoad", { modelID: op.modelId }, true);
          if (d.modelID !== op.modelId) invalid();
          return accepted;
        }
        case "vtube-hotkeys":
        case "vtube-hotkey": {
          const epoch = changes;
          const d = await call("HotkeysInCurrentModel");
          if (!d.modelLoaded || d.modelID !== op.modelId || epoch !== changes)
            stale();
          const keys = list(d.availableHotkeys)
            .map(object)
            .map((k) => ({
              id: id(k.hotkeyID),
              name: text(k.name),
              active: false,
            }));
          if (op.type === "vtube-hotkeys") return page(keys, op);
          if (!keys.some((k) => k.id === op.hotkeyId)) stale();
          const result = await call(
            "HotkeyTrigger",
            { hotkeyID: op.hotkeyId },
            true,
          );
          if (result.hotkeyID !== op.hotkeyId) invalid();
          return accepted;
        }
        case "vtube-expressions":
        case "vtube-expression": {
          const epoch = changes;
          const d = await call("ExpressionState", { details: false });
          if (!d.modelLoaded || d.modelID !== op.modelId || epoch !== changes)
            stale();
          const entries = list(d.expressions)
            .map(object)
            .map((e) => ({
              id: id(e.file),
              name: text(e.name),
              active: flag(e.active),
            }));
          if (op.type === "vtube-expressions") return page(entries, op);
          const target = entries.find((e) => e.id === op.expressionFile);
          if (!target) return stale();
          const active =
            op.state === "toggle" ? !target.active : op.state === "on";
          if (active === target.active) return accepted;
          await call(
            "ExpressionActivation",
            {
              expressionFile: op.expressionFile,
              active,
              fadeTime: op.fadeTime,
            },
            true,
          );
          return accepted;
        }
        default:
          return stale();
      }
    },
  };
}
