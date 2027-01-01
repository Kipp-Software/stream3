import {
  decodeOutput,
  ProtocolVersion,
  AppVersion,
  CompatibilityMessage,
  type Snapshot,
  type RemoteState,
  type SyncCursor,
  BroadcastSchema,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { ApiError, type Stream3Client } from "./index";

export type ConnectionState<T = Snapshot> = { receivedAt: number } & (
  | { status: "ready"; data: T; error: null }
  | { status: "connecting"; data: T | null; error: null }
  | { status: "offline" | "incompatible"; data: T | null; error: string | null }
  | { status: "unauthorized"; data: null; error: string }
);
export const emptyConnection = {
  data: null,
  status: "connecting",
  error: null,
  receivedAt: 0,
} satisfies ConnectionState;

const delay = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
    if (signal.aborted) finish();
  });

/** A shared connection owner for web and native clients. Mutations are never
 * replayed by reconnect; state subscriptions resume from their acknowledged cursor. */
export function createProjectionRuntime<T>(options: {
  read: (
    cursor: SyncCursor | undefined,
    waitMs: number,
    signal: AbortSignal,
  ) => Promise<SyncCursor & { reset: boolean; patch: Partial<T> }>;
  decode: (input: unknown) => T;
  handshake?: (signal: AbortSignal) => Promise<void>;
  heartbeatMs?: number;
}) {
  let state: ConnectionState<T> = { ...emptyConnection, data: null };
  let cursor: SyncCursor | undefined;
  type Lifecycle =
    | { status: "idle" | "polling" | "blocked"; controller: AbortController }
    | { status: "closed" };
  let lifecycle: Lifecycle = {
    status: "idle",
    controller: new AbortController(),
  };
  let active = true;
  let requestNumber = 0;
  let acceptedRequest = 0;
  const listeners = new Set<() => void>();
  const publish = (next: ConnectionState<T>) => {
    state = next;
    for (const listener of listeners) listener();
  };
  function handleUnauthorized(error: unknown, current: AbortController) {
    if (!(error instanceof ApiError) || ![401, 403].includes(error.status))
      return false;
    // The cursor belongs to the discarded baseline. Retire concurrent
    // refreshes before listeners can request a new snapshot.
    cursor = undefined;
    lifecycle = { status: "blocked", controller: new AbortController() };
    current.abort();
    publish({
      ...emptyConnection,
      status: "unauthorized",
      error: error.message,
    });
    return true;
  }
  async function receive(waitMs: number, signal: AbortSignal) {
    const number = ++requestNumber;
    const packet = await options.read(cursor, waitMs, signal);
    if (signal.aborted) return state.data;
    // An older response may arrive after an explicit refresh or a replacement host.
    if (
      (packet.epoch !== cursor?.epoch && number < acceptedRequest) ||
      (packet.epoch === cursor?.epoch && packet.sequence < cursor.sequence)
    )
      return state.data;
    if (!packet.reset && packet.epoch !== cursor?.epoch) {
      cursor = undefined;
      throw new Error("Subscription needs a full snapshot");
    }
    const merged = packet.reset
      ? packet.patch
      : { ...state.data, ...packet.patch };
    const decoded =
      !packet.reset && state.data && !Object.keys(packet.patch).length
        ? state.data
        : options.decode(merged);
    // Decoding validates the merged document. Preserve identities outside the patch
    // so selector subscribers do not render for unrelated changes or heartbeats.
    const data =
      packet.reset || !state.data || !Object.keys(packet.patch).length
        ? decoded
        : (Object.assign(
            {},
            state.data,
            Object.fromEntries(
              Object.keys(packet.patch).map((key) => [
                key,
                decoded[key as keyof T],
              ]),
            ),
          ) as T);
    cursor = { epoch: packet.epoch, sequence: packet.sequence };
    acceptedRequest = Math.max(number, acceptedRequest);
    publish({ data, status: "ready", error: null, receivedAt: Date.now() });
    return data;
  }
  function start(resume = false) {
    if (lifecycle.status !== "idle" || !active || !listeners.size) return;
    const current = lifecycle.controller;
    lifecycle = { status: "polling", controller: current };
    if (!resume) publish({ ...state, status: "connecting", error: null });
    void (async () => {
      let attempts = 0;
      let compatible = resume;
      while (!current.signal.aborted) {
        try {
          if (!compatible) {
            await options.handshake?.(current.signal);
            compatible = true;
          }
          if (current.signal.aborted) return;
          await receive(options.heartbeatMs ?? 10000, current.signal);
          attempts = 0;
        } catch (error) {
          if (current.signal.aborted || handleUnauthorized(error, current))
            return;
          const status =
            error instanceof ApiError && error.code === "incompatible"
              ? "incompatible"
              : "offline";
          const message =
            error instanceof Error
              ? error.message
              : "Could not reach the streaming PC";
          publish({ ...state, status, error: message });
          if (
            status === "incompatible" ||
            (error instanceof ApiError &&
              error.code === "live_response_too_large")
          ) {
            // Publishing can synchronously close/reconnect through a subscriber.
            if (!current.signal.aborted)
              lifecycle = { status: "blocked", controller: current };
            return;
          }
          compatible = false;
          await delay(
            Math.min(15000, 500 * 2 ** Math.min(attempts++, 5)),
            current.signal,
          );
        }
      }
    })();
  }
  function stop() {
    if (lifecycle.status === "closed") return;
    lifecycle.controller.abort();
    lifecycle = { status: "idle", controller: new AbortController() };
  }
  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      if (lifecycle.status === "closed") return () => {};
      listeners.add(listener);
      start();
      return () => {
        listeners.delete(listener);
        if (!listeners.size) stop();
      };
    },
    async refresh() {
      if (!active || lifecycle.status === "closed") return state.data;
      const current = lifecycle.controller;
      try {
        return await receive(0, current.signal);
      } catch (error) {
        if (!current.signal.aborted) handleUnauthorized(error, current);
        throw error;
      }
    },
    reconnect() {
      stop();
      start();
    },
    /** Change the projection within a healthy connection. Keep the last snapshot
     * until its replacement arrives, but never reuse another scope's cursor. */
    resetProjection() {
      const resume = lifecycle.status === "polling" && state.status === "ready";
      stop();
      cursor = undefined;
      start(resume);
    },
    setActive(value: boolean) {
      if (lifecycle.status === "closed") return;
      active = value;
      if (value) start();
      else {
        stop();
        publish({ ...state, status: "offline" });
      }
    },
    close() {
      if (lifecycle.status === "closed") return;
      lifecycle.controller.abort();
      lifecycle = { status: "closed" };
      listeners.clear();
    },
  };
}

export function createConnectionRuntime(
  client: Pick<Stream3Client, "request">,
  options: { heartbeatMs?: number; overlayId?: string } = {},
) {
  let overlayId = options.overlayId;
  const runtime = createProjectionRuntime<Snapshot>({
    ...options,
    read: (cursor, waitMs, signal) =>
      client.request("/api/sync", { cursor, waitMs, overlayId }, { signal }),
    decode: (input) => decodeOutput("/api/state", input),
    handshake: async (signal) => {
      const descriptor = await client.request(
        "/api/host/descriptor",
        {},
        { signal },
      );
      if (
        descriptor.protocolVersion !== ProtocolVersion ||
        descriptor.appVersion !== AppVersion ||
        !descriptor.capabilities.includes("state-subscriptions")
      )
        throw new ApiError(CompatibilityMessage, 409, "incompatible");
    },
  });
  return {
    ...runtime,
    selectOverlay(id: string | undefined) {
      if (id === overlayId) return;
      overlayId = id;
      runtime.resetProjection();
    },
  };
}
export function createRemoteConnectionRuntime(
  client: Pick<Stream3Client, "request">,
  options: { heartbeatMs?: number } = {},
) {
  return createProjectionRuntime<RemoteState>({
    ...options,
    read: (cursor, waitMs, signal) =>
      client.request("/api/remote/sync", { cursor, waitMs }, { signal }),
    decode: (input) => decodeOutput("/api/remote/state", input),
    handshake: async (signal) => {
      const descriptor = await client.request(
        "/api/host/descriptor",
        {},
        { signal },
      );
      if (
        descriptor.protocolVersion !== ProtocolVersion ||
        descriptor.appVersion !== AppVersion ||
        !descriptor.capabilities.includes("remote-subscriptions")
      )
        throw new ApiError(CompatibilityMessage, 409, "incompatible");
    },
  });
}
export function createBroadcastRuntime(
  client: Pick<Stream3Client, "request">,
  overlayId: string,
  output: "browser" | "managed" = "managed",
) {
  return createProjectionRuntime<Schema.Schema.Type<typeof BroadcastSchema>>({
    handshake: async (signal) => {
      const descriptor = await client.request(
        "/api/host/descriptor",
        {},
        { signal },
      );
      if (
        descriptor.appVersion !== AppVersion ||
        descriptor.protocolVersion !== ProtocolVersion ||
        !descriptor.capabilities.includes("output-subscriptions")
      )
        throw new ApiError(CompatibilityMessage, 409, "incompatible");
    },
    read: (cursor, waitMs, signal) =>
      client.request(
        "/api/overlay/sync",
        {
          cursor,
          waitMs,
          overlayId,
          ...(output === "browser" && { browser: true as const }),
        },
        { signal },
      ),
    decode: Schema.decodeUnknownSync(BroadcastSchema),
  });
}
