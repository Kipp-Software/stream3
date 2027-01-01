import type { AccountConnection, TwitchBotStatus } from "@stream3/contracts";
import {
  providerJson,
  ProviderError,
  type AccountSession,
} from "@stream3/providers/accounts";
import type { EventDemand } from "../automation/event-demand.ts";
import type {
  EventHooks,
  TwitchBotChatControl,
  TwitchBotWhisperControl,
  TwitchBotChatContribution,
  TwitchBotWhisperContribution,
} from "./events.ts";
import { abortable } from "./abortable.ts";
import { twitchDemand } from "./twitch-demand.ts";

type BotBinding = {
  initialSession: AccountSession;
  broadcaster: Pick<AccountSession, "accountId" | "clientId">;
  isCurrent: () => boolean;
  session: () => AccountSession | undefined;
  update: (
    state: Partial<Pick<AccountConnection, "events" | "eventError">> & {
      whisperEvents?: TwitchBotStatus["whisperEvents"];
    },
  ) => void;
  readiness: (ready: boolean) => void;
  refresh: (force?: boolean) => Promise<AccountSession>;
  request: (
    url: string,
    init: RequestInit,
    signal: AbortSignal,
    observer: { dispatch: () => void; response: (status: number) => void },
  ) => Promise<unknown>;
  operational: (
    event: Parameters<NonNullable<EventHooks["operational"]>>[0],
    signal: AbortSignal,
  ) => ReturnType<NonNullable<EventHooks["operational"]>>;
  events: (hooks: EventHooks, signal: AbortSignal) => Promise<void>;
  eventDemand?: EventDemand;
};

/** Owns bot subscriptions and drains withdrawals before credential retirement */
export class TwitchBotOwner {
  private botPermissionsChanged?: () => void;
  private botSubscriptionWork?: Promise<unknown>;
  private botChatControl?: TwitchBotChatControl;
  private botChatContribution?: TwitchBotChatContribution;
  private botWhisperControl?: TwitchBotWhisperControl;
  private botWhisperContribution?: TwitchBotWhisperContribution;
  private worker?: {
    controller: AbortController;
    task: Promise<void>;
    stop: () => void;
  };

  constructor(private readonly lifetime: AbortSignal) {}

  permissionsChanged() {
    this.botPermissionsChanged?.();
  }

  whisperScopes() {
    return this.botWhisperContribution?.isCurrent()
      ? this.botWhisperContribution.scopes()
      : [];
  }

  bindChat(control: TwitchBotChatControl) {
    this.botChatControl = control;
    if (this.botChatContribution)
      void control.set(this.botChatContribution).catch(() => {});
    return () => {
      if (this.botChatControl === control) this.botChatControl = undefined;
    };
  }

  bindWhisper(control: TwitchBotWhisperControl) {
    this.botWhisperControl = control;
    if (this.botWhisperContribution)
      void control.set(this.botWhisperContribution).catch(() => {});
    return () => {
      if (this.botWhisperControl === control)
        this.botWhisperControl = undefined;
    };
  }

  abort() {
    this.worker?.stop();
    this.worker?.controller.abort();
  }

  async stop() {
    const worker = this.worker;
    if (!worker) return;
    worker.stop();
    worker.controller.abort();
    await worker.task;
    if (this.worker === worker) this.worker = undefined;
  }

  /** Closing the broadcaster socket retires an uncertain shared contribution */
  transportClosed() {
    this.worker = undefined;
  }

  activate(binding: BotBinding) {
    if (this.worker)
      throw Error("Stop the previous bot binding before activation");
    const session = binding.initialSession;
    const controller = new AbortController();
    const signal = controller.signal;
    const current = () => !signal.aborted && binding.isCurrent();
    let ready = false;
    const transition = (next: boolean) => {
      if (ready === next) return;
      ready = next;
      binding.readiness(next);
    };
    const permissionsChanged = () => {
      if (!current()) return;
      if (!binding.session()?.scopes.includes("user:read:chat")) {
        transition(false);
        void this.botChatControl?.set(undefined).catch(() => {});
        binding.update({
          events: "degraded",
          eventError:
            "Reconnect the bot account with user:read:chat permission.",
        });
      }
      if (
        !["user:read:whispers", "user:manage:whispers"].some((scope) =>
          binding.session()?.scopes.includes(scope),
        )
      ) {
        void this.botWhisperControl?.set(undefined).catch(() => {});
        binding.update({
          whisperEvents: {
            status: "unavailable",
            error: "Reconnect the bot account with Whisper receive permission.",
          },
        });
      }
    };
    this.botPermissionsChanged = permissionsChanged;
    let withdrawal: Promise<void> | undefined;
    let sharedContribution: TwitchBotChatContribution | undefined;
    let sharedWhisper: TwitchBotWhisperContribution | undefined;
    const stop = () => {
      if (this.botPermissionsChanged === permissionsChanged)
        this.botPermissionsChanged = undefined;
      transition(false);
      if (
        sharedContribution &&
        this.botChatContribution === sharedContribution
      ) {
        this.botChatContribution = undefined;
        withdrawal = this.botChatControl?.set(undefined) ?? Promise.resolve();
        void withdrawal.catch(() => {});
      }
      if (sharedWhisper && this.botWhisperContribution === sharedWhisper) {
        this.botWhisperContribution = undefined;
        const previous = withdrawal;
        const whisperWithdrawal =
          this.botWhisperControl?.set(undefined) ?? Promise.resolve();
        withdrawal = Promise.allSettled([previous, whisperWithdrawal]).then(
          (results) => {
            for (const result of results)
              if (result.status === "rejected") throw result.reason;
          },
        );
        void withdrawal.catch(() => {});
      }
      binding.update({
        events: "offline",
        whisperEvents: { status: "offline", error: null },
      });
    };
    if (session.accountId === binding.broadcaster.accountId) {
      const task = new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true }),
      ).then(async () => {
        try {
          await withdrawal;
        } catch {
          binding.update({
            events: "degraded",
            eventError:
              "Bot subscription cleanup is unconfirmed. Reconnect the broadcaster transport before disconnecting the bot.",
            whisperEvents: {
              status: "unavailable",
              error:
                "Bot subscription cleanup is unconfirmed. Reconnect the broadcaster transport before disconnecting the bot.",
            },
          });
          throw Error(
            "Bot subscription cleanup is unconfirmed; the saved bot credential was retained.",
          );
        }
      });
      void task.catch(() => {});
      this.worker = { controller, task, stop };
      if (session.clientId !== binding.broadcaster.clientId) {
        binding.update({
          events: "degraded",
          eventError:
            "Same-account bot readiness requires the same Twitch application as the broadcaster connection.",
          whisperEvents: {
            status: "unavailable",
            error:
              "Same-account bot reception requires the same Twitch application as the broadcaster connection.",
          },
        });
        return;
      }
      let cleanupSession = session;
      const requestSubscription = async (
        credential: AccountSession,
        init: RequestInit,
        id?: string,
      ) => {
        let status: number | undefined;
        const deadline = AbortSignal.any([
          this.lifetime,
          AbortSignal.timeout(15000),
        ]);
        const url = new URL(
          "https://api.twitch.tv/helix/eventsub/subscriptions",
        );
        if (id) url.searchParams.set("id", id);
        const headers = new Headers(init.headers);
        headers.set("Authorization", `Bearer ${credential.accessToken}`);
        headers.set("Client-Id", credential.clientId);
        if (this.botSubscriptionWork)
          throw Error("A previous bot subscription request is still settling.");
        const work = providerJson(
          url.href,
          { ...init, headers },
          deadline,
          (value) => {
            status = value;
          },
        );
        this.botSubscriptionWork = work;
        const settled = () => {
          if (this.botSubscriptionWork === work)
            this.botSubscriptionWork = undefined;
        };
        void work.then(settled, settled);
        const body = await abortable(deadline, () => work);
        return { status, body };
      };
      sharedContribution = {
        isCurrent: () =>
          current() && !!binding.session()?.scopes.includes("user:read:chat"),
        create: (sessionId) => {
          if (
            !current() ||
            !binding.session()?.scopes.includes("user:read:chat")
          )
            return Promise.reject(Error("Bot chat binding was superseded."));
          cleanupSession = binding.session()!;
          return requestSubscription(cleanupSession, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: "channel.chat.message",
              version: "1",
              condition: {
                broadcaster_user_id: binding.broadcaster.accountId,
                user_id: session.accountId,
              },
              transport: { method: "websocket", session_id: sessionId },
            }),
          });
        },
        remove: async (id) =>
          (await requestSubscription(cleanupSession, { method: "DELETE" }, id))
            .status,
        readiness: (next, reason) => {
          if (next && !current()) return;
          transition(next);
          if (this.botChatContribution !== sharedContribution) return;
          binding.update({
            events: next ? "listening" : reason ? "degraded" : "connecting",
            eventError: reason ?? null,
          });
        },
      };
      if (session.scopes.includes("user:read:chat")) {
        this.botChatContribution = sharedContribution;
        binding.update({ events: "connecting", eventError: null });
        if (this.botChatControl)
          void this.botChatControl.set(sharedContribution).catch(() => {});
      } else
        binding.update({
          events: "degraded",
          eventError:
            "Reconnect the bot account with user:read:chat permission.",
        });
      const whisperCurrent = () =>
        current() &&
        ["user:read:whispers", "user:manage:whispers"].some((scope) =>
          binding.session()?.scopes.includes(scope),
        );
      let whisperCleanup = session;
      sharedWhisper = {
        isCurrent: whisperCurrent,
        scopes: () => binding.session()?.scopes ?? [],
        create: (sessionId) => {
          if (!whisperCurrent())
            return Promise.reject(Error("Bot Whisper binding was superseded."));
          whisperCleanup = binding.session()!;
          return requestSubscription(whisperCleanup, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: "user.whisper.message",
              version: "1",
              condition: { user_id: session.accountId },
              transport: { method: "websocket", session_id: sessionId },
            }),
          });
        },
        remove: async (id) =>
          (await requestSubscription(whisperCleanup, { method: "DELETE" }, id))
            .status,
        readiness: (next, reason) => {
          if (next && !whisperCurrent()) return;
          if (this.botWhisperContribution === sharedWhisper)
            binding.update({
              whisperEvents: {
                status: next
                  ? "listening"
                  : reason
                    ? "unavailable"
                    : "connecting",
                error: reason ?? null,
              },
            });
        },
      };
      if (whisperCurrent()) {
        this.botWhisperContribution = sharedWhisper;
        binding.update({
          whisperEvents: { status: "connecting", error: null },
        });
        if (this.botWhisperControl)
          void this.botWhisperControl.set(sharedWhisper).catch(() => {});
      } else
        binding.update({
          whisperEvents: {
            status: "unavailable",
            error:
              "Reconnect the bot account with user:read:whispers or user:manage:whispers permission.",
          },
        });
      return;
    }
    const check = () => {
      if (!current()) throw Error("Bot chat binding was superseded.");
    };
    const hooks: EventHooks = {
      ...(binding.eventDemand
        ? {
            demand: {
              current: () =>
                twitchDemand(binding.eventDemand!, session.accountId),
              subscribe: binding.eventDemand.subscribe,
            },
          }
        : {}),
      chatBinding: {
        broadcasterId: binding.broadcaster.accountId,
        readinessOnly: true,
      },
      session: async (force) => {
        check();
        const fresh = await abortable(signal, () => binding.refresh(force));
        check();
        return fresh;
      },
      request: (url, init = {}, response) =>
        binding.request(url, init, signal, {
          dispatch: () => {
            check();
            if (init.method === "POST" && typeof init.body === "string") {
              const type = JSON.parse(init.body).type;
              const scopes = binding.session()?.scopes ?? [];
              if (
                (type === "channel.chat.message" &&
                  !scopes.includes("user:read:chat")) ||
                (type === "user.whisper.message" &&
                  !["user:read:whispers", "user:manage:whispers"].some(
                    (scope) => scopes.includes(scope),
                  ))
              )
                throw new ProviderError(403, "missingScope");
            }
          },
          response: (status) => response?.(status),
        }),
      whisperScopes: () => (current() ? (binding.session()?.scopes ?? []) : []),
      operational: (observation) => binding.operational(observation, signal),
      whisperReady: (next, reason) => {
        if (current())
          binding.update({
            whisperEvents: {
              status: next
                ? "listening"
                : reason
                  ? "unavailable"
                  : "connecting",
              error: reason ?? null,
            },
          });
      },
      ingest: async () => {
        throw Error("Bot readiness does not admit chat messages.");
      },
      video: async () => {},
      connection: (event) => {
        if (!current()) return;
        if (
          event === "stream3.twitch.chat.connected" &&
          binding.session()?.scopes.includes("user:read:chat")
        )
          transition(true);
        if (event === "stream3.twitch.chat.disconnected") transition(false);
      },
      health: (events, error) => {
        if (!current()) return;
        const chat = binding.session()?.scopes.includes("user:read:chat");
        binding.update({
          events: chat ? (ready ? "listening" : events) : "degraded",
          eventError: chat
            ? ready
              ? null
              : (error ?? null)
            : "Reconnect the bot account with user:read:chat permission.",
        });
      },
    };
    binding.update({
      whisperEvents: ["user:read:whispers", "user:manage:whispers"].some(
        (scope) => session.scopes.includes(scope),
      )
        ? { status: "connecting", error: null }
        : {
            status: "unavailable",
            error: "Reconnect the bot account with Whisper receive permission.",
          },
    });
    const task = Promise.resolve()
      .then(() => binding.events(hooks, signal))
      .catch(() => {
        if (current())
          binding.update({
            events: "degraded",
            eventError:
              "Bot chat connection stopped. Reconnect the bot account.",
          });
      })
      .finally(stop);
    this.worker = { controller, task, stop };
  }
}
