import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  AutomationInputSchema,
  kickChatMessageEvent,
  type AutomationInput,
  type ChatPlatform,
  type PlatformEvent,
} from "@stream3/contracts";
import {
  authenticatedChatTime,
  authenticatedKickChatUser,
  type ChatAuthority,
} from "@stream3/live/chat/authority";
import { richChatEventTypes, type ChatFeed } from "@stream3/live/chat/service";
import type { AccountEventAuthority } from "@stream3/live/accounts/event-authority";
import type { Accounts } from "@stream3/live/accounts/service";
import { chatInput } from "@stream3/live/automation/input";
import {
  type ActivityJournal,
  twitchChatMessageInputId,
  kickChatMessageInputId,
  AutomationInputAdmissionError,
} from "@stream3/live/activity-journal";
import type { Metrics } from "@stream3/live/metrics/service";
import { projectKickChatMessage } from "@stream3/providers/kick-chat-message-events";
import { projectTwitchChatMessage } from "@stream3/providers/twitch-chat-message-events";
import {
  selectYoutubeChatMessage,
  youtubeCommandFields,
  projectYoutubeChatMessageFields,
  isYoutubeChatMessageType,
  YoutubeChatMessagePayloadError,
} from "@stream3/providers/youtube-chat-message-events";
import { projectYoutubeObservedUser } from "@stream3/providers/youtube-presence";
import { youtubeIntakeError, youtubeTarget } from "./youtube-intake.ts";

type ChatDelivery = Extract<AccountEventAuthority, { kind: "chat" }>;
export type ChatIntakeOptions = {
  chat: Pick<ChatFeed, "ingest" | "assets" | "prepareCommand" | "stageMessage">;
  maintenance: () => boolean;
  accountId: (provider: ChatPlatform) => string | undefined;
  kickChatInternal: Accounts["kickChatInternal"];
};

export function chatIntake({
  chat,
  maintenance,
  accountId,
  kickChatInternal,
  events,
  metrics,
}: ChatIntakeOptions & {
  events: Pick<
    ActivityJournal,
    | "acceptAuthenticatedChat"
    | "acceptAuthenticatedKickChat"
    | "acceptAuthenticatedTwitchChat"
    | "acceptUniqueInputs"
  >;
  metrics: Pick<typeof Metrics.Service, "event" | "guardedEvent">;
}) {
  // Hold the authenticated message for exactly one admission, including failure and interruption.
  const stageMessage = (...args: Parameters<ChatFeed["stageMessage"]>) =>
    Effect.acquireRelease(
      Effect.sync(() => chat.stageMessage(...args)),
      (staged) => Effect.sync(() => staged?.[Symbol.dispose]()),
    );
  const youtubeMessage = Effect.fnUntraced(function* (
    event: PlatformEvent,
    authority: ChatAuthority,
    context: NonNullable<ChatDelivery["youtube"]>,
  ) {
    const captured = structuredClone(event);
    const current = () =>
      !maintenance() && authority.isCurrent() && context.isCurrent();
    const historyCurrent = () => current() && context.isHistoryCurrent();
    const bound = {
      ...authority,
      broadcastId: context.videoId,
      isCurrent: current,
    };
    function commandFor(
      prepared: NonNullable<ReturnType<typeof chat.prepareCommand>>,
    ) {
      const command = chatInput(prepared, bound.accountId, (path) =>
        chat.assets.source(path),
      );
      if (!command) return;
      return {
        ...command,
        fields: {
          ...command.fields,
          ...youtubeCommandFields(
            context.videoId,
            prepared.authorId,
            captured.payload,
          ),
        },
      };
    }
    const legacy = Effect.fnUntraced(function* (
      prepared: ReturnType<typeof chat.prepareCommand>,
    ) {
      yield* stageMessage(captured, prepared, bound);
      const command = prepared?.authorId ? commandFor(prepared) : undefined;
      if (command && prepared)
        yield* events.acceptAuthenticatedChat(
          command,
          authenticatedChatTime(captured, prepared, bound),
          bound,
        );
      if (context.display !== false && current() && prepared)
        chat.ingest(captured, prepared);
      return true;
    });
    const eligible = (since: number | undefined) =>
      since !== undefined &&
      captured.observedAt >= Math.max(context.workerStartedAt, since);
    const messageEligible = eligible(context.sourceStartedAt);
    const historyEligible = eligible(context.historyStartedAt);
    // Each consumer captures its activation; an old origin cannot acquire a newly enabled route.
    if (!messageEligible && !historyEligible)
      return yield* legacy(chat.prepareCommand(captured));
    const rawContext = {
      accountId: bound.accountId,
      liveChatId: bound.channelId,
      broadcastId: context.videoId,
    };
    let payload;
    try {
      payload = selectYoutubeChatMessage(captured.payload, rawContext);
      if (
        payload.id !== captured.id ||
        Date.parse(payload.snippet.publishedAt) !== captured.observedAt
      )
        throw Error();
    } catch (error) {
      // Removing the consumer releases an unaccepted unsupported source without blocking ordinary chat.
      if (
        (!messageEligible || !context.isSourceCurrent()) &&
        (!historyEligible || !context.isHistoryCurrent()) &&
        current()
      )
        return yield* legacy(chat.prepareCommand(captured));
      return yield* Effect.fail(
        new AutomationInputAdmissionError(
          error instanceof YoutubeChatMessagePayloadError &&
            error.reason === "overflow"
            ? "capacity"
            : "invalid",
          error instanceof YoutubeChatMessagePayloadError
            ? error.message
            : "YouTube raw message identity or original timestamp changed.",
        ),
      );
    }
    const selected = { ...captured, payload };
    const user = projectYoutubeObservedUser(payload);
    const prepared = chat.prepareCommand(selected);
    yield* stageMessage(selected, prepared, bound);
    const useMessage = messageEligible && context.isSourceCurrent();
    const observeHistory =
      historyEligible && context.isHistoryCurrent() && user !== undefined;
    let command: AutomationInput | undefined;
    if (prepared && user !== undefined && prepared.authorId === user.id) {
      try {
        authenticatedChatTime(selected, prepared, bound);
        command = commandFor(prepared);
      } catch {
        // An unavailable command projection cannot suppress validated raw facts.
      }
    }
    let projection;
    if (useMessage) {
      try {
        projection = {
          payload,
          fields: projectYoutubeChatMessageFields(payload, rawContext),
        };
      } catch (error) {
        // A history-only origin may already be accepted even when Message fields cannot fit.
        const reconciled = yield* metrics
          .guardedEvent(selected, {
            accountId: bound.accountId,
            target: youtubeTarget(context),
            isCurrent: () =>
              current() &&
              (context.isSourceCurrent() ||
                (historyEligible && context.isHistoryCurrent())),
            reconcileOnly: true,
            kind: "youtubeChatMessage",
            data: {
              mode: "history",
              context: rawContext,
              payload,
              chat: {
                messageId: captured.id,
                userId: user?.id,
                observedAt: captured.observedAt,
                authority: bound,
                command,
              },
            },
          })
          .pipe(Effect.mapError(youtubeIntakeError));
        if (reconciled) {
          if (context.display !== false && current() && prepared)
            chat.ingest(selected, prepared);
          return true;
        }
        // Requested source failures hold the atomic origin; disabling Message permits a history-only retry.
        return yield* Effect.fail(
          new AutomationInputAdmissionError(
            error instanceof YoutubeChatMessagePayloadError &&
              error.reason === "overflow"
              ? "capacity"
              : "invalid",
            error instanceof Error
              ? error.message
              : "YouTube Message fields are invalid.",
          ),
        );
      }
    }
    const reconcileOnly = !useMessage && !observeHistory;
    const rawCurrent = () =>
      current() &&
      !reconcileOnly &&
      (!useMessage || context.isSourceCurrent()) &&
      (!observeHistory || context.isHistoryCurrent());
    const chatStage = {
      messageId: captured.id,
      userId: user?.id,
      observedAt: captured.observedAt,
      authority: { ...bound, isCurrent: rawCurrent },
      command,
      ...(observeHistory && user
        ? { history: { user, isCurrent: historyCurrent } }
        : {}),
    };
    const accepted = yield* metrics
      .guardedEvent(selected, {
        kind: "youtubeChatMessage",
        data: projection
          ? { projection, chat: chatStage }
          : {
              mode: "history",
              context: rawContext,
              payload,
              chat: chatStage,
            },
        accountId: bound.accountId,
        target: youtubeTarget(context),
        isCurrent: rawCurrent,
        reconcileOnly,
      })
      .pipe(Effect.mapError(youtubeIntakeError));
    if (!accepted && reconcileOnly) {
      if (!current())
        return yield* Effect.fail(
          new AutomationInputAdmissionError(
            "superseded",
            "YouTube chat worker changed before raw source admission.",
          ),
        );
      return yield* legacy(prepared);
    }
    if (accepted && context.display !== false && current() && prepared)
      chat.ingest(selected, prepared);
    return accepted;
  });
  return Effect.fnUntraced(function* (
    event: PlatformEvent,
    authority?: ChatDelivery,
  ) {
    if (
      authority?.youtube &&
      authority.authority.provider === "youtube" &&
      event.sourceId === "youtube" &&
      isYoutubeChatMessageType(event.type)
    )
      return yield* youtubeMessage(
        event,
        authority.authority,
        authority.youtube,
      );
    // Metadata lookups and journal writes can outlive the process accepting work.
    const binding = authority?.authority;
    const chatAuthority = binding && {
      ...binding,
      isCurrent: () => !maintenance() && binding.isCurrent(),
    };
    const prepared = chat.prepareCommand(event);
    yield* stageMessage(event, prepared, chatAuthority);
    const command =
      prepared &&
      chatInput(
        prepared,
        chatAuthority?.accountId ?? accountId(prepared.platform),
        (path) => chat.assets.source(path),
      );
    let sourceAdmitted = false;
    if (
      authority?.twitch &&
      chatAuthority?.provider === "twitch" &&
      event.type === "channel.chat.message"
    ) {
      let sourceInputs;
      try {
        const projected = projectTwitchChatMessage(
          event.payload,
          chatAuthority.accountId,
          event.observedAt,
          authority.twitch.profile,
          typeof event.payload === "object" && event.payload !== null
            ? Reflect.get(event.payload, "chatAssets")
            : undefined,
        );
        if (projected.channelId !== chatAuthority.channelId)
          throw Error("Chat channel mismatch.");
        const id = `twitch:${projected.channelId}:${projected.originFields.message_id}`;
        const origin = Schema.decodeUnknownSync(AutomationInputSchema)({
          id,
          type: "chat",
          source: "twitch",
          event: "twitch-chat-origin",
          userId: projected.userId,
          fields: projected.originFields,
        });
        const source = Schema.decodeUnknownSync(AutomationInputSchema)({
          id: twitchChatMessageInputId(
            id,
            chatAuthority.accountId,
            chatAuthority.channelId,
          ),
          type: "event",
          source: "twitch",
          event: "stream3.twitch.chat.message",
          userId: projected.userId,
          fields: projected.fields,
        });
        sourceInputs = {
          origin,
          source,
          pyramid: authority.twitch.pyramid
            ? {
                row: authority.twitch.pyramid.resolve(projected.originFields),
                incarnation: authority.twitch.pyramid.incarnation,
                settingsRevision: authority.twitch.pyramid.settingsRevision,
                isCurrent: authority.twitch.pyramid.isCurrent,
                profile: authority.twitch.profile,
              }
            : undefined,
        };
      } catch {
        authority.twitch.report(
          "Twitch chat source metadata was not admitted: invalid or over its complete-list/field bounds. Commands and public chat continue. This clears after a valid source observation.",
        );
      }
      if (sourceInputs) {
        yield* events.acceptAuthenticatedTwitchChat(
          sourceInputs.origin,
          command,
          sourceInputs.source,
          event.observedAt,
          chatAuthority,
          sourceInputs.pyramid,
          authority.twitch.capture,
          authority.twitch.context,
        );
        authority.twitch.report(null);
        sourceAdmitted = true;
      }
    }
    if (
      chatAuthority?.provider === "kick" &&
      event.type === "chat.message.sent" &&
      prepared
    ) {
      let observation, origin, source;
      try {
        observation = authenticatedKickChatUser(event, prepared, chatAuthority);
        const projected = projectKickChatMessage(
          event.payload,
          observation.observedAt,
        );
        if (
          projected.accountId !== chatAuthority.accountId ||
          projected.userId !== observation.user.id
        )
          throw new Error(
            "Kick source identity differs from authenticated chat.",
          );
        origin = Schema.decodeUnknownSync(AutomationInputSchema)({
          id: prepared.id,
          type: "chat",
          source: "kick",
          event: "kick-chat-origin",
          userId: observation.user.id,
          fields: {
            ...projected.originFields,
            message: prepared.fragments
              .map((fragment) => fragment.text)
              .join(""),
          },
        });
        source = Schema.decodeUnknownSync(AutomationInputSchema)({
          id: kickChatMessageInputId(origin.id, chatAuthority.accountId),
          type: "event",
          source: "kick",
          event: kickChatMessageEvent,
          userId: observation.user.id,
          fields: projected.fields,
        });
      } catch {
        return yield* Effect.fail(
          new AutomationInputAdmissionError(
            "invalid",
            "Kick chat requires exact supported public identity, timestamp and complete source metadata.",
          ),
        );
      }
      yield* events.acceptAuthenticatedKickChat(
        origin,
        observation.user,
        command,
        observation.observedAt,
        chatAuthority,
        source,
        kickChatInternal({
          messageId: origin.fields.message_id as string,
          accountId: chatAuthority.accountId,
          senderId: observation.user.id,
          text: origin.fields.raw_message as string,
        }),
      );
      sourceAdmitted = true;
    }
    if (!sourceAdmitted && command && prepared)
      yield* chatAuthority
        ? events.acceptAuthenticatedChat(
            command,
            authenticatedChatTime(event, prepared, chatAuthority),
            chatAuthority,
          )
        : events.acceptUniqueInputs([command], prepared.timestamp);
    if (chatAuthority && !chatAuthority.isCurrent()) return;
    if (chat.ingest(event, prepared) && !richChatEventTypes.has(event.type))
      return { duplicate: false };
    return yield* metrics.event(event);
  }, Effect.scoped);
}
