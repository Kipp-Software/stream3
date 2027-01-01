import { twitchSubscriptionKey } from "./twitch-subscription-key.ts";
import { providerEndpoint } from "@stream3/providers/testing-transport";
import { readTwitchSubscriptionInventory } from "./twitch-subscription-diagnostics.ts";
import { TwitchPyramidAdmissionError } from "../twitch-pyramid-error.ts";
import type { TwitchPyramidCapture } from "./twitch-pyramids.ts";
import { RequestError } from "@stream3/workflows/errors";
import { MetricsError } from "../metrics/errors.ts";
import { PersistenceError } from "@stream3/workflows";
import {
  projectTwitchLatestSubscriber,
  isTwitchSubscriptionActivity,
} from "@stream3/providers/twitch-latest-subscriber";
import type {
  TwitchConnectionEvent,
  TwitchSubscriptionInventory,
} from "@stream3/contracts";
import { isYoutubeSupportType } from "@stream3/providers/youtube-support-events";
import { isYoutubeMembershipType } from "@stream3/providers/youtube-membership-events";
import { isYoutubeModeType } from "@stream3/providers/youtube-mode-events";
import { isTwitchCheerRaidType } from "@stream3/providers/twitch-cheer-raid-events";
import { isTwitchChannelLifecycleType } from "@stream3/providers/twitch-channel-lifecycle-events";
import { isTwitchHypeTrainType } from "@stream3/providers/twitch-hype-train-events";
import { randomUUID } from "node:crypto";
import { isTwitchSharedChatType } from "@stream3/providers/twitch-channel-coordination";
import { isTwitchCharityDonationType } from "@stream3/providers/twitch-charity-donation";
import { isTwitchBitsUseType } from "@stream3/providers/twitch-powerup-events";
import {
  isTwitchAutomaticRewardType,
  isTwitchCustomPowerUpType,
} from "@stream3/providers/twitch-automatic-powerup-events";
import { isTwitchCustomRewardType } from "@stream3/providers/twitch-reward-events";
import { isTwitchPredictionType } from "@stream3/providers/twitch-predictions";
import { AutomationInputAdmissionError } from "../activity-journal.ts";
import { isTwitchPollType } from "@stream3/providers/twitch-polls";
import { isProviderTimestamp } from "@stream3/providers/provider-time";
import {
  decodeYoutubePoll,
  projectYoutubePoll,
  youtubePollSelectionEqual,
} from "@stream3/providers/youtube-poll-events";
import type { EventBinding, YoutubePollDelivery } from "./event-authority.ts";
import { YoutubeBroadcasts } from "./provider-live.ts";
import { decodeProvider, ProviderError } from "@stream3/providers/accounts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Deferred from "effect/Deferred";
import { eventMailbox } from "./event-mailbox.ts";
import { abortable } from "./abortable.ts";
import { youtubeStream } from "./youtube-stream.ts";
import { TwitchChatMetadata } from "./chat-assets.ts";
import { chatEventTypes } from "../chat/service.ts";
import WebSocket from "ws";
import { setTimeout as sleep } from "node:timers/promises";
import {
  alertProviderEvents,
  alertProviderEventAuthorized,
  isTwitchOperationalType,
  twitchOperationalDescriptors,
  type AccountConnection,
  youtubeChatMessageEvent,
  youtubePresenceEvent,
  type YoutubeBroadcastTarget,
  type PlatformEvent,
  type TwitchIrcMetadataTarget,
  type TwitchIrcMetadataSnapshot,
  type TwitchIrcMetadataCapture,
  twitchIrcMetadataGraceMs,
} from "@stream3/contracts";

import type { AccountSession } from "@stream3/providers/accounts";
import {
  projectTwitchOperationalNotification,
  twitchOperationalCondition,
  type TwitchOperationalProjection,
  type TwitchOperationalObservation,
} from "./twitch-operational.ts";

const subscriptionReceipt = Schema.decodeUnknownSync(
  Schema.Struct({
    data: Schema.Array(
      Schema.Struct({
        id: Schema.String.check(Schema.isMinLength(1)),
        status: Schema.Literal("enabled"),
        type: Schema.String,
        version: Schema.String,
        condition: Schema.Record(Schema.String, Schema.NullOr(Schema.String)),
        transport: Schema.Struct({
          method: Schema.Literal("websocket"),
          session_id: Schema.String,
        }),
      }),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
  }),
);
const isTwitchCapturedType = (type: string) =>
  type === "channel.chat.notification" ||
  type === "channel.subscribe" ||
  isTwitchSubscriptionActivity(type) ||
  isTwitchChannelLifecycleType(type) ||
  isTwitchHypeTrainType(type) ||
  type === "channel.chat_settings.update" ||
  isTwitchCheerRaidType(type) ||
  isTwitchSharedChatType(type) ||
  isTwitchPollType(type) ||
  isTwitchPredictionType(type) ||
  isTwitchCustomRewardType(type) ||
  isTwitchAutomaticRewardType(type) ||
  isTwitchCustomPowerUpType(type) ||
  isTwitchBitsUseType(type) ||
  isTwitchCharityDonationType(type);
export { twitchSubscriptionKey };
export type TwitchBotChatContribution = {
  isCurrent: () => boolean;
  create: (
    sessionId: string,
  ) => Promise<{ status: number | undefined; body: unknown }>;
  remove: (subscriptionId: string) => Promise<number | undefined>;
  readiness: (ready: boolean, reason?: string) => void;
};
export type TwitchBotWhisperContribution = TwitchBotChatContribution & {
  scopes: () => readonly string[];
};
export type TwitchBotWhisperControl = {
  set: (
    contribution: TwitchBotWhisperContribution | undefined,
  ) => Promise<void>;
};
export type TwitchBotChatControl = {
  set: (contribution: TwitchBotChatContribution | undefined) => Promise<void>;
};
const chatSubscriptionResponse = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      status: Schema.Literal("enabled"),
      type: Schema.Literal("channel.chat.message"),
      version: Schema.Literal("1"),
      condition: Schema.Struct({
        broadcaster_user_id: Schema.String,
        user_id: Schema.String,
      }),
      transport: Schema.Struct({
        method: Schema.Literal("websocket"),
        session_id: Schema.String,
      }),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});
export function decodeTwitchChatSubscription(
  body: unknown,
  status: number | undefined,
  broadcasterId: string,
  userId: string,
  sessionId: string,
) {
  if (status !== 202)
    throw Error("Twitch did not confirm the chat subscription.");
  const selected = Schema.decodeUnknownSync(chatSubscriptionResponse)(body)
    .data[0]!;
  if (
    selected.condition.broadcaster_user_id !== broadcasterId ||
    selected.condition.user_id !== userId ||
    selected.transport.session_id !== sessionId
  )
    throw Error("Twitch confirmed a different chat subscription.");
  return selected.id;
}
const whisperSubscriptionResponse = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      status: Schema.Literal("enabled"),
      type: Schema.Literal("user.whisper.message"),
      version: Schema.Literal("1"),
      condition: Schema.Struct({ user_id: Schema.String }),
      transport: Schema.Struct({
        method: Schema.Literal("websocket"),
        session_id: Schema.String,
      }),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});
export function decodeTwitchWhisperSubscription(
  body: unknown,
  status: number | undefined,
  userId: string,
  sessionId: string,
) {
  if (status !== 202)
    throw Error("Twitch did not confirm the Whisper subscription.");
  const selected = Schema.decodeUnknownSync(whisperSubscriptionResponse)(body)
    .data[0]!;
  if (
    selected.condition.user_id !== userId ||
    selected.transport.session_id !== sessionId
  )
    throw Error("Twitch confirmed a different Whisper subscription.");
  return selected.id;
}
export type EventHooks = {
  subscriptionDiagnostics?: (
    read: () => Promise<TwitchSubscriptionInventory>,
  ) => () => void;
  durableChat?: () => boolean;
  pyramid?: (
    receivedAt: number,
    incarnation: string,
  ) => TwitchPyramidCapture | undefined;
  notificationMetadata?: (
    target: TwitchIrcMetadataTarget,
    deadlineMono: number,
  ) => Promise<TwitchIrcMetadataSnapshot>;
  /** Capability supplied only by the owning primary YouTube account worker. */
  youtubeSupport?: {
    accountId: string;
    incarnation: string;
    startedAt: number;
    isCurrent: () => boolean;
  };
  demand?: {
    current: () => ReadonlySet<string>;
    subscribe: (listener: () => void) => () => void;
  };
  chatBinding?: { broadcasterId: string; readinessOnly: true };
  session: (force?: boolean) => Promise<AccountSession>;
  request: (
    url: string,
    init?: RequestInit,
    response?: (status: number) => void,
  ) => Promise<unknown>;
  botChat?: (control: TwitchBotChatControl) => () => void;
  botWhisper?: (control: TwitchBotWhisperControl) => () => void;
  whisperReady?: (ready: boolean, reason?: string) => void;
  whisperScopes?: () => readonly string[];
  ingest: (event: PlatformEvent, binding?: EventBinding) => Promise<unknown>;
  connection?: (event: TwitchConnectionEvent) => void;
  operational?: (observation: TwitchOperationalObservation) => Promise<void>;
  operationalGap?: (
    reason: "overload" | "invalid" | "disconnected",
    accountId: string,
  ) => void;
  health: (state: AccountConnection["events"], error?: string) => void;
  video: (id?: string, chatId?: string) => Promise<void>;
};
export function twitchSubscriptions(accountId: string, scopes: string[]) {
  const result: {
    type: string;
    version: string;
    condition: Record<string, string>;
  }[] = [
    {
      type: "channel.raid",
      version: "1",
      condition: { to_broadcaster_user_id: accountId },
    },
  ];
  result.push({
    type: "channel.raid",
    version: "1",
    condition: { from_broadcaster_user_id: accountId },
  });
  for (const type of [
    "channel.shared_chat.begin",
    "channel.shared_chat.update",
    "channel.shared_chat.end",
  ])
    result.push({
      type,
      version: "1",
      condition: { broadcaster_user_id: accountId },
    });
  if (scopes.includes("user:read:chat"))
    for (const type of [
      "channel.chat.message",
      "channel.chat_settings.update",
      "channel.chat.notification",
      "channel.chat.message_delete",
      "channel.chat.clear",
      "channel.chat.clear_user_messages",
    ])
      result.push({
        type,
        version: "1",
        condition: { broadcaster_user_id: accountId, user_id: accountId },
      });
  for (const descriptor of alertProviderEvents.filter(
    (item) => item.platform === "twitch" && item.type !== "channel.raid",
  ))
    if (alertProviderEventAuthorized(descriptor, scopes)) {
      const { type, version } = descriptor;
      result.push({
        type,
        version,
        condition: {
          broadcaster_user_id: accountId,
          ...(["channel.follow", "channel.shoutout.receive"].includes(type)
            ? { moderator_user_id: accountId }
            : {}),
        },
      });
    }
  for (const descriptor of twitchOperationalDescriptors)
    if (
      descriptor.authorization.every((alternatives) =>
        alternatives.some((scope) => scopes.includes(scope)),
      )
    )
      result.push({
        type: descriptor.type,
        version: descriptor.version,
        condition: twitchOperationalCondition(descriptor.condition, accountId),
      });
  return result;
}
export function safeTwitchReconnect(url: unknown): string {
  if (typeof url !== "string")
    throw new Error("Invalid EventSub reconnect address");
  const parsed = new URL(url);
  if (
    parsed.protocol !== "wss:" ||
    parsed.hostname !== "eventsub.wss.twitch.tv" ||
    parsed.port ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/ws"
  )
    throw new Error("Invalid EventSub reconnect address");
  return parsed.href;
}
class EventSubTransportError extends Error {
  constructor(
    phase: "connect" | "close" | "keepalive",
    code?: string | number,
  ) {
    const safeCode =
      typeof code === "number"
        ? String(code)
        : [
              "ENOTFOUND",
              "EAI_AGAIN",
              "ECONNREFUSED",
              "ECONNRESET",
              "ETIMEDOUT",
              "CERT_HAS_EXPIRED",
              "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
              "SELF_SIGNED_CERT_IN_CHAIN",
              "DEPTH_ZERO_SELF_SIGNED_CERT",
              "ERR_TLS_CERT_ALTNAME_INVALID",
            ].includes(code ?? "")
          ? code
          : undefined;
    super(
      `EventSub ${phase} failed${safeCode ? ` (${safeCode})` : ""}. Reconnecting…`,
    );
  }
}
export async function twitchEvents(
  hooks: EventHooks,
  signal: AbortSignal,
  endpoint = "wss://eventsub.wss.twitch.tv/ws",
) {
  let failures = 0;
  const metadata = new TwitchChatMetadata();
  while (!signal.aborted) {
    hooks.health("connecting");
    try {
      await twitchConnection(hooks, signal, endpoint, metadata);
      failures = 0;
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ProviderError && error.status === 401) throw error;
      hooks.health(
        "degraded",
        error instanceof AutomationInputAdmissionError &&
          error.reason === "capacity"
          ? error.message
          : error instanceof ProviderError
            ? `EventSub registration/request failed (HTTP ${error.status}). ${error.message}${error.retryAfterMs ? ` Retry in at least ${Math.ceil(error.retryAfterMs / 1000)} seconds.` : ""}`
            : error instanceof EventSubTransportError
              ? error.message
              : "Chat and alert connection interrupted. Reconnecting…",
      );
      const delay = error instanceof ProviderError ? error.retryAfterMs : 0;
      await sleep(
        Math.max(delay, Math.min(30000, 1000 * 2 ** failures++)) +
          Math.random() * 500,
        undefined,
        { signal },
      );
    }
  }
}
async function twitchConnection(
  hooks: EventHooks,
  signal: AbortSignal,
  endpoint: string,
  metadata: TwitchChatMetadata,
) {
  const session = await hooks.session();
  if (signal.aborted) return;
  const subscriptions = hooks.chatBinding
    ? twitchSubscriptions(session.accountId, session.scopes)
        .filter(
          (item) =>
            item.type === "channel.chat.message" ||
            item.type === "user.whisper.message",
        )
        .map((item) =>
          item.type === "channel.chat.message"
            ? {
                ...item,
                condition: {
                  broadcaster_user_id: hooks.chatBinding!.broadcasterId,
                  user_id: session.accountId,
                },
              }
            : item,
        )
    : twitchSubscriptions(session.accountId, session.scopes);
  const requested = new Set(subscriptions.map(twitchSubscriptionKey));
  const allowed = new Set<string>();
  // Fetch decorations while EventSub connects so the first message can render promptly.
  if (!hooks.chatBinding) void metadata.get(hooks, session.accountId);
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const done = yield* Deferred.make<void, unknown>();
        let current: WebSocket | undefined;
        let currentSessionId = "";
        let settingsEpoch = randomUUID();
        let keepaliveSeconds = 10;
        const sockets = new Set<WebSocket>();
        const retired = new WeakSet<WebSocket>();
        let watchdog: ReturnType<typeof setTimeout>;
        let ended = false;
        let transportReady = false,
          chatReady = false;
        let queuedDurable = 0;
        type Slot = "chat" | "whisper";
        type ContributionState = {
          contribution?: TwitchBotChatContribution;
          owned?: { id: string; owner: TwitchBotChatContribution };
          cleanupUnknown: boolean;
          revoked?: TwitchBotChatContribution;
          tuple: {
            type: string;
            version: string;
            condition: Record<string, string>;
          };
          key: string;
          requested: boolean;
        };
        const slot = (
          type: string,
          condition: Record<string, string>,
        ): ContributionState => {
          const tuple = { type, version: "1", condition };
          const key = twitchSubscriptionKey(tuple);
          return {
            tuple,
            key,
            requested: subscriptions.some(
              (item) => twitchSubscriptionKey(item) === key,
            ),
            cleanupUnknown: false,
          };
        };
        const slots: Record<Slot, ContributionState> = {
          chat: slot("channel.chat.message", {
            broadcaster_user_id: session.accountId,
            user_id: session.accountId,
          }),
          whisper: slot("user.whisper.message", { user_id: session.accountId }),
        };
        const broadcasterRequestsChat = slots.chat.requested;
        const stopContributions = () => {
          for (const value of Object.values(slots))
            value.contribution?.readiness(false);
          hooks.whisperReady?.(false);
        };
        const pendingControls = new Set<{
          resolve: () => void;
          reject: (error: unknown) => void;
        }>();
        let unregisterDemand: (() => void) | undefined;
        let demandQueued = false;
        const unregisterDiagnostics = hooks.subscriptionDiagnostics?.(() => {
          if (ended || signal.aborted || !currentSessionId)
            return Promise.resolve({
              status: "unavailable",
              reason: "not-listening",
            });
          const selectedSession = currentSessionId;
          return readTwitchSubscriptionInventory(
            (url) => hooks.request(url),
            selectedSession,
            () =>
              !ended && !signal.aborted && currentSessionId === selectedSession,
          );
        });
        const ownedSubscriptions = new Map<string, string>();
        const denied = new Map<string, string>();
        const revoked = new Map<string, string>();
        let unregisterBotChat: (() => void) | undefined;
        let unregisterBotWhisper: (() => void) | undefined;
        const finish = (error?: unknown) => {
          if (ended) return;
          if (chatReady) {
            chatReady = false;
            hooks.connection?.("stream3.twitch.chat.disconnected");
          }
          if (transportReady) {
            transportReady = false;
            hooks.connection?.("stream3.twitch.eventsub.disconnected");
          }
          if (error && current && !signal.aborted)
            hooks.operationalGap?.("disconnected", session.accountId);
          ended = true;
          stopContributions();
          unregisterDemand?.();
          unregisterDiagnostics?.();
          unregisterBotChat?.();
          unregisterBotWhisper?.();
          for (const pending of pendingControls)
            pending.reject(Error("Twitch socket was retired."));
          pendingControls.clear();
          clearTimeout(watchdog);
          signal.removeEventListener("abort", abort);
          for (const socket of sockets) socket.terminate();
          Deferred.doneUnsafe(done, error ? Effect.fail(error) : Effect.void);
        };
        const pressure = (paused: boolean) => {
          for (const socket of sockets) {
            if (paused) socket.pause();
            else socket.resume();
          }
        };
        const abort = () => {
          if (queuedDurable)
            hooks.operationalGap?.("disconnected", session.accountId);
          finish();
        };
        yield* Effect.addFinalizer(() => Effect.sync(() => finish()));
        signal.addEventListener("abort", abort, { once: true });
        const arm = (seconds: number) => {
          clearTimeout(watchdog);
          watchdog = setTimeout(
            () => finish(new EventSubTransportError("keepalive")),
            (seconds + 5) * 1000,
          );
        };
        type Delivery =
          | { kind: "demand" }
          | {
              kind: "wire";
              receivedAt: number;
              pyramid?: TwitchPyramidCapture;
              durableChat: boolean;
              message: any;
              socket: WebSocket;
              migrating: boolean;
            }
          | {
              kind: "bot-subscription";
              slot: Slot;
              resolve: () => void;
              reject: (error: unknown) => void;
            };
        const inbox = yield* eventMailbox<Delivery>({
          capacity: 256,
          process: Effect.fnUntraced(handle),
          failed: finish,
          pressure,
        });
        unregisterDemand = hooks.demand?.subscribe(() => {
          if (ended || signal.aborted || demandQueued) return;
          demandQueued = true;
          if (!inbox.offer({ kind: "demand" }, "control")) {
            demandQueued = false;
            finish(Error("EventSub demand control queue exceeded capacity"));
          }
        });
        const control = (slot: Slot): TwitchBotChatControl => ({
          set(next) {
            if (ended || signal.aborted)
              return Promise.reject(Error("Twitch socket was retired."));
            const state = slots[slot];
            if (state.contribution !== next)
              state.contribution?.readiness(false);
            state.contribution = next;
            return new Promise<void>((resolve, reject) => {
              const entry = {
                kind: "bot-subscription" as const,
                slot,
                resolve,
                reject,
              };
              if (!inbox.offer(entry, "control")) {
                reject(
                  Error("Bot subscription control queue exceeded capacity."),
                );
                finish(
                  Error("Bot subscription control queue exceeded capacity."),
                );
              } else pendingControls.add(entry);
            });
          },
        });
        unregisterBotChat = hooks.botChat?.(control("chat"));
        let whisperAuthority: TwitchBotWhisperContribution | undefined;
        unregisterBotWhisper = hooks.botWhisper?.({
          set(next) {
            whisperAuthority = next;
            return control("whisper").set(next);
          },
        });
        async function reconcileContribution(slot: Slot) {
          if (ended || signal.aborted || !currentSessionId) return;
          const state = slots[slot];
          const desired = state.contribution?.isCurrent()
            ? state.contribution
            : undefined;
          if (state.cleanupUnknown) {
            desired?.readiness(
              false,
              "Bot subscription cleanup is unconfirmed. Reconnect the broadcaster transport before retrying.",
            );
            throw Error("Bot subscription cleanup is unconfirmed.");
          }
          if (state.owned && state.owned.owner !== desired) {
            const previous = state.owned;
            allowed.delete(state.key);
            try {
              if ((await previous.owner.remove(previous.id)) !== 204)
                throw Error("Unconfirmed bot subscription deletion.");
            } catch {
              state.cleanupUnknown = true;
              desired?.readiness(
                false,
                "Bot subscription cleanup is unconfirmed. Reconnect the broadcaster transport before retrying.",
              );
              throw Error("Bot subscription cleanup is unconfirmed.");
            }
            state.owned = undefined;
            if (!state.requested) requested.delete(state.key);
          }
          if (
            ended ||
            signal.aborted ||
            !desired ||
            state.contribution !== desired ||
            !desired.isCurrent()
          )
            return;
          if (state.revoked === desired) {
            desired.readiness(
              false,
              "Twitch revoked the bot subscription. Reconnect the bot account to restore permission.",
            );
            return;
          }
          if (allowed.has(state.key)) {
            desired.readiness(true);
            return;
          }
          const capturedSession = currentSessionId;
          try {
            const result = await desired.create(capturedSession);
            const id =
              slot === "whisper"
                ? decodeTwitchWhisperSubscription(
                    result.body,
                    result.status,
                    session.accountId,
                    capturedSession,
                  )
                : decodeTwitchChatSubscription(
                    result.body,
                    result.status,
                    session.accountId,
                    session.accountId,
                    capturedSession,
                  );
            state.owned = { id, owner: desired };
            requested.add(state.key);
            if (ended || signal.aborted) return;
            if (state.contribution !== desired || !desired.isCurrent()) {
              await reconcileContribution(slot);
              return;
            }
            allowed.add(state.key);
            desired.readiness(true);
          } catch (error) {
            if (state.owned) throw error;
            // A dispatch with no usable acknowledgement may have created a remote resource.
            // Do not retry or adopt a conflict until this socket's lifetime ends.
            state.cleanupUnknown = true;
            desired.readiness(
              false,
              "Bot subscription creation is unconfirmed. Reconnect the broadcaster transport before retrying.",
            );
            throw Error("Bot subscription creation is unconfirmed.");
          }
        }
        const connect = (url: string, migrating: boolean) => {
          const incarnation = randomUUID();
          const socket = new WebSocket(providerEndpoint(url), {
            maxPayload: 1000000,
            handshakeTimeout: 10000,
          });
          sockets.add(socket);
          socket.on("error", (error: Error & { code?: string }) => {
            if (!retired.has(socket))
              finish(new EventSubTransportError("connect", error.code));
          });
          socket.on("close", (code) => {
            sockets.delete(socket);
            if (socket === current || !current)
              finish(new EventSubTransportError("close", code));
          });
          socket.on("message", (raw) => {
            const receivedAt = performance.now();
            if (ended || signal.aborted) return;
            // Keepalive is transport health; it must not wait behind slow subscription/event writes.
            let message: any;
            try {
              message = JSON.parse(
                new TextDecoder().decode(
                  Array.isArray(raw) ? Buffer.concat(raw) : raw,
                ),
              );
            } catch {
              finish(new Error("Invalid EventSub message"));
              return;
            }
            if (socket === current) arm(keepaliveSeconds);
            const display =
              message.metadata?.message_type === "notification" &&
              message.payload?.subscription?.type === "channel.chat.message";
            const pyramid = display
              ? hooks.pyramid?.(receivedAt, incarnation)
              : undefined;
            const durableChat =
              display && (!!pyramid || hooks.durableChat?.() === true);
            const durable =
              durableChat ||
              (message.metadata?.message_type === "notification" &&
                typeof message.payload?.subscription?.type === "string" &&
                (isTwitchOperationalType(message.payload.subscription.type) ||
                  isTwitchCapturedType(message.payload.subscription.type)));
            if (
              !inbox.offer(
                {
                  kind: "wire",
                  message,
                  socket,
                  migrating,
                  receivedAt,
                  pyramid,
                  durableChat,
                },
                display && !durableChat ? "display" : "control",
              )
            ) {
              if (!signal.aborted)
                hooks.operationalGap?.("overload", session.accountId);
              finish(new Error("EventSub control queue exceeded capacity"));
            } else if (durable) queuedDurable++;
          });
        };
        async function reconcileDemand() {
          const selectedSession = currentSessionId;
          const demandCurrent = () =>
            !ended && !signal.aborted && selectedSession === currentSessionId;
          const desired = hooks.demand?.current();
          for (const [key, type] of denied)
            if (desired && !desired.has(type)) denied.delete(key);
          for (const [key, id] of ownedSubscriptions) {
            const subscription = subscriptions.find(
              (item) => twitchSubscriptionKey(item) === key,
            )!;
            if (!desired || desired.has(subscription.type)) continue;
            let status: number | undefined;
            await hooks.request(
              `https://api.twitch.tv/helix/eventsub/subscriptions?id=${encodeURIComponent(id)}`,
              { method: "DELETE" },
              (value) => {
                status = value;
              },
            );
            if (!demandCurrent()) return;
            if (status !== 204)
              throw Error("EventSub subscription cleanup was not confirmed");
            ownedSubscriptions.delete(key);
            allowed.delete(key);
          }
          for (const subscription of subscriptions) {
            const key = twitchSubscriptionKey(subscription);
            if (
              allowed.has(key) ||
              denied.has(key) ||
              revoked.has(key) ||
              (desired && !desired.has(subscription.type))
            )
              continue;
            if (!demandCurrent()) return;
            try {
              let responseStatus: number | undefined;
              const response = await hooks.request(
                "https://api.twitch.tv/helix/eventsub/subscriptions",
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    ...subscription,
                    transport: {
                      method: "websocket",
                      session_id: currentSessionId,
                    },
                  }),
                },
                (status) => {
                  responseStatus = status;
                },
              );
              if (!demandCurrent()) return;
              if (!hooks.demand && subscription.type === "channel.chat.message")
                decodeTwitchChatSubscription(
                  response,
                  responseStatus,
                  subscription.condition.broadcaster_user_id!,
                  subscription.condition.user_id!,
                  currentSessionId,
                );
              if (
                !hooks.demand &&
                subscription.type === "user.whisper.message"
              ) {
                decodeTwitchWhisperSubscription(
                  response,
                  responseStatus,
                  subscription.condition.user_id!,
                  currentSessionId,
                );
              }
              if (hooks.demand) {
                const decoded = subscriptionReceipt(response);
                const row = decoded.data[0];
                if (
                  responseStatus !== 202 ||
                  decoded.data.length !== 1 ||
                  !row?.id ||
                  twitchSubscriptionKey(row) !== key ||
                  row.transport.session_id !== currentSessionId
                )
                  throw Error(
                    "EventSub subscription creation was not confirmed",
                  );
                ownedSubscriptions.set(key, row.id);
              }
              if (subscription.type === "user.whisper.message")
                hooks.whisperReady?.(true);
              allowed.add(key);
              if (subscription.type === "channel.chat.message" && !chatReady) {
                chatReady = true;
                hooks.connection?.("stream3.twitch.chat.connected");
              }
            } catch (error) {
              if (!demandCurrent()) return;
              if (subscription.type === "user.whisper.message")
                hooks.whisperReady?.(
                  false,
                  "Twitch did not confirm Whisper receive permission.",
                );
              if (
                !(error instanceof ProviderError) ||
                ![403, 409].includes(error.status)
              ) {
                if (error instanceof ProviderError) {
                  const failure = new ProviderError(
                    error.status,
                    error.reason,
                    error.retryAfterMs,
                  );
                  failure.message = `Subscription ${subscription.type} on session ${currentSessionId}: ${error.message}`;
                  throw failure;
                }
                throw error;
              }
              denied.set(key, subscription.type);
              allowed.delete(twitchSubscriptionKey(subscription));
            }
          }
          if (!demandCurrent()) return;
          const failed = [...denied.values(), ...revoked.values()].filter(
            (type) => !desired || desired.has(type),
          );
          hooks.health(
            failed.length ? "degraded" : "listening",
            failed.length
              ? `Some chat or alert features need additional platform permissions: ${failed.join(", ")}.`
              : undefined,
          );
        }
        // Keep the provider's error identity for transport and storage retry decisions.
        const provider = <A>(run: () => Promise<A>) =>
          Effect.tryPromise({ try: run, catch: (error) => error });
        // A socket failure must not start another registration while an earlier
        // one is settling. Retiring the account cancels the wait in either case.
        const registration = (run: () => Promise<void>) =>
          Effect.uninterruptible(provider(() => abortable(signal, run)));
        function* handle(delivery: Delivery) {
          if (delivery.kind === "demand") {
            demandQueued = false;
            if (currentSessionId && !ended && !signal.aborted)
              yield* registration(reconcileDemand);
            return;
          }
          if (delivery.kind === "bot-subscription") {
            yield* registration(() =>
              reconcileContribution(delivery.slot),
            ).pipe(
              Effect.match({
                onSuccess: delivery.resolve,
                onFailure: delivery.reject,
              }),
              Effect.ensuring(
                Effect.sync(() => pendingControls.delete(delivery)),
              ),
            );
            return;
          }
          const {
            message,
            socket,
            migrating,
            receivedAt,
            pyramid,
            durableChat,
          } = delivery;
          if (
            durableChat ||
            (message.metadata?.message_type === "notification" &&
              typeof message.payload?.subscription?.type === "string" &&
              (isTwitchOperationalType(message.payload.subscription.type) ||
                isTwitchCapturedType(message.payload.subscription.type)))
          )
            queuedDurable--;
          if (ended || signal.aborted) return;
          const type = message.metadata?.message_type;
          if (type === "session_welcome") {
            const previous = current;
            current = socket;
            if (previous && previous !== socket) {
              retired.add(previous);
              previous.close();
            }
            const info = message.payload.session;
            if (typeof info?.id !== "string" || !info.id)
              throw Error("Invalid Twitch session identity.");
            currentSessionId = info.id;
            if (!transportReady) {
              transportReady = true;
              hooks.connection?.("stream3.twitch.eventsub.connected");
            }
            settingsEpoch = randomUUID();
            keepaliveSeconds =
              Number(info.keepalive_timeout_seconds) || keepaliveSeconds;
            arm(keepaliveSeconds);
            if (!migrating) {
              yield* registration(reconcileDemand);
            }
            // Each slot reports its own unavailable state.
            for (const slot of ["chat", "whisper"] as const)
              yield* registration(() => reconcileContribution(slot)).pipe(
                Effect.ignore,
              );
          } else if (socket === current) {
            arm(keepaliveSeconds);
            if (type === "session_reconnect")
              connect(
                safeTwitchReconnect(message.payload.session.reconnect_url),
                true,
              );
            if (type === "revocation") {
              try {
                const sub = message.payload?.subscription;
                const key = twitchSubscriptionKey(sub);
                if (
                  !requested.has(key) ||
                  sub.transport?.session_id !== currentSessionId ||
                  message.metadata?.subscription_type !== sub.type ||
                  message.metadata?.subscription_version !== sub.version
                )
                  throw Error("Conflicting Twitch subscription revocation.");
                const selectedSlot =
                  key === slots.chat.key
                    ? slots.chat
                    : key === slots.whisper.key
                      ? slots.whisper
                      : undefined;
                if (selectedSlot?.owned && sub.id !== selectedSlot.owned.id)
                  throw Error("Conflicting bot subscription ID.");
                const ownedId = ownedSubscriptions.get(key);
                if (ownedId && sub.id !== ownedId)
                  throw Error("Conflicting Twitch subscription ID.");
                ownedSubscriptions.delete(key);
                revoked.set(key, sub.type);
                allowed.delete(key);
                if (sub.type === "user.whisper.message")
                  hooks.whisperReady?.(
                    false,
                    "Twitch revoked the Whisper subscription.",
                  );
                if (selectedSlot) {
                  selectedSlot.contribution?.readiness(
                    false,
                    "Twitch revoked the shared subscription. Reconnect to restore permission.",
                  );
                  if (selectedSlot.owned) {
                    selectedSlot.revoked = selectedSlot.owned.owner;
                    selectedSlot.owned = undefined;
                    if (!selectedSlot.requested) requested.delete(key);
                    return;
                  }
                }
                if (sub.type === "channel.chat.message" && chatReady) {
                  chatReady = false;
                  hooks.connection?.("stream3.twitch.chat.disconnected");
                }
                hooks.operationalGap?.("disconnected", session.accountId);
              } catch {
                hooks.operationalGap?.("invalid", session.accountId);
                finish(new Error("Invalid Twitch subscription revocation."));
                return;
              }
              hooks.health(
                "degraded",
                "The platform revoked a chat or alert subscription. Reconnect to restore permissions.",
              );
            }
            if (type === "notification") {
              const sub = message.payload?.subscription;
              if (
                !subscriptions.some((value) => value.type === sub?.type) &&
                !Object.values(slots).some(
                  (value) => value.owned && value.tuple.type === sub?.type,
                )
              )
                return;
              let subscriptionKey: string;
              try {
                subscriptionKey = twitchSubscriptionKey(sub);
                if (!requested.has(subscriptionKey))
                  throw Error("Unexpected subscription condition.");
              } catch {
                hooks.operationalGap?.("invalid", session.accountId);
                throw Error("Invalid Twitch subscription identity.");
              }
              if (!allowed.has(subscriptionKey)) return;
              if (
                sub.type === "channel.chat.message" &&
                (hooks.chatBinding?.readinessOnly ||
                  !broadcasterRequestsChat ||
                  !!slots.chat.owned)
              )
                return;
              const moderationCoordination =
                sub.type === "channel.moderate" &&
                ["raid", "unraid"].includes(message.payload.event?.action);
              if (
                typeof sub?.type === "string" &&
                isTwitchOperationalType(sub.type) &&
                !moderationCoordination
              ) {
                if (!hooks.operational || !allowed.has(subscriptionKey)) return;
                const whisperScopes =
                  hooks.whisperScopes?.() ??
                  (whisperAuthority?.isCurrent()
                    ? whisperAuthority.scopes()
                    : session.scopes);
                if (
                  sub.type === "user.whisper.message" &&
                  !["user:read:whispers", "user:manage:whispers"].some(
                    (scope) => whisperScopes.includes(scope),
                  )
                )
                  return;
                let projection: TwitchOperationalProjection;
                try {
                  projection = projectTwitchOperationalNotification(
                    session.accountId,
                    sub.type === "user.whisper.message"
                      ? whisperScopes
                      : session.scopes,
                    message,
                  );
                } catch {
                  hooks.operationalGap?.("invalid", session.accountId);
                  throw new Error("Invalid Twitch operational notification.");
                }
                if (!signal.aborted && projection.kind === "event") {
                  // Intake retains the delivery synchronously. Only the socket's
                  // wait for its receipt ends when this session is retired.
                  const accept = hooks.operational;
                  yield* provider(() => accept(projection.observation));
                }
                return;
              }
              const account =
                sub?.condition?.broadcaster_user_id ||
                sub?.condition?.to_broadcaster_user_id ||
                sub?.condition?.from_broadcaster_user_id;
              const coordinationMessage =
                moderationCoordination ||
                isTwitchSharedChatType(sub.type) ||
                (sub.type === "channel.raid" &&
                  sub.condition.from_broadcaster_user_id === session.accountId);
              const payloadAccount =
                sub.type === "channel.raid"
                  ? message.payload.event?.[
                      coordinationMessage
                        ? "from_broadcaster_user_id"
                        : "to_broadcaster_user_id"
                    ]
                  : message.payload.event?.broadcaster_user_id;
              const notificationMessage =
                sub.type === "channel.chat.notification";
              const subscriptionMessage = sub.type === "channel.subscribe";
              const capturedMessage =
                moderationCoordination || isTwitchCapturedType(sub.type);
              const audienceVersion =
                moderationCoordination ||
                isTwitchAutomaticRewardType(sub.type) ||
                isTwitchHypeTrainType(sub.type) ||
                sub.type === "channel.follow" ||
                sub.type === "channel.update"
                  ? "2"
                  : "1";
              if (
                !allowed.has(subscriptionKey) ||
                (!capturedMessage && account !== session.accountId)
              )
                return;
              const chatMessage = sub.type === "channel.chat.message";
              if (
                capturedMessage &&
                (account !== session.accountId ||
                  sub.version !== audienceVersion ||
                  (notificationMessage &&
                    sub.condition?.user_id !== session.accountId) ||
                  payloadAccount !== session.accountId ||
                  message.metadata?.subscription_type !== sub.type ||
                  message.metadata?.subscription_version !== audienceVersion ||
                  typeof message.metadata?.message_id !== "string" ||
                  !message.metadata.message_id ||
                  message.metadata.message_id.length > 512 ||
                  typeof message.metadata?.message_timestamp !== "string" ||
                  !isProviderTimestamp(message.metadata.message_timestamp))
              ) {
                hooks.operationalGap?.("invalid", session.accountId);
                throw new Error(
                  "Invalid Twitch audience event account or notification envelope.",
                );
              }
              if (
                chatMessage &&
                (sub.version !== "1" ||
                  message.metadata?.subscription_type !==
                    "channel.chat.message" ||
                  message.metadata?.subscription_version !== "1" ||
                  message.payload.event?.broadcaster_user_id !==
                    session.accountId ||
                  sub.condition?.user_id !== session.accountId ||
                  typeof message.metadata.message_timestamp !== "string" ||
                  !isProviderTimestamp(message.metadata.message_timestamp))
              )
                throw new Error(
                  "Twitch chat identity or timestamp does not match the subscribed account.",
                );
              const subscriber = subscriptionMessage
                ? projectTwitchLatestSubscriber(message.payload.event, {
                    accountId: session.accountId,
                    messageId: message.metadata.message_id,
                    messageTimestamp: message.metadata.message_timestamp,
                  })
                : undefined;
              const observedEvent: PlatformEvent = Object.freeze({
                id: message.metadata.message_id,
                sourceId: "twitch",
                type: sub.type,
                observedAt: Date.parse(message.metadata.message_timestamp),
                payload: subscriber
                  ? subscriber.payload
                  : sub.type === "channel.chat.message" ||
                      sub.type === "channel.chat.notification"
                    ? {
                        ...message.payload.event,
                        chatAssets: metadata.current(hooks, session.accountId),
                      }
                    : message.payload.event,
              });
              let metadataSnapshot:
                | Promise<TwitchIrcMetadataSnapshot>
                | undefined;
              const capture: TwitchIrcMetadataCapture | undefined =
                (notificationMessage || chatMessage) &&
                hooks.notificationMetadata
                  ? (target) =>
                      (metadataSnapshot ??= Promise.resolve().then(() =>
                        hooks.notificationMetadata!(
                          target,
                          receivedAt + twitchIrcMetadataGraceMs,
                        ),
                      ))
                  : undefined;
              const capturedBinding: EventBinding | undefined = subscriber
                ? {
                    kind: "subscription",
                    projection: subscriber,
                    messageId: message.metadata.message_id,
                    messageTimestamp: message.metadata.message_timestamp,
                    accountId: session.accountId,
                    channelId: session.accountId,
                    isCurrent: () =>
                      !signal.aborted &&
                      !ended &&
                      socket === current &&
                      allowed.has(subscriptionKey),
                  }
                : chatMessage || capturedMessage
                  ? {
                      ...(notificationMessage ? { receivedAt, capture } : {}),
                      ...(chatMessage ? { pyramid, capture, receivedAt } : {}),
                      epoch: settingsEpoch,
                      kind: chatMessage
                        ? "chat"
                        : sub.type === "channel.chat_settings.update"
                          ? "chatSettings"
                          : coordinationMessage
                            ? "channelCoordination"
                            : isTwitchSubscriptionActivity(sub.type)
                              ? "subscriptionActivity"
                              : isTwitchCheerRaidType(sub.type)
                                ? "cheerRaid"
                                : isTwitchChannelLifecycleType(sub.type)
                                  ? "channelLifecycle"
                                  : isTwitchHypeTrainType(sub.type)
                                    ? "hypeTrain"
                                    : notificationMessage
                                      ? "chatNotification"
                                      : isTwitchPollType(sub.type)
                                        ? "poll"
                                        : isTwitchPredictionType(sub.type)
                                          ? "prediction"
                                          : isTwitchCustomRewardType(sub.type)
                                            ? "reward"
                                            : isTwitchAutomaticRewardType(
                                                  sub.type,
                                                )
                                              ? "automaticReward"
                                              : isTwitchCustomPowerUpType(
                                                    sub.type,
                                                  )
                                                ? "customPowerUp"
                                                : isTwitchBitsUseType(sub.type)
                                                  ? "bitsUse"
                                                  : "charityDonation",
                      accountId: session.accountId,
                      channelId: session.accountId,
                      isCurrent: () =>
                        !signal.aborted &&
                        !ended &&
                        socket === current &&
                        allowed.has(subscriptionKey),
                    }
                  : undefined;
              if (
                (subscriber || notificationMessage || chatMessage) &&
                capturedBinding
              )
                Object.freeze(capturedBinding);
              let storageFailures = 0;
              while (true) {
                if (
                  (subscriber || notificationMessage || chatMessage) &&
                  !capturedBinding?.isCurrent()
                )
                  return;
                // Direct admissions own their writes until they settle. Backoff
                // and waits for retained receipts remain interruptible.
                const result = yield* Effect.result(
                  Effect.uninterruptible(
                    provider(() =>
                      hooks.ingest(observedEvent, capturedBinding),
                    ),
                  ),
                );
                if (result._tag === "Success") {
                  if (storageFailures) {
                    const unavailable = [
                      ...denied.values(),
                      ...revoked.values(),
                    ];
                    hooks.health(
                      unavailable.length ? "degraded" : "listening",
                      unavailable.length
                        ? `Some chat or alert features need additional platform permissions: ${unavailable.join(", ")}.`
                        : undefined,
                    );
                  }
                  break;
                }
                const error = result.failure;
                if (
                  ((subscriber &&
                    error instanceof MetricsError &&
                    !error.admissionReason &&
                    (error.persistence || error.retryable)) ||
                    ((notificationMessage || chatMessage) &&
                      error instanceof PersistenceError) ||
                    (chatMessage &&
                      error instanceof TwitchPyramidAdmissionError)) &&
                  capturedBinding?.isCurrent()
                ) {
                  const pyramidBlocked =
                    error instanceof TwitchPyramidAdmissionError &&
                    error.reason !== "superseded";
                  if (pyramidBlocked && capturedBinding?.kind === "chat")
                    capturedBinding.pyramid?.blocked(error.message);
                  hooks.health(
                    "degraded",
                    pyramidBlocked
                      ? error.message
                      : "Captured event is waiting for storage. Retrying the same event before later events…",
                  );
                  yield* Effect.sleep(
                    Math.min(30000, 1000 * 2 ** storageFailures),
                  );
                  storageFailures = Math.min(storageFailures + 1, 6);
                  continue;
                }
                if (
                  capturedMessage &&
                  error instanceof AutomationInputAdmissionError &&
                  error.reason === "invalid"
                )
                  hooks.operationalGap?.("invalid", session.accountId);
                return yield* Effect.fail(error);
              }
            }
          }
        }
        arm(10);
        connect(endpoint, false);
        if (signal.aborted) finish();
        yield* Deferred.await(done);
      }),
    ),
  );
}
const youtubeAlerts = new Set(
  alertProviderEvents
    .filter((item) => item.platform === "youtube")
    .map((item) => item.type),
);
export const youtubePacketLimits = {
  bytes: 2_000_000,
  items: 2000,
  cursor: 2048,
} as const;
/** One owned packet is immutable across validation/admission retries. */
function captureYoutubePacket(value: any) {
  try {
    JSON.stringify(value);
  } catch {
    throw new RequestError(
      "YouTube returned an invalid chat packet; delivery cannot advance.",
      422,
    );
  }
  const packet = structuredClone(value);
  const pending: object[] = [packet];
  while (pending.length) {
    const next = pending.pop()!;
    for (const child of Object.values(next))
      if (child !== null && typeof child === "object") pending.push(child);
    Object.freeze(next);
  }
  return packet;
}
function prepareYoutubePacket(
  packet: any,
  context: { accountId: string; liveChatId: string; broadcastId: string },
  incarnation: string,
  sequence: number,
  observedAt: number,
  continuity: "continuous" | "partial",
) {
  const bytes = Buffer.byteLength(JSON.stringify(packet));
  if (
    bytes > youtubePacketLimits.bytes ||
    !Array.isArray(packet.items ?? []) ||
    (packet.items?.length ?? 0) +
      (packet.activePollItem === undefined ? 0 : 1) >
      youtubePacketLimits.items ||
    (packet.nextPageToken !== undefined &&
      (typeof packet.nextPageToken !== "string" ||
        packet.nextPageToken.length > youtubePacketLimits.cursor ||
        /[\p{Cc}\p{Cf}]/u.test(packet.nextPageToken)))
  )
    throw new RequestError(
      "YouTube chat packet exceeds supported bounds (2 MB, 2000 items, 2048-character cursor). Delivery cannot advance; reconnect after resolving the unsupported packet.",
      413,
    );
  const entries: { message: any; poll?: YoutubePollDelivery }[] = [];
  for (const [index, message] of (packet.items ?? []).entries()) {
    if (message?.snippet?.type === "pollEvent") {
      const projection = projectYoutubePoll(
        decodeYoutubePoll(message),
        context,
      );
      entries.push({
        message: projection.payload,
        poll: {
          id: `youtube-poll:${incarnation}:${sequence}:${index}`,
          observedAt,
          continuity,
          provenance: "message",
          projection,
        },
      });
    } else entries.push({ message });
  }
  if (packet.activePollItem !== undefined) {
    if (packet.activePollItem?.snippet?.type !== "pollEvent")
      throw new RequestError(
        "YouTube returned an invalid active poll snapshot; the packet remains held.",
        422,
      );
    const projection = projectYoutubePoll(
      decodeYoutubePoll(packet.activePollItem),
      context,
    );
    const previous = entries.findLast(
      (entry) =>
        entry.poll?.projection.identity.messageId ===
        projection.identity.messageId,
    );
    if (
      previous?.poll &&
      youtubePollSelectionEqual(previous.poll.projection, projection)
    ) {
      previous.poll = { ...previous.poll, provenance: "message-and-snapshot" };
    } else {
      const conflicting = previous?.poll !== undefined;
      if (conflicting)
        for (const entry of entries)
          if (
            entry.poll?.projection.identity.messageId ===
            projection.identity.messageId
          )
            entry.poll = {
              ...entry.poll,
              continuity: "partial",
              provenance: "conflicting-snapshot",
            };
      const index = packet.items?.length ?? 0;
      entries.push({
        message: projection.payload,
        poll: {
          id: `youtube-poll:${incarnation}:${sequence}:${index}`,
          observedAt,
          continuity: conflicting ? "partial" : continuity,
          provenance: conflicting ? "conflicting-snapshot" : "active-snapshot",
          projection,
        },
      });
    }
  }
  // Projection objects are private facts, not body-supplied authority.
  const pending: object[] = [entries];
  while (pending.length) {
    const next = pending.pop()!;
    for (const child of Object.values(next))
      if (
        child !== null &&
        typeof child === "object" &&
        !Object.isFrozen(child)
      )
        pending.push(child);
    Object.freeze(next);
  }
  return entries;
}
export type YoutubeWait = (ms: number, signal: AbortSignal) => Promise<void>;

// Server-streaming delivery resumes by cursor. Initial history never replays celebrations.
export async function youtubeEvents(
  hooks: EventHooks,
  signal: AbortSignal,
  checks = 3,
  stream = youtubeStream,
  target: YoutubeBroadcastTarget | null = null,
  wait: YoutubeWait = (ms, abort) => sleep(ms, undefined, { signal: abort }),
) {
  const supportWorker =
    hooks.youtubeSupport && Object.freeze({ ...hooks.youtubeSupport });
  let remaining = checks;
  let discoveryDelay = 0;
  const startedAt = supportWorker?.startedAt ?? Date.now();
  const wantsMessages = () =>
    hooks.demand?.current().has(youtubeChatMessageEvent) === true;
  let messageSource = wantsMessages() ? { since: startedAt } : undefined;
  const wantsHistory = () =>
    hooks.demand?.current().has(youtubePresenceEvent) === true;
  let historySource = wantsHistory() ? { since: startedAt } : undefined;
  const stopDemand = hooks.demand?.subscribe(() => {
    const wanted = wantsMessages();
    if (wanted !== (messageSource !== undefined))
      messageSource = wanted
        ? { since: Math.max(startedAt, Date.now()) }
        : undefined;
    const historyWanted = wantsHistory();
    if (historyWanted !== (historySource !== undefined))
      historySource = historyWanted
        ? { since: Math.max(startedAt, Date.now()) }
        : undefined;
  });
  let packetSequence = 0;
  let partialNextPacket = true;
  let lastAcknowledgedPoll: YoutubePollDelivery | undefined;
  let chatAccountId = "";
  let videoId = "";
  let chatId = "",
    pageToken = "",
    failures = 0;
  try {
    while (!signal.aborted) {
      try {
        if (!chatId) {
          if (discoveryDelay) await wait(discoveryDelay, signal);
          remaining = Math.max(0, remaining - 1);
          discoveryDelay =
            remaining > 0 ? 2000 * 2 ** (checks - remaining - 1) : 60000;
          hooks.health("waiting");
          const broadcasts = decodeProvider(
            YoutubeBroadcasts,
            await hooks.request(
              target
                ? `https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet,status&id=${encodeURIComponent(target.broadcastId)}`
                : "https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet,status&broadcastStatus=active&broadcastType=all&maxResults=50",
            ),
          );
          const session = await hooks.session();
          const owned = broadcasts.items.filter(
            (item) => item.snippet.channelId === session.accountId,
          );
          const live = target
            ? owned.find(
                (item) =>
                  item.id === target.broadcastId &&
                  session.accountId === target.accountId &&
                  item.status?.lifeCycleStatus === "live",
              )
            : owned.length === 1 && !broadcasts.nextPageToken
              ? owned[0]
              : undefined;
          if (!target && (owned.length > 1 || broadcasts.nextPageToken))
            hooks.health(
              "degraded",
              "Multiple YouTube broadcasts are active. Select a broadcast through broadcast setup.",
            );
          await hooks.video(live?.id, live?.snippet.liveChatId);
          if (!live) {
            continue;
          }
          // Metadata commands still use the discovered broadcast when chat is disabled.
          if (!live.snippet.liveChatId) continue;
          chatAccountId = session.accountId;
          videoId = live.id;
          chatId = live.snippet.liveChatId;
          pageToken = "";
        }
        const session = await hooks.session();
        if (session.accountId !== chatAccountId)
          throw new Error("YouTube chat account changed.");
        const selectedChatId = chatId;
        const selectedAccountId = chatAccountId;
        const selectedVideoId = videoId;
        partialNextPacket = true;
        lastAcknowledgedPoll = undefined;
        for await (const data of stream(
          session.accessToken,
          chatId,
          pageToken,
          signal,
        )) {
          const packet = captureYoutubePacket(data);
          if (!Number.isSafeInteger(++packetSequence))
            throw new RequestError(
              "YouTube packet sequence capacity reached; reconnect before continuing.",
              409,
            );
          const observedAt = Date.now();
          const packetCurrent = () =>
            !signal.aborted &&
            chatId === selectedChatId &&
            chatAccountId === selectedAccountId &&
            videoId === selectedVideoId &&
            (!supportWorker || supportWorker.isCurrent());
          let prepared: ReturnType<typeof prepareYoutubePacket> | undefined;
          let prepareFailures = 0;
          while (!prepared) {
            if (!packetCurrent()) return;
            try {
              prepared = prepareYoutubePacket(
                packet,
                {
                  accountId: selectedAccountId,
                  liveChatId: selectedChatId,
                  broadcastId: selectedVideoId,
                },
                supportWorker?.incarnation ?? "unbound",
                packetSequence,
                observedAt,
                partialNextPacket ? "partial" : "continuous",
              );
            } catch (error) {
              hooks.health(
                "degraded",
                error instanceof RequestError
                  ? error.message
                  : "YouTube poll snapshot cannot be validated. The packet remains held; reconnect after checking the selected chat and supported poll fields.",
              );
              await wait(
                Math.min(60000, 2000 * 2 ** prepareFailures++),
                signal,
              );
            }
          }
          for (const entry of prepared) {
            if (!packetCurrent()) return;
            const message = entry.message;
            const at = Date.parse(message?.snippet?.publishedAt);
            const poll = entry.poll;
            const mode = isYoutubeModeType(message?.snippet?.type);
            if (
              !mode &&
              !youtubeAlerts.has(message?.snippet?.type) &&
              !chatEventTypes.has(message?.snippet?.type)
            )
              continue;
            if (!Number.isFinite(at)) {
              // Known malformed messages are retained like any other failed callback.
              let invalidFailures = 0;
              while (packetCurrent()) {
                hooks.health(
                  "degraded",
                  "YouTube message timestamp is invalid. The packet remains held; reconnect after checking the selected chat.",
                );
                await wait(
                  Math.min(60000, 2000 * 2 ** invalidFailures++),
                  signal,
                );
              }
              return;
            }
            if (
              (mode || youtubeAlerts.has(message.snippet.type)) &&
              at < startedAt &&
              message.snippet.type !== "giftEvent" &&
              !poll
            )
              continue;
            const chatMessage = message.snippet.type === "textMessageEvent";
            const support =
              mode ||
              isYoutubeSupportType(message.snippet.type) ||
              isYoutubeMembershipType(message.snippet.type) ||
              message.snippet.type === "giftEvent" ||
              message.snippet.type === "userBannedEvent" ||
              message.snippet.type === "tombstone" ||
              message.snippet.type === "messageDeletedEvent" ||
              !!poll;
            // One retained acknowledgement removes redundant continuous inputs without hiding A→B→A.
            if (
              poll?.continuity === "continuous" &&
              lastAcknowledgedPoll?.continuity === "continuous" &&
              poll.provenance !== "conflicting-snapshot" &&
              poll.provenance === lastAcknowledgedPoll.provenance &&
              youtubePollSelectionEqual(
                lastAcknowledgedPoll.projection,
                poll.projection,
              )
            )
              continue;
            const event = Object.freeze({
              id: message.id,
              sourceId: "youtube",
              type: message.snippet.type,
              observedAt: at,
              payload: message,
            });
            const entrySource = messageSource;
            const entryHistory = historySource;
            const chatContext = supportWorker
              ? Object.freeze({
                  videoId: selectedVideoId,
                  incarnation: supportWorker.incarnation,
                  workerStartedAt: supportWorker.startedAt,
                  ...(entrySource === undefined
                    ? {}
                    : { sourceStartedAt: entrySource.since }),
                  ...(entryHistory === undefined
                    ? {}
                    : { historyStartedAt: entryHistory.since }),
                  isHistoryCurrent: () =>
                    !signal.aborted &&
                    entryHistory !== undefined &&
                    historySource === entryHistory,
                  isSourceCurrent: () =>
                    !signal.aborted &&
                    entrySource !== undefined &&
                    messageSource === entrySource,
                })
              : undefined;
            let deliveryFailures = 0;
            while (true) {
              if (!packetCurrent()) return;
              try {
                if (
                  (chatMessage || support) &&
                  message.snippet.liveChatId !== selectedChatId
                )
                  throw new RequestError(
                    "YouTube message does not belong to the selected live chat; the packet remains held.",
                    422,
                  );
                if (
                  support &&
                  (!supportWorker ||
                    supportWorker.accountId !== selectedAccountId ||
                    !selectedVideoId)
                )
                  throw new RequestError(
                    "YouTube support delivery requires its captured primary account worker; the packet remains held.",
                    422,
                  );
                await hooks.ingest(
                  event,
                  support && supportWorker
                    ? {
                        kind: "youtubeSupport",
                        accountId: selectedAccountId,
                        videoId: selectedVideoId,
                        liveChatId: selectedChatId,
                        incarnation: supportWorker.incarnation,
                        workerStartedAt: supportWorker.startedAt,
                        ...(poll ? { poll } : {}),
                        isCurrent: packetCurrent,
                      }
                    : chatMessage
                      ? {
                          kind: "chat",
                          accountId: selectedAccountId,
                          channelId: selectedChatId,
                          ...(chatContext
                            ? {
                                youtube: chatContext,
                              }
                            : {}),
                          isCurrent: packetCurrent,
                        }
                      : undefined,
                );
                if (poll) lastAcknowledgedPoll = poll;
                break;
              } catch (error) {
                hooks.health(
                  "degraded",
                  error instanceof ProviderError ||
                    error instanceof RequestError
                    ? error.message
                    : "Chat and alert delivery is waiting for admission. Retrying the held packet…",
                );
                await wait(
                  Math.min(60000, 2000 * 2 ** deliveryFailures++),
                  signal,
                );
              }
            }
          }
          if (!packetCurrent()) return;
          // Advance only after every event in this packet commits, so reconnects cannot skip writes.
          pageToken = packet.nextPageToken ?? pageToken;
          partialNextPacket = false;
          failures = 0;
          hooks.health("listening");
          if (packet.offlineAt) {
            chatId = "";
            videoId = "";
            pageToken = "";
            await hooks.video();
            hooks.health("waiting");
            discoveryDelay = 60000;
            break;
          }
        }
        if (!signal.aborted && chatId) await wait(1000, signal);
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ProviderError && error.status === 401) {
          await hooks.session(true);
          continue;
        }
        if (
          error instanceof ProviderError &&
          error.reason === "liveChatEnded"
        ) {
          chatId = "";
          videoId = "";
          pageToken = "";
          await hooks.video();
          hooks.health("waiting");
          discoveryDelay = 60000;
          continue;
        }
        hooks.health(
          "degraded",
          error instanceof ProviderError || error instanceof RequestError
            ? error.message
            : "Chat and alert delivery interrupted. Retrying…",
        );
        if (!chatId) {
          discoveryDelay = Math.max(
            discoveryDelay,
            error instanceof ProviderError ? error.retryAfterMs : 0,
          );
          continue;
        }
        await wait(
          Math.max(
            error instanceof ProviderError ? error.retryAfterMs : 0,
            Math.min(60000, 2000 * 2 ** failures++),
          ),
          signal,
        );
      }
    }
  } finally {
    messageSource = undefined;
    historySource = undefined;
    stopDemand?.();
  }
}
export const kickEvents = [
  "chat.message.sent",
  "moderation.banned",
  ...alertProviderEvents
    .filter((item) => item.platform === "kick")
    .map((item) => item.type),
];
