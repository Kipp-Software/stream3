import { createHash, randomInt, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import * as Schema from "effect/Schema";
import {
  layerVisible,
  pluginSnapshot,
  PlayerQueueSchema,
  type InstalledPlugin,
  type Overlay,
  type PlayerControl,
  type PlayerDirective,
  type PlayerReport,
  type PlayerResponse,
  type PlayerRoster,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

export function playbackSource(
  overlay: Overlay,
  report: PlayerReport,
  installed: InstalledPlugin | undefined,
) {
  const layer = overlay.layers.find(
    (l) => l.id === report.layerId && layerVisible(overlay, l),
  );
  const plugin = layer?.kind === "plugin" ? layer.plugin : undefined;
  if (
    !plugin ||
    !installed ||
    installed.manifest.id !== plugin.manifest.id ||
    overlay.id !== report.overlayId
  )
    throw stale();
  const component = plugin.manifest.components.find(
    (item) => item.id === plugin.componentId,
  );
  const source = plugin.manifest.sources.find(
    (item) => item.id === component?.inputs?.[component.playback!],
  );
  if (
    !component?.playback ||
    source?.kind !== "automation-state" ||
    !installed.manifest.components.some((item) => item.id === component.id) ||
    !isDeepStrictEqual(
      pluginSnapshot(installed.manifest, component.id, component),
      plugin.manifest,
    )
  )
    throw stale();
  return {
    name: component.name,
    overlay: overlay.name,
    pluginId: installed.manifest.id,
    pluginRevision: installed.revision,
    key: source.key,
  };
}
type Binding = ReturnType<typeof playbackSource> & { generation: number };
type Queue = typeof PlayerQueueSchema.Type;
type Player = Binding & {
  overlayId: string;
  layerId: string;
  session: string;
  code: string;
  expires: number;
  designated: boolean;
  queue?: Queue;
  consumed?: Set<string>;
  playback?: PlayerDirective;
  digest?: string;
  presented?: string;
};
const stale = () =>
  new RequestError(
    "Player is no longer current. Refresh the published source.",
    409,
  );
const makePlayback = (queue: Queue, index: number): PlayerDirective => {
  const item = queue.items[index];
  return {
    queueId: queue.playbackId,
    index,
    itemId: item.id,
    title: item.title,
    playbackId: randomUUID(),
    status: "loading",
  };
};
const decodeQueue = Schema.decodeUnknownOption(PlayerQueueSchema);
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
/** A live queue is an ordered, bounded snapshot. Only entries still present
 * in that snapshot can retain an acknowledgement. A new queue ID starts over. */
function selectLive(player: Player, queue: Queue) {
  const same =
    player.queue?.playbackId === queue.playbackId &&
    player.queue.policy === queue.policy;
  const previous = same ? player.playback : undefined;
  const current = queue.items.findIndex(
    (item) => item.id === previous?.itemId && item.title === previous.title,
  );
  const consumed = new Set(
    queue.items
      .filter((item) => same && player.consumed?.has(item.id))
      .map((item) => item.id),
  );
  const keepCurrent =
    current >= 0 &&
    !consumed.has(queue.items[current].id) &&
    previous?.status !== "ended";
  player.consumed = consumed;
  player.queue = queue;
  const priority = (index: number) => queue.items[index].priority ?? 0;
  let next = -1;
  const groups = new Map<string, string>();
  for (const [index, item] of queue.items.entries()) {
    if (consumed.has(item.id)) continue;
    if (queue.policy === "replace" && index < queue.items.length - 1) {
      consumed.add(item.id);
      continue;
    }
    if (keepCurrent && index === current) continue;
    if (queue.policy === "coalesce" && item.group) {
      const obsolete = groups.get(item.group);
      if (obsolete !== undefined) consumed.add(obsolete);
      groups.set(item.group, item.id);
    }
  }
  for (const [index, item] of queue.items.entries()) {
    if (consumed.has(item.id)) continue;
    if (
      next < 0 ||
      ((queue.policy === "priority" || queue.policy === "interrupt") &&
        priority(index) > priority(next))
    )
      next = index;
  }
  if (keepCurrent && previous && !consumed.has(previous.itemId)) {
    // An error needs an explicit skip. Priority only preempts on an interrupt queue.
    if (
      queue.policy !== "interrupt" ||
      previous.status === "error" ||
      next < 0 ||
      priority(current) >= priority(next)
    ) {
      return { ...previous, index: current };
    }
    consumed.add(previous.itemId);
  }
  return next >= 0
    ? makePlayback(queue, next)
    : previous && current >= 0
      ? {
          ...previous,
          index: current,
          status: "ended" as const,
          reason: undefined,
          capture: undefined,
        }
      : undefined;
}
function advance(player: Player) {
  player.presented = undefined;
  if (player.queue?.policy) {
    player.consumed!.add(player.playback!.itemId);
    player.playback = selectLive(player, player.queue);
    return;
  }
  const index = player.playback!.index + 1;
  player.playback =
    player.queue && index < player.queue.items.length
      ? makePlayback(player.queue, index)
      : { ...player.playback!, status: "ended", reason: undefined };
}
/** A receipt can move only this transient presentation. No action invocation, credential
 * grant, script-supplied event name, or economic effect is reachable from this registry. */
export function componentPlayers(now = Date.now) {
  const sessions = new Map<string, Player>();
  const identify = new Map<string, number>();
  const nextCode = (previous?: Set<string>) => {
    let code: string;
    do code = String(randomInt(100000, 1000000));
    while (
      previous?.has(code) ||
      [...sessions.values()].some((p) => p.code === code)
    );
    return code;
  };
  const prune = () => {
    for (const [id, p] of sessions) if (p.expires <= now()) sessions.delete(id);
    for (const [id, expiry] of identify)
      if (expiry <= now()) identify.delete(id);
  };
  const close = (pluginId: string) => {
    for (const [id, p] of sessions)
      if (p.pluginId === pluginId) sessions.delete(id);
    identify.delete(pluginId);
  };
  return {
    close,
    /** A capture request owns one challenge, bound to this exact presentation.
     * A new playback, source revision or authorization invalidates the proof. */
    challenge(this: void, pluginId: string, queueId: string) {
      prune();
      const matches = [...sessions.values()].filter(
        (p) =>
          p.pluginId === pluginId &&
          p.designated &&
          p.playback?.queueId === queueId,
      );
      if (matches.length > 1) throw stale();
      const player = matches[0];
      if (!player) return;
      const active = player.playback!;
      if (
        !player.digest ||
        active.status === "ended" ||
        active.status === "error" ||
        active.capture
      )
        throw stale();
      const capture = { id: randomUUID(), digest: player.digest };
      player.playback = { ...active, capture };
      const session = player.session;
      const valid = () =>
        player.designated &&
        player.session === session &&
        player.expires > now() &&
        player.playback?.playbackId === active.playbackId &&
        player.playback.status !== "ended" &&
        player.playback.status !== "error" &&
        player.digest === capture.digest &&
        [...sessions.values()].includes(player);
      return {
        key: player.key,
        matches: (value: unknown) =>
          value != null && digest(value) === capture.digest,
        valid,
        presented: () => valid() && player.presented === capture.id,
        cancel() {
          if (player.playback?.capture?.id === capture.id)
            player.playback = { ...player.playback, capture: undefined };
        },
      };
    },
    unpublish(overlayId: string) {
      for (const [id, p] of sessions)
        if (p.overlayId === overlayId) sessions.delete(id);
    },
    report(
      binding: Binding,
      report: PlayerReport,
      value: unknown,
    ): PlayerResponse {
      prune();
      const { instance, layerId, overlayId, receipt } = report;
      let player = sessions.get(instance);
      if (
        player &&
        (player.pluginId !== binding.pluginId ||
          player.pluginRevision !== binding.pluginRevision ||
          player.generation !== binding.generation ||
          player.layerId !== layerId ||
          player.overlayId !== overlayId ||
          player.key !== binding.key)
      ) {
        sessions.delete(instance);
        throw stale();
      }
      if (!player) {
        if (receipt) throw stale();
        if (sessions.size >= 64)
          throw new RequestError("Too many live players", 429);
        player = {
          ...binding,
          overlayId,
          layerId,
          session: randomUUID(),
          code: nextCode(),
          expires: 0,
          designated: false,
        };
        sessions.set(instance, player);
      }
      player.expires = now() + 12000;
      if (!player.designated)
        return identify.has(binding.pluginId) ? { identify: player.code } : {};
      const queue = decodeQueue(value);
      if (queue._tag === "None" || !queue.value.items.length) {
        player.playback = undefined;
        player.queue = undefined;
        player.consumed = undefined;
        player.presented = undefined;
        player.digest = undefined;
        return {};
      }
      const revision = digest(value);
      if (
        ((player.playback?.capture || player.presented) &&
          revision !== player.digest) ||
        !isDeepStrictEqual(queue.value, player.queue)
      ) {
        if (player.playback?.capture || player.presented)
          player.playback = undefined;
        player.presented = undefined;
        if (queue.value.policy) {
          player.playback = selectLive(player, queue.value);
        } else {
          player.consumed = undefined;
          player.queue = queue.value;
          player.playback = makePlayback(queue.value, 0);
        }
      }
      player.digest = revision;
      const active = player.playback;
      if (!active) return {};
      // Invalid transitions and duplicates return the authoritative position.
      if (
        receipt?.playbackId === active.playbackId &&
        active.status !== "ended" &&
        active.status !== "error"
      ) {
        if (receipt.status === "ready" && active.status === "loading")
          player.playback = { ...active, status: "ready" };
        if (receipt.status === "started" && active.status === "ready")
          player.playback = { ...active, status: "started" };
        if (
          receipt.status === "presented" &&
          active.capture &&
          receipt.capture === active.capture.id
        ) {
          player.playback = {
            ...active,
            status: "presented",
            capture: undefined,
          };
          player.presented = receipt.capture;
        }
        if (receipt.status === "ended" && active.status === "started")
          advance(player);
        if (receipt.status === "error")
          player.playback = {
            ...active,
            status: "error",
            reason: receipt.reason,
          };
      }
      return { playback: player.playback };
    },
    control(input: PlayerControl): PlayerRoster {
      prune();
      const { pluginId, pluginRevision, command } = input;
      const entries = [...sessions.values()].filter(
        (p) => p.pluginId === pluginId && p.pluginRevision === pluginRevision,
      );
      switch (command.type) {
        case "list":
          break;
        case "identify": {
          // Codes from the last visual check cannot pair a source later.
          const previous = new Set(entries.map((entry) => entry.code));
          for (const entry of entries)
            if (!entry.designated) entry.code = nextCode(previous);
          identify.set(pluginId, now() + 20000);
          break;
        }
        case "authorize": {
          const candidate = entries.find(
            (item) => !item.designated && item.code === command.code,
          );
          if (!candidate || !identify.has(pluginId))
            throw new RequestError(
              "The code expired or did not match a live player.",
              409,
            );
          if (
            entries.some(
              (p) => p !== candidate && p.key === candidate.key && p.designated,
            )
          )
            throw new RequestError(
              "Release the current player before selecting another.",
              409,
            );
          candidate.designated = true;
          identify.delete(pluginId);
          break;
        }
        case "release":
        case "skip": {
          const candidate = entries.find(
            (item) => item.session === command.session && item.designated,
          );
          if (!candidate) throw stale();
          if (command.type === "release") {
            candidate.designated = false;
            candidate.session = randomUUID();
            candidate.code = nextCode();
            candidate.playback = undefined;
            candidate.queue = undefined;
            candidate.consumed = undefined;
            candidate.presented = undefined;
            candidate.digest = undefined;
          } else {
            if (
              candidate.playback?.playbackId !== command.playbackId ||
              candidate.playback.status === "ended"
            )
              throw stale();
            advance(candidate);
          }
          break;
        }
      }
      return {
        identifying: identify.has(pluginId),
        players: entries.map(
          ({ session, name, overlay, designated, playback }) => ({
            session,
            name,
            overlay,
            designated,
            ...(playback ? { playback } : {}),
          }),
        ),
      };
    },
  };
}
