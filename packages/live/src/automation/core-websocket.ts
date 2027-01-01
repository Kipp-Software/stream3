import { awaitActivation } from "../activation.ts";
import { observationLoop } from "../observation-loop.ts";
import type { IncomingMessage } from "node:http";
import * as Effect from "effect/Effect";
import * as Cause from "effect/Cause";
import * as Semaphore from "effect/Semaphore";
import { eq } from "drizzle-orm";
import { readAutomationCatalog } from "./catalog-reader.ts";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { randomUUID, timingSafeEqual } from "node:crypto";
import {
  isAutomationRuntimeText,
  type AutomationInput,
  type AutomationRuntimeFields,
  type CoreWebsocketConfiguration,
  type CoreWebsocketOperation,
} from "@stream3/contracts";

import { workflow, external, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { mockApplicationEndpoint } from "@stream3/providers/testing-transport";
export type SocketCaller = {
  actionId: string;
  revision: number;
  sourceId: string;
};
type SocketOwner = SocketCaller & { appId: string };
type Registration = CoreWebsocketConfiguration & { owner?: SocketOwner };
export const coreWebsocketConfigurations = sqliteTable(
  "core_websocket_configurations",
  {
    id: text().primaryKey(),
    json: text({ mode: "json" }).$type<Registration>().notNull(),
  },
);
type ReceiveState =
  | {
      status:
        | "disabled"
        | "binding"
        | "listening"
        | "connecting"
        | "connected"
        | "disconnected";
    }
  | { status: "failed"; reason: string; code: string };
// Registration IDs are owner-scoped controls. Feed IDs identify a single
// transport and one journal source across independently retired registrations.
const feedId = (config: Registration) =>
  config.kind === "client" && config.enabled && config.sharedReadOnly
    ? "feed:" + new URL(config.url).href
    : config.id;

type SocketState = {
  receive: ReceiveState;
  intake: "ready" | "blocked";
  configuration: Registration;
  socket: WebSocket | null;
  server: WebSocketServer | null;
  peers: Map<string, WebSocket>;
  retryAt: number;
  pending: AutomationInput[];
  lifetime: { type: "open" } | { type: "closing"; done: Promise<void> };
};
const error = (message: string) => new RequestError(message, 409);
const dataBytes = (data: RawData) =>
  Array.isArray(data)
    ? Buffer.concat(data)
    : Buffer.isBuffer(data)
      ? data
      : Buffer.from(data);
/** One scoped transport and ordered bounded mailbox per named endpoint. Writes are never replayed. */
export const makeCoreWebsockets = Effect.fn(function* (options: {
  orm: EffectSQLiteNodeDatabase;
  actionOwner?: (id: string) => string | undefined;
  emit: (inputs: readonly AutomationInput[]) => Workflow<void>;
}) {
  const states = new Map<string, SocketState>();
  const registrations = new Map<string, Registration>();
  const needsReconnect = (state: SocketState) =>
    state.configuration.kind === "client" &&
    state.configuration.enabled &&
    state.configuration.reconnect &&
    !state.socket &&
    state.lifetime.type === "open" &&
    state.receive.status !== "failed";
  const { runObservers, wakeObservers } = observationLoop(() => {
    for (const state of states.values())
      if (state.pending.length || needsReconnect(state)) return true;
    return false;
  });
  const lookup = (id: string) => {
    const config = registrations.get(id);
    return config ? states.get(feedId(config)) : undefined;
  };
  const inUse = (key: string, except: string) => {
    for (const config of registrations.values())
      if (config.id !== except && feedId(config) === key) return true;
    return false;
  };
  let closed = false;
  let intakeFailed = false;
  const mutationLock = Semaphore.makeUnsafe(1);
  const stop = (state: SocketState): Promise<void> => {
    if (state.lifetime.type === "closing") return state.lifetime.done;
    let acknowledge!: () => void;
    const done = new Promise<void>((resolve) => {
      acknowledge = resolve;
    });
    // Retain the cleanup acknowledgement even after detaching the resources.
    // Failure, reconfiguration and scope shutdown all join this same lifetime.
    state.lifetime = { type: "closing", done };
    state.socket?.terminate();
    state.socket = null;
    for (const peer of state.peers.values()) peer.terminate();
    state.peers.clear();
    const server = state.server;
    state.server = null;
    if (server) {
      // Include peers still waiting for the first authentication frame.
      for (const socket of server.clients) socket.terminate();
      server.close(() => acknowledge());
    } else acknowledge();
    return done;
  };
  const enqueue = (
    state: SocketState,
    name: string,
    fields: AutomationRuntimeFields,
  ) => {
    if (closed || state.lifetime.type === "closing") return;
    if (state.pending.length >= 128) {
      fail(
        state,
        "WebSocket intake exceeded 128 pending messages. Connection stopped; reconfigure after intake recovers.",
        "INTAKE_OVERLOAD",
      );
      return;
    }
    state.pending.push({
      id: randomUUID(),
      type: "event",
      source: "core",
      event: `websocket.${state.configuration.kind}.${name}`,
      userId: "",
      fields: {
        connectionId: state.configuration.id,
        kind: state.configuration.kind,
        ...fields,
      },
    });
    if (state.pending.length === 1) wakeObservers();
  };
  const fail = (
    state: SocketState,
    message: string,
    code = "TRANSPORT_FAILURE",
  ) => {
    if (state.lifetime.type === "closing") return;
    state.receive = { status: "failed", reason: message.slice(0, 2000), code };
    state.pending.push({
      id: randomUUID(),
      type: "event",
      source: "core",
      event: "websocket.error",
      userId: "",
      fields: {
        connectionId: state.configuration.id,
        kind: state.configuration.kind,
        error: message.slice(0, 2000),
      },
    });
    wakeObservers();
    void stop(state);
  };
  const attach = (state: SocketState, socket: WebSocket, peerId: string) => {
    socket.on("message", (data, binary) => {
      const bytes = dataBytes(data);
      const message = bytes.toString(binary ? "base64" : "utf8");
      if (!isAutomationRuntimeText(message)) {
        fail(
          state,
          "WebSocket message exceeds 10,000 characters (binary is base64 encoded). Connection stopped.",
        );
        return;
      }
      enqueue(state, "message", { peerId, message, data: message, binary });
    });
    socket.on("error", () => {
      /* close publishes the observable connection outcome */
    });
    socket.on("close", (code, reason) => {
      state.peers.delete(peerId);
      if (state.socket === socket) {
        state.socket = null;
        if (state.lifetime.type === "open")
          state.receive = {
            status:
              state.configuration.kind === "client" &&
              state.configuration.reconnect
                ? "connecting"
                : "disconnected",
          };
        state.retryAt = Date.now() + 5000;
      }
      enqueue(state, "closed", {
        peerId,
        code,
        reason: reason.toString("utf8").slice(0, 1000),
      });
    });
  };
  const connect = (state: SocketState) => {
    const configuration = state.configuration;
    if (
      configuration.kind !== "client" ||
      state.lifetime.type === "closing" ||
      state.receive.status === "failed"
    )
      return;
    const socket = new WebSocket(
      mockApplicationEndpoint(new URL(configuration.url)),
      {
        maxPayload: 40000,
        handshakeTimeout: 10000,
        followRedirects: false,
        headers: configuration.token
          ? { Authorization: `Bearer ${configuration.token}` }
          : {},
      },
    );
    state.socket = socket;
    state.receive = { status: "connecting" };
    attach(state, socket, "client");
    socket.on("open", () => {
      if (state.lifetime.type === "closing" || state.socket !== socket) return;
      state.receive = { status: "connected" };
      enqueue(state, "opened", { peerId: "client" });
    });
  };
  let activated = false;
  const start = (registration: Registration) => {
    const key = feedId(registration);
    registrations.set(registration.id, registration);
    const running = states.get(key);
    if (running) return running;
    const configuration: Registration =
      key === registration.id
        ? registration
        : { ...registration, id: key, owner: undefined };
    const state: SocketState = {
      receive: {
        status: !configuration.enabled
          ? "disabled"
          : configuration.kind === "server"
            ? "binding"
            : "connecting",
      },
      configuration,
      intake: "ready",
      socket: null,
      server: null,
      peers: new Map(),
      retryAt: 0,
      pending: [],
      lifetime: { type: "open" },
    };
    states.set(configuration.id, state);
    if (activated) open(state);
    return state;
  };
  const open = (state: SocketState) => {
    const { configuration } = state;
    if (closed || !configuration.enabled) return;
    if (configuration.kind === "client") connect(state);
    else {
      const token = Buffer.from(`Bearer ${configuration.token}`);
      const match = (value: Buffer, expected: Buffer) =>
        value.length === expected.length && timingSafeEqual(value, expected);
      const localProtocol = "stream3.local.v1";
      const server = new WebSocketServer({
        host: "127.0.0.1",
        port: configuration.port,
        maxPayload: 40000,
        verifyClient: ({ req }: { req: IncomingMessage }) => {
          if (req.headers["sec-websocket-protocol"] === localProtocol)
            return (
              req.headers.origin === undefined &&
              req.headers.authorization === undefined
            );
          const supplied = Buffer.from(req.headers.authorization ?? "");
          return match(supplied, token);
        },
      });
      state.server = server;
      server.on("listening", () => {
        if (state.lifetime.type === "open" && state.server === server)
          state.receive = { status: "listening" };
      });
      const admit = (socket: WebSocket) => {
        if (
          state.lifetime.type !== "open" ||
          socket.readyState !== WebSocket.OPEN
        )
          return;
        const peerId = randomUUID();
        state.peers.set(peerId, socket);
        attach(state, socket, peerId);
        enqueue(state, "opened", { peerId });
      };
      server.on("connection", (socket) => {
        if (state.lifetime.type === "closing" || server.clients.size > 16) {
          socket.terminate();
          return;
        }
        if (socket.protocol !== localProtocol) return admit(socket);
        // Header-limited local programs must prove the same token before receiving
        // broadcasts, creating activities or contributing to the automation queue.
        const timeout = setTimeout(() => socket.terminate(), 3000);
        socket.once("close", () => clearTimeout(timeout));
        socket.once("error", () => socket.terminate());
        socket.once("message", (data, binary) => {
          const bytes = dataBytes(data);
          if (binary || state.lifetime.type !== "open")
            return socket.terminate();
          if (match(bytes, Buffer.from("test " + configuration.token))) {
            socket.close(1000, "stream3.ready");
            return;
          }
          if (!match(bytes, Buffer.from("auth " + configuration.token))) {
            socket.close(1008, "Authentication required");
            return;
          }
          clearTimeout(timeout);
          socket.send("stream3.authenticated");
          admit(socket);
        });
      });
      server.on("error", (cause: NodeJS.ErrnoException) =>
        fail(
          state,
          "WebSocket server could not bind its loopback port. Check whether the port is already in use.",
          cause.code && /^[A-Z0-9_]{1,64}$/.test(cause.code)
            ? cause.code
            : "BIND_FAILED",
        ),
      );
    }
  };
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      closed = true;
    }).pipe(
      Effect.andThen(
        mutationLock.withPermits(1)(
          Effect.promise(async () => {
            await Promise.all([...states.values()].map(stop));
          }),
        ),
      ),
    ),
  );
  // The installation and creator revision are derived from the executing plan.
  // An app cannot adopt a user's connection or a different installation's listener.
  const ownerOf = (caller: SocketCaller) =>
    options.actionOwner?.(caller.sourceId) ??
    options.actionOwner?.(caller.actionId);
  const current = (caller: SocketCaller) =>
    Effect.gen(function* () {
      const { items } = yield* readAutomationCatalog(options.orm);
      return items.some(
        (item) =>
          item.definition.id === caller.actionId &&
          item.revision === caller.revision &&
          item.enabled,
      );
    });
  const active = (owner: SocketOwner) =>
    ownerOf(owner) === owner.appId ? current(owner) : Effect.succeed(false);
  const detachTransport = (id: string) =>
    Effect.gen(function* () {
      const state = lookup(id);
      if (state && !inUse(state.configuration.id, id)) {
        states.delete(state.configuration.id);
        yield* external(() => stop(state));
      }
    });
  const remove = (id: string) =>
    Effect.gen(function* () {
      // Stop obsolete listeners immediately. Keep ownership until the stored
      // token is deleted so a deployment replay can finish failed retirement.
      yield* detachTransport(id);
      yield* options.orm
        .delete(coreWebsocketConfigurations)
        .where(eq(coreWebsocketConfigurations.id, id));
      registrations.delete(id);
    });
  const retire = workflow(
    mutationLock.withPermits(1)(
      Effect.uninterruptible(
        Effect.gen(function* () {
          for (const { owner, id } of registrations.values()) {
            if (owner && !(yield* active(owner))) yield* remove(id);
          }
        }),
      ),
    ),
  );
  for (const row of yield* options.orm
    .select()
    .from(coreWebsocketConfigurations)) {
    if (row.json.owner && !(yield* active(row.json.owner)))
      yield* remove(row.id);
    else start(row.json);
  }
  const flush = workflow(
    Effect.gen(function* () {
      for (const state of states.values()) {
        for (let batch = 0; batch < 32 && state.pending.length; batch++) {
          const admitted = yield* options.emit([state.pending[0]]).pipe(
            Effect.as(true),
            Effect.catch(() => Effect.succeed(false)),
          );
          if (!admitted) {
            // Keep the accepted event at the head; expose consumer backpressure
            // separately from transport readiness. Defects/interruption still escape.
            state.intake = "blocked";
            break;
          }
          state.intake = "ready";
          state.pending.shift();
        }
        if (
          needsReconnect(state) &&
          !state.pending.length &&
          state.retryAt <= Date.now()
        )
          connect(state);
      }
    }),
  );
  yield* Effect.forkScoped(
    // Read and validate saved registrations on boot. Only a host that
    // activated may contact a peer or bind its configured listeners.
    awaitActivation.pipe(
      Effect.andThen(
        Effect.sync(() => {
          activated = true;
          for (const state of states.values()) open(state);
        }),
      ),
      Effect.andThen(
        runObservers(
          mutationLock
            .withPermits(1)(flush)
            .pipe(Effect.andThen(Effect.sleep("50 millis"))),
        ),
      ),
      Effect.tapCause((cause) =>
        Effect.sync(() => {
          if (Cause.hasInterruptsOnly(cause)) return;
          intakeFailed = true;
          for (const state of states.values())
            if (state.configuration.enabled)
              fail(
                state,
                "WebSocket intake worker stopped unexpectedly. Restart Live after resolving the failure.",
                "CONSUMER_DEFECT",
              );
        }),
      ),
    ),
    { startImmediately: true },
  );
  const execute = (
    operation: CoreWebsocketOperation,
    caller?: SocketCaller,
  ): Workflow<AutomationRuntimeFields> =>
    workflow(
      Effect.gen(function* () {
        if (closed) throw error("WebSocket owner is closed");
        if (intakeFailed && operation.type !== "websocket-status")
          throw error(
            "WebSocket intake worker stopped. Restart Live before reconfiguring or sending.",
          );
        const id =
          operation.type === "websocket-configure"
            ? operation.configuration.id
            : operation.id;
        const existing = registrations.get(id);
        if (caller && !(yield* current(caller)))
          throw error("The action changed. Run the active deployment.");
        const appId = caller && ownerOf(caller);
        if (existing && existing.owner?.appId !== appId)
          throw error(
            "This WebSocket endpoint belongs to another owner. Choose a different endpoint ID.",
          );
        if (operation.type === "websocket-configure") {
          const configuration: Registration = {
            ...operation.configuration,
            owner: caller && appId ? { ...caller, appId } : undefined,
          };
          if (!configuration.id.trim())
            throw error("Give this WebSocket endpoint a name");
          if (configuration.id.startsWith("feed:"))
            throw error(
              "The feed: prefix is reserved for shared local WebSocket events",
            );
          if (configuration.kind === "client") {
            let url: URL;
            try {
              url = new URL(configuration.url);
            } catch {
              throw error("Enter a valid ws:// or wss:// URL");
            }
            if (
              !["ws:", "wss:"].includes(url.protocol) ||
              url.username ||
              url.password
            )
              throw error("Use ws:// or wss:// without embedded credentials");
            if (
              configuration.sharedReadOnly &&
              (url.protocol !== "ws:" ||
                url.hostname !== "127.0.0.1" ||
                url.pathname !== "/" ||
                url.href !== url.origin + "/" ||
                configuration.token ||
                !configuration.reconnect)
            ) {
              throw error(
                "Shared read-only feeds require an unauthenticated ws://127.0.0.1:PORT/ root and automatic reconnect",
              );
            }
          } else if (configuration.token.length < 16)
            throw error("Use a server token of at least 16 characters");
          if (!existing && registrations.size >= 16)
            throw error("Use at most 16 WebSocket endpoints");
          const previous = lookup(configuration.id);
          const sharedWithOthers =
            previous && inUse(previous.configuration.id, id);
          const key = feedId(configuration);
          const shared = key !== id;
          const destination = shared ? states.get(key) : undefined;
          const restart = destination?.receive.status === "failed";
          if (restart && destination.pending.length)
            throw error(
              "Wait for accepted WebSocket events to drain before restarting the shared feed",
            );
          const unchangedFeed =
            previous && shared && previous === destination && !restart;
          if (previous?.pending.length && !sharedWithOthers && !unchangedFeed)
            throw error(
              "Wait for accepted WebSocket events to drain before reconfiguring",
            );
          // Turning off an app listener releases its name and stored token too.
          if (appId && !configuration.enabled) {
            if (existing) yield* remove(id);
            return { configured: true } as AutomationRuntimeFields;
          }
          yield* options.orm.transaction(() =>
            options.orm
              .insert(coreWebsocketConfigurations)
              .values({ id: configuration.id, json: configuration })
              .onConflictDoUpdate({
                target: coreWebsocketConfigurations.id,
                set: { json: configuration },
              }),
          );
          if (unchangedFeed) {
            registrations.set(id, configuration);
            return { configured: true } as AutomationRuntimeFields;
          }
          if (restart) {
            states.delete(key);
            yield* external(() => stop(destination));
          }
          // Never put a synthetic close for a retired endpoint into an unrelated shared mailbox.
          const replacingPrivate =
            previous && !shared && previous.configuration.id === id;
          if (replacingPrivate) {
            if (previous.socket?.readyState === WebSocket.OPEN)
              enqueue(previous, "closed", {
                peerId: "client",
                code: 1000,
                reason: "Configuration changed",
              });
            for (const peerId of previous.peers.keys())
              enqueue(previous, "closed", {
                peerId,
                code: 1000,
                reason: "Configuration changed",
              });
          }
          if (previous) yield* detachTransport(id);
          const next = start(configuration);
          if (replacingPrivate && previous.pending.length) {
            next.pending.unshift(...previous.pending);
            wakeObservers();
          }
          return { configured: true } as AutomationRuntimeFields;
        }
        const state = lookup(operation.id);
        if (!state) throw error("Configure this WebSocket endpoint first");
        if (operation.type === "websocket-status")
          return {
            id: operation.id,
            state: state.receive.status,
            reason:
              state.receive.status === "failed" ? state.receive.reason : "",
            code: state.receive.status === "failed" ? state.receive.code : "",
            intake: state.intake,
            peers:
              state.configuration.kind === "client"
                ? state.socket?.readyState === WebSocket.OPEN
                  ? 1
                  : 0
                : state.peers.size,
            pending: state.pending.length,
          } as AutomationRuntimeFields;
        if (
          state.configuration.kind === "client" &&
          state.configuration.sharedReadOnly
        )
          throw error("Shared WebSocket feeds are read-only");
        const targets =
          state.configuration.kind === "client"
            ? [state.socket].filter((socket): socket is WebSocket => !!socket)
            : operation.peerId
              ? [state.peers.get(operation.peerId)].filter(
                  (socket): socket is WebSocket => !!socket,
                )
              : [...state.peers.values()];
        if (
          !targets.length ||
          targets.some((socket) => socket.readyState !== WebSocket.OPEN)
        )
          throw error("Selected WebSocket connection is not open");
        if (targets.some((socket) => socket.bufferedAmount > 65536))
          throw error("WebSocket outgoing buffer is full; wait before sending");
        yield* external(
          (signal) =>
            new Promise<void>((resolve, reject) => {
              let remaining = targets.length,
                settled = false;
              const timer = setTimeout(
                () =>
                  finish(
                    error(
                      "WebSocket send acknowledgement timed out; delivery is unknown and is not retried",
                    ),
                  ),
                5000,
              );
              const finish = (failure?: Error) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                signal.removeEventListener("abort", abort);
                if (failure) reject(failure);
                else resolve();
              };
              const abort = () =>
                finish(
                  error(
                    "WebSocket send interrupted; delivery is unknown and is not retried",
                  ),
                );
              signal.addEventListener("abort", abort, { once: true });
              if (signal.aborted) {
                abort();
                return;
              }
              for (const socket of targets)
                socket.send(operation.message, (failure) => {
                  if (failure)
                    finish(
                      error(
                        "WebSocket send failed; delivery is unknown and is not retried",
                      ),
                    );
                  else if (--remaining === 0) finish();
                });
            }),
        );
        return { sent: targets.length } as AutomationRuntimeFields;
      }),
    );
  return {
    retire,
    execute: (operation: CoreWebsocketOperation, caller?: SocketCaller) =>
      mutationLock.withPermits(1)(
        // Once a configuration commits, its resource transition must finish even
        // if the requesting automation is cancelled. Permit acquisition stays interruptible.
        operation.type === "websocket-configure"
          ? Effect.uninterruptible(execute(operation, caller))
          : execute(operation, caller),
      ),
  };
});
