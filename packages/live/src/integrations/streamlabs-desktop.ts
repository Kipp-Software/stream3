import { randomInt, randomUUID } from "node:crypto";
import type {
  AutomationInput,
  AutomationRuntimeFields,
  ConnectorOperation,
} from "@stream3/contracts";
import { RequestError, OperationError } from "@stream3/workflows/errors";
import { flag, id, invalid, list, object, text } from "./connector-values.ts";

export type Desktop = Extract<
  ConnectorOperation,
  { type: `desktop-${string}` }
>;
export function isDesktop(op: ConnectorOperation): op is Desktop {
  return op.type.startsWith("desktop-");
}
type Item = Extract<Desktop, { display: string }>;
type Row = Record<string, unknown>;
function parentId(row: Row) {
  return row.parentId == null || row.parentId === "" ? null : id(row.parentId);
}
function sourcePage(rows: Row[], page: number) {
  return {
    total: rows.length,
    sources: rows.slice((page - 1) * 50, page * 50).map((row) => ({
      id: id(row.sceneItemId),
      sourceId: id(row.sourceId),
      parentId: parentId(row),
      display:
        row.display === "horizontal" || row.display === "vertical"
          ? row.display
          : null,
      name: id(row.name),
      visible: flag(row.visible),
    })),
  };
}
function inGroup(rows: Row[], folders: Row[], group: string) {
  const parents = new Map(
    folders.map((folder) => [id(folder.id), parentId(folder)]),
  );
  if (parents.size !== folders.length) invalid();
  // The folder model omits its display. For the paired folders created by
  // dual output, resolve a duplicate name through the selected items' parents.
  let candidates = folders;
  if (
    !parents.has(group) &&
    folders.filter((f) => f.name === group).length > 1
  ) {
    const ancestors = new Set<string>();
    for (const row of rows) {
      let cursor = parentId(row);
      while (cursor && !ancestors.has(cursor)) {
        ancestors.add(cursor);
        cursor = parents.get(cursor) ?? null;
      }
    }
    candidates = folders.filter((f) => ancestors.has(id(f.id)));
  }
  const root = id(select(candidates, "id", group).id);
  const members = new Set([root]);
  const outside = new Set<string>();
  return rows.filter((row) => {
    let parent = parentId(row);
    const chain = new Set<string>();
    while (parent && !members.has(parent) && !outside.has(parent)) {
      if (chain.has(parent) || !parents.has(parent)) invalid();
      chain.add(parent);
      parent = parents.get(parent) ?? null;
    }
    const member = parent !== null && members.has(parent);
    for (const node of chain) (member ? members : outside).add(node);
    return member;
  });
}
function choose(rows: Row[]) {
  if (!rows.length)
    throw new RequestError("No matching Streamlabs Desktop resources.", 409);
  return rows[randomInt(rows.length)]!;
}
type Call = (
  resource: string,
  method: string,
  args?: unknown[],
  write?: boolean,
) => Promise<unknown>;

// ExternalApiService combines a resource and its fallback into a method table.
// A server can reject introspection even when it accepts direct calls.
async function resourceScheme(call: Call, resource: string) {
  try {
    const scheme = await call("ExternalApiService", "getResourceScheme", [
      resource,
    ]);
    return scheme === null ? null : object(scheme);
  } catch (error) {
    if (error instanceof OperationError && error.outcome === "failure")
      return null;
    throw error;
  }
}
function advertised(scheme: Row | null, method: string) {
  return scheme === null ? null : scheme[method] === "function";
}

const subscriptions = new Map([
  ["sceneSwitched", "scene"],
  ["streamingStatusChange", "streaming"],
  ["recordingStatusChange", "recording"],
]);
const scene = (row: Record<string, unknown>) => ({
  id: id(row.id),
  name: id(row.name),
});
function select(rows: Record<string, unknown>[], key: string, value: string) {
  const byId = rows.filter((row) => row[key] === value);
  const matches = byId.length ? byId : rows.filter((row) => row.name === value);
  if (matches.length !== 1)
    throw new RequestError(
      matches.length
        ? "Ambiguous name. Use the resource ID."
        : "Streamlabs Desktop resource not found.",
      409,
    );
  return matches[0]!;
}
function enabled(state: "on" | "off" | "toggle", current: unknown) {
  return state === "toggle" ? !flag(current) : state === "on";
}

export async function desktopOperation(
  op: Desktop,
  call: Call,
): Promise<AutomationRuntimeFields> {
  const scenes = async () =>
    list(await call("ScenesService", "getScenes")).map(object);
  const sceneRef = async (name: string) =>
    id(select(await scenes(), "id", name).resourceId);
  const items = async (op: Item) => {
    const resource = await sceneRef(op.scene);
    const rows = list(await call(resource, "getItems")).map(object);
    const matching =
      op.display === "any"
        ? rows
        : rows.filter((row) => row.display === op.display);
    if (
      "source" in op &&
      op.display !== "any" &&
      rows.some(
        (row) => row.sceneItemId === op.source && row.display !== op.display,
      )
    )
      throw new RequestError("This item belongs to another output.", 409);
    if ("group" in op)
      return {
        resource,
        rows: inGroup(
          matching,
          list(await call(resource, "getFolders")).map(object),
          op.group,
        ),
      };
    return { resource, rows: matching };
  };
  const resolve = async (op: Extract<Item, { source: string }>) =>
    select((await items(op)).rows, "sceneItemId", op.source);
  const status = async () => {
    const value = object(await call("StreamingService", "getModel"));
    return {
      streaming: id(value.streamingStatus),
      recording: id(value.recordingStatus),
    };
  };
  const done = { acknowledged: true };
  switch (op.type) {
    case "desktop-status":
      return status();
    case "desktop-stream":
    case "desktop-record": {
      const streaming = op.type === "desktop-stream";
      const before = await status();
      const key = streaming ? "streaming" : "recording";
      const active = streaming ? "live" : "recording";
      if (before[key] !== active && before[key] !== "offline")
        throw new RequestError(
          "Output is changing state. Check Streamlabs Desktop.",
          409,
        );
      if ((before[key] === active) === op.active) return before;
      await call(
        "StreamingService",
        streaming ? "toggleStreaming" : "toggleRecording",
        [],
        true,
      );
      try {
        const after = await status();
        if (
          after[key] === (op.active ? active : "offline") ||
          after[key] ===
            (op.active ? "starting" : streaming ? "ending" : "stopping")
        )
          return after;
      } catch {
        /* The toggle was already acknowledged. Never repeat it. */
      }
      throw new OperationError(
        "unknown",
        "Check the output state in Streamlabs Desktop before trying again.",
      );
    }
    case "desktop-scene":
      return scene(object(await call("ScenesService", "activeScene")));
    case "desktop-scene-set": {
      const target = scene(select(await scenes(), "id", op.scene));
      if (
        (await call("ScenesService", "makeSceneActive", [target.id], true)) !==
        true
      )
        throw new OperationError(
          "unknown",
          "Check the active scene in Streamlabs Desktop.",
        );
      return target;
    }
    case "desktop-scenes": {
      const rows = await scenes();
      return {
        scenes: rows.slice((op.page - 1) * 50, op.page * 50).map(scene),
        total: rows.length,
      };
    }
    case "desktop-groups": {
      const rows = list(await call(await sceneRef(op.scene), "getFolders")).map(
        object,
      );
      return {
        total: rows.length,
        groups: rows.slice((op.page - 1) * 50, op.page * 50).map((row) => ({
          id: id(row.id),
          name: id(row.name),
          parentId: parentId(row),
        })),
      };
    }
    case "desktop-sources":
    case "desktop-group-sources":
      return sourcePage((await items(op)).rows, op.page);
    case "desktop-group-visibility": {
      const { rows, resource } = await items(op);
      if (!rows.length)
        throw new RequestError("No sources in group for this output.", 409);
      const chosenId =
        op.mode === "random" ? id(choose(rows).sceneItemId) : null;
      const ids = chosenId
        ? [chosenId]
        : rows.map((row) => id(row.sceneItemId));
      const selection = object(await call(resource, "getSelection", [ids]));
      const selected = new Set(list(selection.selectedIds).map(id));
      if (
        selected.size !== ids.length ||
        !ids.every((item) => selected.has(item))
      )
        throw new RequestError(
          "Scene selection changed. Refresh the group before trying again.",
          409,
        );
      // The selection resource serializes every selected ID into its handle.
      await call(
        text(selection.resourceId, 512 * 1024) || invalid(),
        "setVisibility",
        [op.mode !== "hide"],
        true,
      );
      return { affected: ids.length, chosenId };
    }
    case "desktop-capabilities": {
      const filters = await resourceScheme(call, "SourceFiltersService");
      const recording = await resourceScheme(call, "StreamingService");
      return {
        readFilters: advertised(filters, "getFilters"),
        setFilterVisibility: advertised(filters, "setVisibility"),
        pauseRecording: advertised(recording, "pauseRecording"),
        resumeRecording: advertised(recording, "resumeRecording"),
      };
    }
    case "desktop-scene-filters":
    case "desktop-scene-filter-state":
    case "desktop-scene-filter":
    case "desktop-scene-random-filter":
    case "desktop-filters":
    case "desktop-filter-state":
    case "desktop-filter":
    case "desktop-random-filter": {
      // A scene is itself a source, registered under its scene ID. The RPC
      // resourceId identifies a Scene helper and is never a filter owner.
      const sourceId =
        "source" in op
          ? id((await resolve(op)).sourceId)
          : id(select(await scenes(), "id", op.scene).id);
      const readFilters = async () =>
        list(await call("SourceFiltersService", "getFilters", [sourceId])).map(
          object,
        );
      const filters = await readFilters();
      if ("page" in op)
        return {
          total: filters.length,
          filters: filters
            .slice((op.page - 1) * 50, op.page * 50)
            .map((row) => ({
              name: id(row.name),
              type: id(row.type),
              enabled: flag(row.visible),
            })),
        };
      const filter = "filter" in op ? op.filter : id(choose(filters).name);
      const target = select(filters, "name", filter);
      if (!("state" in op)) return { enabled: flag(target.visible) };
      const visible = enabled(op.state, target.visible);
      await call(
        "SourceFiltersService",
        "setVisibility",
        [sourceId, filter, visible],
        true,
      );
      try {
        const current = select(await readFilters(), "name", filter);
        if (flag(current.visible) === visible)
          return "filter" in op
            ? { enabled: visible }
            : { enabled: visible, filter };
      } catch {
        // The void write may have already changed the filter.
      }
      throw new OperationError(
        "unknown",
        "Check the filter state in Streamlabs Desktop before trying again.",
      );
    }
    case "desktop-record-pause": {
      const before = await status();
      const expected = op.paused ? "paused" : "recording";
      if (before.recording === expected) return before;
      if (before.recording !== (op.paused ? "recording" : "paused"))
        throw new RequestError(
          "Start recording and wait for a stable state first.",
          409,
        );
      // Older Remote Control versions have no pause support. Never toggle
      // recording to simulate it. Require the installed resource to advertise it.
      const method = op.paused ? "pauseRecording" : "resumeRecording";
      const methods = await resourceScheme(call, "StreamingService");
      if (!advertised(methods, method))
        throw new RequestError(
          "This version of Streamlabs Desktop does not support recording pause and resume.",
          409,
        );
      await call("StreamingService", method, [], true);
      try {
        const after = await status();
        if (after.recording === expected) return after;
      } catch {
        /* A recording change may already have happened. */
      }
      throw new OperationError(
        "unknown",
        "Check the recording state in Streamlabs Desktop.",
      );
    }
    case "desktop-mute": {
      const target = select(
        list(await call("AudioService", "getSources")).map(object),
        "sourceId",
        op.source,
      );
      const muted = enabled(op.state, target.muted);
      await call(id(target.resourceId), "setMuted", [muted], true);
      return { enabled: muted };
    }
    case "desktop-browser":
    case "desktop-text": {
      if (
        op.type === "desktop-browser" &&
        (!URL.canParse(op.url) ||
          !["https:", "http:"].includes(new URL(op.url).protocol))
      )
        throw new RequestError("Enter an HTTP or HTTPS browser URL.");
      const target = select(
        list(await call("SourcesService", "getSources")).map(object),
        "sourceId",
        op.source,
      );
      await call(
        id(target.resourceId),
        "updateSettings",
        [op.type === "desktop-text" ? { text: op.text } : { url: op.url }],
        true,
      );
      return done;
    }
    case "desktop-visible":
    case "desktop-visibility":
    case "desktop-rotate":
    case "desktop-flip": {
      const target = await resolve(op);
      if (op.type === "desktop-visible")
        return { enabled: flag(target.visible) };
      const resource = id(target.resourceId);
      if (op.type === "desktop-visibility") {
        const visible = enabled(op.state, target.visible);
        await call(resource, "setVisibility", [visible], true);
        return { enabled: visible };
      }
      if (op.type === "desktop-rotate")
        await call(resource, "rotate", [op.degrees], true);
      else
        await call(
          resource,
          op.axis === "horizontal" ? "flipX" : "flipY",
          [],
          true,
        );
      return done;
    }
  }
}

/** A Streamlabs subscription can be a stream or a single asynchronous reply.
 * Only the latter completes a pending write. */
export function desktopClient(
  send: (packet: unknown) => void,
  emit: (event: AutomationInput) => void,
) {
  const streams = new Map<string, string>();
  let sequence = 0;
  let pending:
    | {
        request: number;
        promise?: string;
        finish: (value: unknown, error?: RequestError) => void;
      }
    | undefined;
  const call =
    (signal: AbortSignal): Call =>
    (resource, method, args = [], write = false) =>
      new Promise((resolve, reject) => {
        if (signal.aborted || pending)
          return reject(
            new RequestError("Streamlabs Desktop is unavailable.", 409),
          );
        const request = ++sequence;
        const finish = (value: unknown, error?: RequestError) => {
          signal.removeEventListener("abort", abort);
          pending = undefined;
          if (error) reject(error);
          else resolve(value);
        };
        const abort = () =>
          finish(
            null,
            write
              ? new OperationError(
                  "unknown",
                  "Streamlabs Desktop did not confirm the change. Check its state before retrying.",
                )
              : new RequestError(
                  "Streamlabs Desktop request interrupted.",
                  503,
                ),
          );
        pending = { request, finish };
        signal.addEventListener("abort", abort, { once: true });
        try {
          send({
            jsonrpc: "2.0",
            id: request,
            method,
            params: { resource, args },
          });
        } catch {
          abort();
        }
      });
  return {
    async start(token: string, signal: AbortSignal) {
      const rpc = call(signal);
      if ((await rpc("TcpServerService", "auth", [token])) !== true)
        throw new RequestError("Check the Streamlabs Desktop token.", 401);
      for (const [method, event] of subscriptions) {
        const subscription = object(
          await rpc(
            event === "scene" ? "ScenesService" : "StreamingService",
            method,
          ),
        );
        if (
          subscription._type !== "SUBSCRIPTION" ||
          subscription.emitter !== "STREAM"
        )
          invalid();
        streams.set(id(subscription.resourceId), event);
      }
    },
    execute: (op: Desktop, signal: AbortSignal) =>
      desktopOperation(op, call(signal)),
    receive(packet: Record<string, unknown>) {
      const result = packet.result;
      const envelope =
        result && typeof result === "object" && !Array.isArray(result)
          ? object(result)
          : {};
      if (envelope._type === "EVENT") {
        const resource = id(envelope.resourceId);
        if (envelope.emitter === "PROMISE" && pending?.promise === resource) {
          pending.finish(
            envelope.data,
            envelope.isRejected
              ? new OperationError(
                  "failure",
                  "Streamlabs Desktop rejected the change.",
                )
              : undefined,
          );
          return;
        }
        const event = streams.get(resource);
        if (!event || envelope.emitter !== "STREAM") return;
        const fields: Record<string, string | number> = {
          connection_id: "streamlabs-desktop",
        };
        if (event === "scene") {
          const current = scene(object(envelope.data));
          fields.scene_name = current.name;
          fields.scene_id = current.id;
        } else fields.state = id(envelope.data);
        emit({
          type: "event",
          id: randomUUID(),
          source: "streamlabs-desktop",
          event,
          userId: "",
          fields,
        });
      } else if (pending && packet.id === pending.request && !pending.promise) {
        if (packet.error)
          pending.finish(
            null,
            packet.id === 1
              ? new RequestError("Check the Streamlabs Desktop token.", 401)
              : new OperationError(
                  "failure",
                  "Streamlabs Desktop rejected the request.",
                ),
          );
        else if (
          envelope._type === "SUBSCRIPTION" &&
          envelope.emitter === "PROMISE"
        )
          pending.promise = id(envelope.resourceId);
        else pending.finish(result);
      }
    },
  };
}
