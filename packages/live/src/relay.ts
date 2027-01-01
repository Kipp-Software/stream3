import { createHash } from "node:crypto";
import WebSocket from "ws";
import * as Schema from "effect/Schema";
import type * as Effect from "effect/Effect";
import {
  decodeInput,
  isRemoteRead,
  remoteRequestPolicy,
  PluginRelayStatusSchema,
  PluginRelayDeliveryFrameSchema,
  KickModerationIdentitySchema,
  KickModerationInboxSchema,
  type KickModerationIdentity,
  type KickModerationReason,
  type ApiPath,
  type PlatformEvent,
  type PluginRelayStatus,
  type PluginDeliveryAcknowledgement,
  type PluginDeliveryOutcome,
} from "@stream3/contracts";
import { AutomationInputAdmissionError } from "./activity-journal.ts";
import { KickKicksPayloadError } from "@stream3/providers/kick-kicks";
import { KickSubscriptionPayloadError } from "@stream3/providers/kick-subscriptions";
import { KickGiftsPayloadError } from "@stream3/providers/kick-gifts";
import { KickModerationPayloadError } from "@stream3/providers/kick-moderation";
import { RequestError } from "@stream3/workflows/errors";
import { PluginRelayRequests } from "./plugins/relay-requests.ts";
import type { makePlugins } from "./plugins/service.ts";

type Registrations = Effect.Success<
  Effect.Success<ReturnType<typeof makePlugins>>["relayRegistrations"]
>;
export const relayLimits = {
  frames: 64,
  bytes: 4 * 1024 * 1024,
  outboundBytes: 256 * 1024,
  requests: 8,
};

export type RelayHandlers = {
  registrations: () => Promise<Registrations>;
  acceptWebhook: (
    sourceId: string,
    revision: number,
    event: PlatformEvent,
  ) => Promise<void>;
  acceptKick: (
    event: PlatformEvent,
    reconcileOnly?: boolean,
  ) => Promise<boolean>;
  connected: (connected: boolean) => void;
  request?: (
    path: ApiPath,
    body: unknown,
    token: string,
    signal: AbortSignal,
  ) => Promise<unknown>;
};

/** Owns the socket, bounded delivery queue and reconnect lifecycle. Durable deliveries
 * are acknowledged only after the owning callback commits; overload disconnects so
 * the gateway retains and retries them. RPC replies bypass intake to avoid deadlock. */
export function createRelay(options: {
  hostId: string;
  connection?: { url: string; key: string };
  changed: () => void;
}) {
  const endpoint = options.connection
    ? new URL(options.connection.url)
    : undefined;
  if (endpoint) {
    if (
      !["http:", "https:"].includes(endpoint.protocol) ||
      (endpoint.protocol !== "https:" &&
        !["127.0.0.1", "localhost"].includes(endpoint.hostname))
    )
      throw new Error("Relay requires HTTPS");
    endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
    endpoint.pathname = "/host";
  }
  let attached: RelayHandlers | undefined;
  const handlers = () => {
    if (!attached) throw new RequestError("Relay is not active", 503);
    return attached;
  };
  let socket: WebSocket | undefined;
  let connected = false,
    closing = false;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let accountId: string | null = null;
  let announceAgain = false,
    announcing: Promise<void> | undefined;
  let queuedFrames = 0,
    queuedBytes = 0,
    requests = 0;
  let deliveryTail = Promise.resolve();
  const pending = new Set<Promise<unknown>>();
  const controllers = new Set<AbortController>();
  const statuses = new Map<
    string,
    { revision: number; value: PluginRelayStatus }
  >();
  const inbox = new PluginRelayRequests(() => socket);
  const kickInbox = new PluginRelayRequests<{
    action: "inspect" | "hold" | "discard";
    identity?: KickModerationIdentity;
    reason?: KickModerationReason;
  }>(() => socket, "kick-inbox");
  let heldKick:
    | { identity: KickModerationIdentity; event: PlatformEvent }
    | undefined;
  let kickControls = 0;
  const kickStatus = async (signal: AbortSignal) =>
    Schema.decodeUnknownSync(KickModerationInboxSchema)(
      await kickInbox.request({ action: "inspect" }, signal),
    );
  const current = (peer: WebSocket) =>
    !closing && socket === peer && peer.readyState === WebSocket.OPEN;
  const emptyStatus = (): PluginRelayStatus => ({
    status: connected ? "connecting" : "offline",
    url: null,
    pending: 0,
    oldestReceived: null,
    error: null,
    blockedEvents: 0,
  });
  const track = (task: Promise<unknown>) => {
    pending.add(task);
    void task.finally(() => pending.delete(task)).catch(() => {});
  };
  const send = (peer: WebSocket, message: unknown) => {
    if (!current(peer)) return;
    const text = JSON.stringify(message);
    if (
      peer.bufferedAmount + Buffer.byteLength(text) >
      relayLimits.outboundBytes
    ) {
      peer.terminate();
      return;
    }
    peer.send(text);
  };
  const announceAccount = () => {
    if (socket) send(socket, { type: "kick-account", accountId });
  };
  const announceWebhooks = () => {
    announceAgain = true;
    if (announcing) return announcing;
    announcing = (async () => {
      while (announceAgain && socket && current(socket)) {
        announceAgain = false;
        const peer = socket,
          registrations = await handlers().registrations();
        if (!current(peer)) {
          announceAgain = true;
          continue;
        }
        const ids = new Set(registrations.map((row) => row.id));
        for (const id of statuses.keys()) if (!ids.has(id)) statuses.delete(id);
        for (const registration of registrations) {
          if (statuses.get(registration.id)?.revision !== registration.revision)
            statuses.set(registration.id, {
              revision: registration.revision,
              value: emptyStatus(),
            });
          send(peer, { type: "plugin-register", registration });
        }
      }
    })()
      .catch(() => {
        for (const entry of statuses.values())
          entry.value = {
            ...entry.value,
            status: "error",
            error: "Could not register webhooks. Reconnect the relay to retry.",
          };
        options.changed();
      })
      .finally(() => {
        announcing = undefined;
      });
    track(announcing);
    return announcing;
  };
  const deliver = async (peer: WebSocket, msg: any) => {
    if (!current(peer)) return;
    if (msg.type === "kick-event") {
      const event = decodeInput("/api/metrics/event", msg.event);
      const identity = Schema.decodeUnknownSync(KickModerationIdentitySchema)(
        msg.identity,
      );
      const payload = event.payload as { broadcaster?: { user_id?: unknown } };
      const broadcaster = payload?.broadcaster?.user_id;
      if (
        (typeof broadcaster !== "string" && typeof broadcaster !== "number") ||
        identity.id !== event.id ||
        identity.accountId !== String(broadcaster) ||
        identity.fingerprint !==
          createHash("sha256").update(JSON.stringify(msg.event)).digest("hex")
      ) {
        peer.terminate();
        return;
      }
      heldKick = { identity, event };
      try {
        if (await handlers().acceptKick(event, msg.reconcileOnly === true)) {
          send(peer, { type: "kick-ack", identity });
          heldKick = undefined;
        } else if (msg.reconcileOnly !== true) peer.terminate();
      } catch (error) {
        const reason =
          error instanceof KickModerationPayloadError ||
          error instanceof KickGiftsPayloadError ||
          error instanceof KickSubscriptionPayloadError ||
          error instanceof KickKicksPayloadError
            ? "invalid-payload"
            : error instanceof AutomationInputAdmissionError
              ? error.reason === "invalid"
                ? "invalid-payload"
                : error.reason === "superseded"
                  ? undefined
                  : error.reason
              : undefined;
        if (reason) {
          if (msg.reconcileOnly === true) {
            options.changed();
            return;
          }
          const controller = new AbortController();
          controllers.add(controller);
          try {
            await kickInbox.request(
              { action: "hold", identity, reason },
              controller.signal,
            );
          } finally {
            controllers.delete(controller);
          }
          options.changed();
        }
        peer.terminate();
        throw error;
      }
    } else if (msg.type === "plugin-event") {
      const frame = Schema.decodeUnknownSync(PluginRelayDeliveryFrameSchema)(
        msg,
        { onExcessProperty: "error" },
      );
      let completion: PluginDeliveryOutcome = {
        outcome: "committed",
        revision: frame.revision,
      };
      try {
        await handlers().acceptWebhook(
          frame.event.sourceId,
          frame.revision,
          frame.event,
        );
      } catch (error) {
        if (
          !(error instanceof AutomationInputAdmissionError) ||
          error.reason !== "expired"
        )
          throw error;
        completion = { outcome: "expired", revision: frame.revision };
      }
      send(peer, {
        type: "plugin-ack",
        endpointId: frame.endpointId,
        ...completion,
        id: frame.event.id,
      } satisfies PluginDeliveryAcknowledgement);
    }
  };
  const connect = () => {
    if (closing || !options.connection) return;
    const reads = new Map<string, AbortController>();
    const peer = new WebSocket(endpoint!, {
      headers: {
        Authorization: `Bearer ${options.connection.key}`,
        "X-Stream3-Host": options.hostId,
      },
      maxPayload: 2000000,
    });
    socket = peer;
    peer.on("open", () => {
      if (!current(peer)) return;
      connected = true;
      announceAccount();
      void announceWebhooks();
      handlers().connected(true);
      options.changed();
    });
    peer.on("error", () => {});
    peer.on("close", () => {
      inbox.disconnect(peer);
      kickInbox.disconnect(peer);
      if (socket !== peer) return;
      connected = false;
      for (const controller of controllers) controller.abort();
      handlers().connected(false);
      options.changed();
      if (!closing) reconnect = setTimeout(connect, 2000);
    });
    peer.on("message", (raw) => {
      if (!current(peer)) return;
      try {
        const bytes = Array.isArray(raw)
          ? Buffer.concat(raw)
          : Buffer.from(raw as ArrayBuffer);
        const msg = JSON.parse(bytes.toString());
        if (msg.type === "cancel-read" && typeof msg.id === "string") {
          reads.get(msg.id)?.abort();
          return;
        }
        if (msg.type === "kick-inbox-result") {
          kickInbox.receive(peer, msg);
          return;
        }
        if (msg.type === "plugin-inbox-result") {
          inbox.receive(peer, msg);
          return;
        }
        if (msg.type === "plugin-registered" || msg.type === "plugin-status") {
          const entry = statuses.get(msg.sourceId);
          if (!entry || entry.revision !== msg.revision) return;
          entry.value = Schema.decodeUnknownSync(PluginRelayStatusSchema)({
            status: msg.error ? "error" : "ready",
            url: msg.url ?? null,
            pending: msg.pending ?? 0,
            oldestReceived: msg.oldestReceived ?? null,
            error: msg.error ?? null,
            blockedEvents: msg.blockedEvents ?? 0,
          });
          options.changed();
          return;
        }
        if (msg.type === "request" && typeof msg.id === "string") {
          if (requests >= relayLimits.requests) {
            send(peer, {
              id: msg.id,
              status: 503,
              body: { error: "Live control is busy. Refresh before retrying." },
            });
            return;
          }
          requests++;
          const controller = new AbortController();
          controllers.add(controller);
          const operation = (async () => {
            try {
              const policy = remoteRequestPolicy(msg.path, msg.method);
              if (policy._tag === "NotFound")
                throw new RequestError("Not found", 404);
              if (policy._tag === "MethodNotAllowed")
                throw new RequestError("Method not allowed", 405);
              if (typeof msg.token !== "string")
                throw new RequestError("Authentication required", 401);
              const request = handlers().request;
              if (!request)
                throw new RequestError("Remote controls are unavailable", 503);
              if (isRemoteRead(policy.path)) reads.set(msg.id, controller);
              const body = await request(
                policy.path,
                msg.body,
                msg.token,
                controller.signal,
              );
              if (!controller.signal.aborted)
                send(peer, { id: msg.id, status: 200, body });
            } catch (error) {
              if (controller.signal.aborted) return;
              send(peer, {
                id: msg.id,
                status: error instanceof RequestError ? error.status : 400,
                body: {
                  error:
                    error instanceof Error ? error.message : "Request failed",
                },
              });
            } finally {
              requests--;
              controllers.delete(controller);
              if (reads.get(msg.id) === controller) reads.delete(msg.id);
            }
          })();
          track(operation);
          return;
        }
        if (msg.type !== "kick-event" && msg.type !== "plugin-event") return;
        if (
          queuedFrames >= relayLimits.frames ||
          queuedBytes + bytes.length > relayLimits.bytes
        ) {
          peer.terminate();
          return;
        }
        queuedFrames++;
        queuedBytes += bytes.length;
        const operation = deliveryTail
          .then(() => deliver(peer, msg))
          .catch(() => {
            // Retain the event; invalidate queued Kick successors before any later admission.
            if (msg.type === "kick-event") peer.terminate();
          })
          .finally(() => {
            queuedFrames--;
            queuedBytes -= bytes.length;
          });
        deliveryTail = operation;
        track(operation);
      } catch {
        /* Malformed frames cannot acknowledge work or execute requests. */
      }
    });
  };
  let shutdown: Promise<void> | undefined;
  return {
    start: (next: RelayHandlers) => {
      if (!attached && !closing) {
        attached = next;
        connect();
      }
    },
    status: () => ({
      connected,
      url: options.connection
        ? `${options.connection.url.replace(/\/$/, "")}/h/${options.hostId}`
        : "",
    }),
    account: (id: string | null) => {
      accountId = id;
      announceAccount();
    },
    announceWebhooks,
    pluginStatus: (
      id: string,
      revision: number,
    ): PluginRelayStatus | undefined => {
      if (!options.connection) return undefined;
      const entry = statuses.get(id);
      if (entry?.revision !== revision) return emptyStatus();
      return connected ? entry.value : { ...entry.value, status: "offline" };
    },
    request: inbox.request.bind(inbox),
    kickStatus,
    recoverKick: (
      identity: KickModerationIdentity,
      action: "retry" | "discard",
      signal: AbortSignal,
    ) => {
      if (kickControls >= 8)
        return Promise.reject(
          new RequestError("Too many Kick recovery requests", 429),
        );
      kickControls++;
      const operation = deliveryTail
        .then(async () => {
          if (signal.aborted || closing)
            throw new RequestError("Kick recovery cancelled", 499);
          const cached = heldKick;
          const selectedCached =
            cached &&
            cached.identity.id === identity.id &&
            cached.identity.incarnation === identity.incarnation &&
            cached.identity.fingerprint === identity.fingerprint &&
            cached.identity.accountId === identity.accountId &&
            cached.identity.revision === identity.revision;
          if (identity.accountId === accountId && !selectedCached)
            throw new RequestError(
              "Wait for the selected Kick event to be checked, then refresh before recovery",
              409,
            );
          if (
            cached &&
            selectedCached &&
            cached.identity.accountId === accountId
          ) {
            let accepted = false;
            try {
              accepted = await handlers().acceptKick(
                cached.event,
                action === "discard",
              );
            } catch (error) {
              if (
                action === "retry" ||
                (!(error instanceof KickModerationPayloadError) &&
                  !(error instanceof KickGiftsPayloadError) &&
                  !(error instanceof KickSubscriptionPayloadError) &&
                  !(error instanceof KickKicksPayloadError) &&
                  !(
                    error instanceof AutomationInputAdmissionError &&
                    [
                      "invalid",
                      "identity-conflict",
                      "expired",
                      "capacity",
                    ].includes(error.reason)
                  ))
              )
                throw error;
            }
            if (accepted) {
              if (socket)
                send(socket, { type: "kick-ack", identity: cached.identity });
              heldKick = undefined;
              return {
                outcome: "accepted" as const,
                status: await kickStatus(signal),
              };
            }
          }
          if (action === "retry")
            throw new RequestError(
              "The selected Kick event is not ready to retry. Reconnect the original account and refresh.",
              409,
            );
          const result = await kickInbox.request(
            { action: "discard", identity },
            signal,
          );
          heldKick = undefined;
          options.changed();
          return Schema.decodeUnknownSync(
            Schema.Struct({
              outcome: Schema.Literals([
                "discarded",
                "no-longer-pending",
                "accepted",
              ]),
              status: KickModerationInboxSchema,
            }),
          )(result);
        })
        .finally(() => {
          kickControls--;
        });
      deliveryTail = operation.then(
        () => {},
        () => {},
      );
      track(operation);
      return operation;
    },
    close: () =>
      (shutdown ??= (async () => {
        closing = true;
        if (reconnect) clearTimeout(reconnect);
        for (const controller of controllers) controller.abort();
        const disconnected =
          socket && socket.readyState !== WebSocket.CLOSED
            ? new Promise<void>((resolve) =>
                socket!.once("close", () => resolve()),
              )
            : Promise.resolve();
        if (socket) {
          inbox.disconnect(socket);
          kickInbox.disconnect(socket);
          socket.terminate();
        }
        await disconnected;
        await Promise.allSettled(pending);
      })()),
  };
}
