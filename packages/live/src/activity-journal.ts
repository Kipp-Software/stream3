import { joystickProjection } from "./integrations/joystick-events.ts";
import {
  readKickUserContext,
  withKickUserContext,
} from "./kick-user-context.ts";
import { recordAudienceChat } from "./audience.ts";
import { externalChatHistory } from "./chat/external.ts";
import { makeKickUsers } from "./kick-users.ts";
import { ObservedUserHistoryCapacityError } from "./observed-users.ts";
import { makeYoutubeUsers } from "./youtube-users.ts";
import {
  makeTwitchUsers,
  readTwitchActivityHistory,
  type TwitchUserHooks,
} from "./twitch-users.ts";
import {
  readUserGroupNames,
  UserGroupMembershipOverflowError,
} from "./user-groups.ts";
import type { TwitchChattersSnapshot } from "@stream3/providers/twitch-chatters";
import type {
  KickKnownUser,
  KickRandomUsersOperation,
  KickKnownUsersForget,
  TwitchKnownUser,
  TwitchKnownUsersForget,
  YoutubeKnownUser,
  YoutubeKnownUsersForget,
  TwitchUserSelectionOperation,
  FirstWordsForget,
  FirstWordsRule,
  FirstWordsStatus,
  FirstWordsIdentity,
  FirstWordsResetPlan,
  SourceConfig,
  Activity,
  Overlay,
  AutomationInput,
  AutomationRuntimeFields,
  TwitchIrcMetadataCapture,
  TwitchChatMessageOriginFields,
  TwitchChatSettingsSnapshot,
  TwitchPyramidConfigure,
  TwitchChatContextFacts,
} from "@stream3/contracts";
import { validateKickChatMessageSource } from "@stream3/providers/kick-chat-message-events";
import {
  validateTwitchChatMessageSource,
  projectTwitchObservedChatUser,
} from "@stream3/providers/twitch-chat-message-events";
import { observeTwitchGiftBatch } from "./twitch-gift-batches.ts";
import { TwitchPyramidAdmissionError } from "./twitch-pyramid-error.ts";
import {
  readTwitchPyramid,
  configureTwitchPyramid,
  observeTwitchPyramid,
  type TwitchPyramidObservation,
} from "./twitch-pyramids.ts";
export type { TwitchPyramidObservation } from "./twitch-pyramids.ts";
import {
  compareTwitchChatSettings,
  projectTwitchChatSettings,
} from "@stream3/providers/twitch-chat-mode-events";
import { firstWords } from "./automation/first-words.ts";
import type { ObsConditionTransition } from "./obs/controller.ts";
import type { ChatAuthority } from "./chat/authority.ts";
import {
  chatAdmission,
  type ChatAdmission,
} from "./automation/chat-admission.ts";
import { createHash } from "node:crypto";
import * as Schema from "effect/Schema";
import {
  AutomationInputSchema,
  AutomationRuntimeFieldsSchema,
  isAutomationValue,
  YoutubeModerationIdentitySchema,
  YoutubeKnownUserSchema,
  kickChatMessageEvent,
  KickChatMessageFieldsSchema,
  TwitchChatSettingsSnapshotSchema,
  isTwitchNotificationEvent,
  TwitchBotWhisperFieldsSchema,
  TwitchWhisperCapturedFieldsSchema,
  twitchWhisperSelectedFields,
  twitchBotWhisperEvent,
  twitchChatMessageEvent,
  TwitchChatMessageOriginFieldsSchema,
  TwitchChatMessageFieldsSchema,
  TwitchChatContextFactsSchema,
  twitchActivityHistoryFields,
  withTwitchUserGroupFields,
  withTwitchUserActivityFields,
  twitchIrcMetadataTarget,
  twitchIrcMetadataFields,
  isSelectedIrcMetadataEvent,
} from "@stream3/contracts";
import * as Effect from "effect/Effect";
import { automationBroadcast, automationValues } from "./automation/schema.ts";
import { like, and, desc, eq, lt, notInArray, or, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  activities,
  automationInputReceipts,
  metricReceipts,
  youtubeChatMessageReceiptPrefix,
  twitchChatSettingsState,
} from "./event-schema.ts";
import { ActivityHandlers } from "./event-resources.ts";
import { readAutomationCatalog } from "./automation/catalog-reader.ts";
import {
  DatabaseConnection,
  commitTopic,
  projectionWriter,
  type ProjectionDraft,
  workflow,
  type WorkflowError,
} from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";

export type YoutubeChatStage = {
  readonly messageId: string;
  readonly userId?: string;
  readonly observedAt: number;
  readonly authority: ChatAuthority;
  readonly command?: AutomationInput;
  readonly reconcileOnly?: true;
  readonly history?: {
    readonly user: YoutubeKnownUser;
    readonly isCurrent: () => boolean;
  };
};
export type YoutubeChatStageResult =
  | { readonly status: "command-duplicate" }
  | { readonly status: "unaccepted" }
  | {
      readonly status: "staged";
      readonly intents: number;
      readonly commandExpired?: true;
    };
export type ActivityBatch = {
  readonly project: ProjectionDraft["project"];
  readonly publications: readonly Overlay[];
  /** Join the caller's existing SQL transaction; its raw receipt owns all new delivery proof. */
  stageChat: (
    input: YoutubeChatStage,
  ) => Effect.Effect<YoutubeChatStageResult, WorkflowError>;
  append: (event: Activity) => Effect.Effect<void>;
  configureChatSource: (
    id: string,
    source: SourceConfig | undefined,
    reset: boolean,
  ) => Effect.Effect<void>;
  appendMessage: (message: Activity) => Effect.Effect<void>;
  /** Stage inside this transaction. Automation owns notifications for pending intents. */
  stageInputs: (
    inputs: readonly AutomationInput[],
  ) => ReturnType<ActivityHandlers["Service"]["stageInputs"]>;
};
export class AutomationInputAdmissionError extends RequestError {
  constructor(
    readonly reason:
      | "invalid"
      | "expired"
      | "identity-conflict"
      | "superseded"
      | "capacity",
    message: string,
  ) {
    super(
      message,
      reason === "expired"
        ? 410
        : reason === "identity-conflict" || reason === "capacity"
          ? 409
          : 422,
    );
  }
}
export const automationInputMaxAge = 30 * 86400000;
export const automationChatMaxAge = 60000;
export const automationReceiptLimit = 100000;

export const chatReceiptSource = ({
  provider,
  accountId,
}: Pick<ChatAuthority, "provider" | "accountId">) =>
  JSON.stringify(["chat", provider, accountId]);

const retainedReceipts = (
  db: EffectSQLiteNodeDatabase,
  kind: "chat" | "durable",
) =>
  db
    .get<{ n: number }>(
      sql`select n from automation_input_totals where kind=${kind}`,
    )
    .pipe(Effect.map((row) => row?.n ?? 0));

export type AutomationAdmissionFence = {
  deadline?: number;
  expectedCatalogRevision?: number;
  isCurrent: () => boolean;
};
function validateDeadline(observedAt: number, deadline?: number) {
  if (
    deadline !== undefined &&
    (!Number.isSafeInteger(deadline) || deadline < observedAt)
  )
    throw new AutomationInputAdmissionError(
      "invalid",
      "Invalid automation input admission deadline",
    );
}
export function twitchBotWhisperInputId(
  originId: string,
  streamerId: string,
  recipientId: string,
) {
  return createHash("sha256")
    .update(JSON.stringify([originId, "bot", streamerId, recipientId]))
    .digest("hex");
}
export function twitchChatMessageInputId(
  originId: string,
  accountId: string,
  channelId: string,
) {
  return createHash("sha256")
    .update(
      JSON.stringify([originId, "twitch-chat-source", accountId, channelId]),
    )
    .digest("hex");
}
export function kickChatMessageInputId(originId: string, accountId: string) {
  return createHash("sha256")
    .update(JSON.stringify([originId, "kick-chat-source", accountId]))
    .digest("hex");
}
const whisperOriginFields = Schema.Struct(twitchWhisperSelectedFields);
function validWhisperOrigin(input: AutomationInput) {
  return (
    input.type === "event" &&
    input.source === "twitch" &&
    input.event === "user.whisper.message" &&
    input.valueTriggerChain === undefined &&
    input.alertProjection === undefined &&
    Schema.is(whisperOriginFields)(input.fields) &&
    input.userId === input.fields.from_user_id &&
    input.fields.account_id === input.fields.to_user_id &&
    input.fields.broadcaster_user_id === input.fields.to_user_id &&
    input.fields.userId === input.fields.from_user_id &&
    input.fields.userName === input.fields.from_user_login &&
    input.fields.user === input.fields.from_user_name &&
    Object.keys(input.fields).every((key) =>
      Object.hasOwn(twitchWhisperSelectedFields, key),
    )
  );
}
function validateWhisperRoutes(
  base: AutomationInput,
  routes: readonly AutomationInput[],
) {
  const events = new Set<string>();
  const recipientId = base.fields.to_user_id;
  if (typeof recipientId !== "string")
    throw new AutomationInputAdmissionError(
      "invalid",
      "Invalid Whisper recipient.",
    );
  if (routes.length < 1 || routes.length > 2)
    throw new AutomationInputAdmissionError(
      "invalid",
      "Invalid Whisper route count.",
    );
  for (const route of routes) {
    const ordinary = route.event === "user.whisper.message";
    if (
      !Schema.is(AutomationInputSchema)(route) ||
      route.type !== "event" ||
      route.source !== "twitch" ||
      (!ordinary && route.event !== twitchBotWhisperEvent) ||
      events.has(route.event) ||
      route.userId !== base.userId ||
      route.fields.userLastActive !== undefined ||
      route.fields.userPreviousActive !== undefined ||
      route.fields.activity_history_status === "available" ||
      !Schema.is(
        ordinary
          ? TwitchWhisperCapturedFieldsSchema
          : TwitchBotWhisperFieldsSchema,
      )(route.fields) ||
      route.id !==
        (ordinary
          ? base.id
          : twitchBotWhisperInputId(
              base.id,
              String(route.fields.account_id),
              recipientId,
            )) ||
      Object.entries(base.fields).some(
        ([key, value]) =>
          key !== "account_id" &&
          key !== "broadcaster_user_id" &&
          route.fields[key] !== value,
      ) ||
      route.valueTriggerChain !== undefined ||
      route.alertProjection !== undefined
    )
      throw new AutomationInputAdmissionError(
        "invalid",
        "Invalid captured Whisper route.",
      );
    events.add(route.event);
  }
}
function inputFingerprint(
  input: AutomationInput,
  observedAt: number,
  deadline?: number,
) {
  // The raw YouTube route adds worker and profile context after identifying
  // the chat command. The context-free route sees the same provider message.
  // Keep its account, author, channel, timestamp and command payload identical.
  const fields = Object.entries(input.fields);
  const identity =
    input.type === "chat" && input.source === "youtube"
      ? fields.filter(
          ([key]) =>
            key !== "youtubeBroadcastId" && key !== "author_profile_image_url",
        )
      : fields;
  return createHash("sha256")
    .update(
      JSON.stringify({
        // A JoystickTV replay gets a new arrival time, including after reconnect.
        // The channel and provider event ID identify the receipt. Keep its
        // original timestamp in the fingerprint and local time for retention.
        observedAt:
          input.source === "joysticktv" &&
          input.type === "event" &&
          typeof input.fields.occurred_at === "string"
            ? input.fields.occurred_at
            : observedAt,
        ...(deadline === undefined ? {} : { deadline }),
        id: input.id,
        type: input.type,
        source: input.source,
        event: input.event,
        userId: input.userId,
        valueTriggerChain: input.valueTriggerChain,
        alertProjection: input.alertProjection,
        fields: Object.fromEntries(
          identity.sort(([a], [b]) => a.localeCompare(b)),
        ),
      }),
    )
    .digest("hex");
}
/** Activity, chat and metrics publish under the same writer permit. */
export const makeActivityJournal = Effect.fn(function* (
  readPublications: () => Effect.Effect<readonly Overlay[], unknown>,
  conditionFields: (
    transition?: ObsConditionTransition,
  ) => AutomationRuntimeFields = () => ({
    "obs.connected": false,
  }),
  readLive: () => boolean | undefined = () => false,
  readSessionId: () => string | null | undefined = () => undefined,
) {
  const orm = yield* DatabaseConnection;
  const handlers = yield* ActivityHandlers;
  const read = orm
    .select({ json: activities.json })
    .from(activities)
    .orderBy(desc(sql`rowid`))
    .limit(1000)
    .pipe(Effect.map((rows) => rows.map((row) => row.json)));
  let recent: readonly Activity[] = yield* read;
  const externalChat = yield* externalChatHistory(orm);
  const writer = projectionWriter(orm, "Live activity journal");
  const activityChanges = commitTopic<void>("Live activity");
  let broadcastId = (yield* orm.select().from(automationBroadcast).get())?.id;
  const observeBroadcast = (commit: typeof writer.transaction) =>
    Effect.gen(function* () {
      const observed = readSessionId();
      if (observed === undefined) return;
      const next = observed ?? undefined;
      if (next === broadcastId) return;
      yield* commit(({ project }) =>
        Effect.gen(function* () {
          yield* orm.delete(automationBroadcast);
          yield* orm
            .delete(automationValues)
            .where(like(automationValues.scope, "broadcast:%"));
          if (next)
            yield* orm
              .insert(automationBroadcast)
              .values({ slot: 1, id: next });
          yield* project(() => {
            broadcastId = next;
          });
        }),
      );
    });
  const currentBroadcast = () =>
    readSessionId() === broadcastId ? broadcastId : undefined;
  const chat = chatAdmission(readLive, currentBroadcast);
  let historyLifecycle:
    | { state: "open" }
    | { state: "running"; runId: string }
    | { state: "sealed"; runId: string; committed: boolean } = {
    state: "open",
  };
  const assertHistoryOpen = () => {
    if (historyLifecycle.state === "sealed")
      throw new RequestError(
        "First Words intake has stopped; restart Live before changing history",
        503,
      );
  };
  // Rotating the observed broadcast is independent of whether the incoming
  // batch is accepted. Commit it before preparing that batch's chat state.
  const withObservedBroadcast = <A, E, R>(
    change: (draft: ProjectionDraft) => Effect.Effect<A, E, R>,
  ) =>
    workflow(
      writer.exclusive((commit) =>
        observeBroadcast(commit).pipe(Effect.andThen(commit(change))),
      ),
    );

  const lazyChatTransaction = <A, E, R>(
    change: (state: () => ChatAdmission) => Effect.Effect<A, E, R>,
  ) =>
    withObservedBroadcast(({ project }) =>
      Effect.gen(function* () {
        let pending: ReturnType<typeof chat.prepare> | undefined;
        yield* project(() => pending?.commit());
        return yield* change(() => {
          assertHistoryOpen();
          return (pending ??= chat.prepare()).state;
        });
      }),
    );
  const chatTransaction = <A, E, R>(
    change: (state: ChatAdmission) => Effect.Effect<A, E, R>,
  ) => lazyChatTransaction((state) => change(state()));

  const transaction = <A, E, R>(
    change: (batch: ActivityBatch) => Effect.Effect<A, E, R>,
    validateCommit?: () => void,
  ) =>
    withObservedBroadcast(({ check: checkDraft, project }) =>
      Effect.gen(function* () {
        const added: Activity[] = [];
        const external = externalChat.prepare(recent);

        let pendingChat: ReturnType<typeof chat.prepare> | undefined;
        const chatAuthorities: ChatAuthority[] = [];
        const historyAuthorities: (() => boolean)[] = [];
        const finalize = () => {
          if (
            chatAuthorities.some((authority) => !authority.isCurrent()) ||
            historyAuthorities.some((current) => !current())
          )
            throw new AutomationInputAdmissionError(
              "superseded",
              "Authenticated YouTube chat binding changed before admission committed",
            );
          validateCommit?.();
        };
        const ids = new Set(recent.map((event) => event.id));
        const publications = yield* readPublications();
        const result = yield* change({
          project,
          publications,
          stageChat(request) {
            const authority = { ...request.authority };
            const historyCurrent = request.history?.isCurrent;
            const captured = structuredClone({
              messageId: request.messageId,
              userId: request.userId,
              observedAt: request.observedAt,
              command: request.command,
              reconcileOnly: request.reconcileOnly,
              historyUser: request.history?.user,
            });
            return workflow(
              Effect.gen(function* () {
                yield* checkDraft;
                const id = `youtube:${authority.channelId}:${captured.messageId}`;
                const validRoute = (route: AutomationInput | undefined) =>
                  route === undefined ||
                  (captured.userId !== undefined &&
                    Schema.is(AutomationInputSchema)(route) &&
                    route.type === "chat" &&
                    route.source === "youtube" &&
                    route.event === "command" &&
                    route.id === id &&
                    route.userId === captured.userId &&
                    route.fields.channel_id === authority.channelId &&
                    route.fields.message_id === captured.messageId &&
                    (route.fields.userId === undefined ||
                      route.fields.userId === captured.userId) &&
                    route.alertProjection === undefined &&
                    route.valueTriggerChain === undefined);
                if (
                  authority.provider !== "youtube" ||
                  !Schema.is(YoutubeModerationIdentitySchema)(
                    authority.accountId,
                  ) ||
                  !Schema.is(YoutubeModerationIdentitySchema)(
                    authority.channelId,
                  ) ||
                  !Schema.is(YoutubeModerationIdentitySchema)(
                    captured.messageId,
                  ) ||
                  (captured.userId !== undefined &&
                    !Schema.is(YoutubeModerationIdentitySchema)(
                      captured.userId,
                    )) ||
                  !Number.isSafeInteger(captured.observedAt) ||
                  captured.observedAt < 0 ||
                  (captured.historyUser !== undefined &&
                    (!Schema.is(YoutubeKnownUserSchema)(captured.historyUser) ||
                      captured.historyUser.id !== captured.userId)) ||
                  !validRoute(captured.command)
                )
                  throw new AutomationInputAdmissionError(
                    "invalid",
                    "YouTube chat routes do not match the captured raw message identity.",
                  );
                const prior = yield* orm
                  .select()
                  .from(automationInputReceipts)
                  .where(
                    and(
                      eq(automationInputReceipts.id, id),
                      eq(
                        automationInputReceipts.source,
                        chatReceiptSource(authority),
                      ),
                    ),
                  );
                if (prior.length) {
                  const fingerprint =
                    captured.command &&
                    inputFingerprint(captured.command, captured.observedAt);
                  if (
                    !fingerprint ||
                    prior.some((receipt) => receipt.fingerprint !== fingerprint)
                  )
                    throw new AutomationInputAdmissionError(
                      "identity-conflict",
                      "Retained YouTube command receipt does not match the captured command.",
                    );
                  return { status: "command-duplicate" } as const;
                }
                if (captured.reconcileOnly)
                  return { status: "unaccepted" } as const;
                if (!authority.isCurrent())
                  throw new AutomationInputAdmissionError(
                    "superseded",
                    "Authenticated YouTube chat binding changed before admission",
                  );
                chatAuthorities.push(authority);
                const now = Date.now();
                if (captured.observedAt > now + 60000)
                  throw new AutomationInputAdmissionError(
                    "invalid",
                    "Invalid authenticated YouTube chat observation time",
                  );
                if (
                  captured.userId &&
                  captured.observedAt >= now - automationChatMaxAge
                ) {
                  yield* recordAudienceChat(orm, {
                    platform: "youtube",
                    accountId: authority.accountId,
                    broadcastId: authority.broadcastId,
                    userId: captured.userId,
                    observedAt: captured.observedAt,
                    isCommand:
                      typeof captured.command?.fields.message === "string" &&
                      captured.command.fields.message
                        .trimStart()
                        .startsWith("!"),
                  });
                }
                if (captured.historyUser) {
                  if (!historyCurrent?.())
                    throw new AutomationInputAdmissionError(
                      "superseded",
                      "YouTube presence history consumer changed before admission.",
                    );
                  historyAuthorities.push(historyCurrent);
                  yield* youtubeUsers
                    .observe(
                      authority.accountId,
                      captured.historyUser,
                      captured.observedAt,
                    )
                    .pipe(
                      Effect.mapError((error) =>
                        error instanceof ObservedUserHistoryCapacityError
                          ? new AutomationInputAdmissionError(
                              "capacity",
                              error.message,
                            )
                          : error,
                      ),
                    );
                }
                if (!captured.command)
                  return { status: "staged", intents: 0 } as const;
                if (captured.observedAt < now - automationChatMaxAge)
                  return {
                    status: "staged",
                    intents: 0,
                    commandExpired: true,
                  } as const;
                assertHistoryOpen();
                yield* orm
                  .delete(automationInputReceipts)
                  .where(
                    and(
                      eq(automationInputReceipts.kind, "chat"),
                      lt(
                        automationInputReceipts.received,
                        now - automationChatMaxAge,
                      ),
                    ),
                  )
                  .run();
                const receiptCount = yield* retainedReceipts(orm, "chat");
                if (receiptCount >= automationReceiptLimit)
                  throw new AutomationInputAdmissionError(
                    "capacity",
                    "Chat input receipt capacity reached; admission is paused",
                  );
                pendingChat ??= chat.prepare();
                const intents = yield* handlers.stageInputs(
                  orm,
                  [captured.command],
                  conditionFields(),
                  pendingChat.state,
                  (candidate) =>
                    history.observe(
                      "youtube",
                      authority.accountId,
                      candidate.userId!,
                      captured.observedAt,
                    ),
                  undefined,
                  authority.accountId,
                );
                yield* orm.insert(automationInputReceipts).values({
                  source: chatReceiptSource(authority),
                  id,
                  fingerprint: inputFingerprint(
                    captured.command,
                    captured.observedAt,
                  ),
                  received: Math.max(now, captured.observedAt),
                  kind: "chat",
                });

                return { status: "staged", intents } as const;
              }),
            );
          },
          stageInputs: (inputs) =>
            checkDraft.pipe(
              Effect.andThen(() =>
                handlers.stageInputs(orm, inputs, conditionFields()),
              ),
            ),
          appendMessage: (message) =>
            checkDraft.pipe(Effect.map(() => external.appendMessage(message))),
          configureChatSource: (id, source, reset) =>
            checkDraft.pipe(
              Effect.map(() => external.configureSource(id, source, reset)),
            ),
          append: (event) =>
            checkDraft.pipe(
              Effect.map(() => {
                if (ids.has(event.id)) return;
                if (added.length >= 4096)
                  throw new RequestError(
                    "Activity transaction capacity reached",
                    503,
                  );
                ids.add(event.id);
                added.push(event);
              }),
            ),
        });
        if (pendingChat) yield* project(pendingChat.commit);
        const next = added.length
          ? [...added].reverse().concat(recent).slice(0, 1000)
          : recent;
        yield* external.persist(next, project);
        if (added.length) {
          yield* handlers.stageActivity(
            orm,
            publications,
            added,
            conditionFields(),
          );
          for (const event of added)
            yield* orm
              .insert(activities)
              .values({
                id: event.id,
                created: event.createdAt,
                json: event,
              })
              .onConflictDoNothing();
          yield* orm.delete(activities).where(
            notInArray(
              activities.id,
              orm
                .select({ id: activities.id })
                .from(activities)
                .orderBy(desc(sql`rowid`))
                .limit(1000),
            ),
          );
          yield* project(() => {
            recent = next;
          });
          yield* activityChanges.publish(orm, undefined);
        }
        finalize();
        return result;
      }),
    );
  const history = firstWords(orm);
  const kickUsers = makeKickUsers(orm);
  const twitchUsers = makeTwitchUsers(orm);
  const youtubeUsers = makeYoutubeUsers(orm);
  const projectJoystick = joystickProjection(orm);
  const admitInputs = (
    inputs: readonly AutomationInput[],
    observedAt: number,
    options?: AutomationAdmissionFence,
    authority?: ChatAuthority,
    immutableOrigin?: AutomationInput,
    projection?:
      | {
          kind: "kick-chat";
          internal?: boolean;
          user: KickKnownUser;
          command?: AutomationInput;
          source?: AutomationInput;
        }
      | { kind: "kick-user"; accountId: string }
      | {
          kind: "chat-settings";
          epoch: string;
          channelId: string;
          snapshot: TwitchChatSettingsSnapshot;
        }
      | { kind: "obs"; transition: ObsConditionTransition }
      | { kind: "twitch-notification" }
      | { kind: "whisper-routes"; routes: readonly AutomationInput[] }
      | {
          kind: "twitch-chat";
          user: TwitchKnownUser;
          routes: readonly AutomationInput[];
          command?: AutomationInput;
          fields: TwitchChatMessageOriginFields;
          pyramid?: TwitchPyramidObservation;
          sourceBundles?: readonly (readonly Readonly<
            Record<string, unknown>
          >[])[];
        },
  ) =>
    lazyChatTransaction((chat) =>
      Effect.gen(function* () {
        if (
          options?.expectedCatalogRevision !== undefined &&
          (yield* readAutomationCatalog(orm)).revision !==
            options.expectedCatalogRevision
        )
          throw new RequestError("Automation deployment changed.", 409);
        if (inputs.length > 128)
          throw new RequestError(
            "Automation input batch capacity reached",
            413,
          );
        const now = Date.now();
        if (
          authority &&
          inputs.some(
            (input) =>
              input.type !== "chat" ||
              input.source !== authority.provider ||
              !input.userId ||
              input.fields.channel_id !== authority.channelId,
          )
        )
          throw new AutomationInputAdmissionError(
            "superseded",
            "Authenticated chat binding changed or does not match this message",
          );
        validateDeadline(observedAt, options?.deadline);
        if (!Number.isSafeInteger(observedAt) || observedAt > now + 60000)
          throw new AutomationInputAdmissionError(
            "invalid",
            "Invalid automation input observation time",
          );
        const maxAge = inputs.some((input) => input.type === "chat")
          ? automationChatMaxAge
          : automationInputMaxAge;
        if (observedAt < now - maxAge)
          throw new AutomationInputAdmissionError(
            "expired",
            "Automation input expired before durable admission; this connection observation was missed",
          );
        yield* orm
          .delete(automationInputReceipts)
          .where(
            or(
              and(
                eq(automationInputReceipts.kind, "chat"),
                lt(
                  automationInputReceipts.received,
                  now - automationChatMaxAge,
                ),
              ),
              and(
                eq(automationInputReceipts.kind, "durable"),
                lt(
                  automationInputReceipts.received,
                  now - automationInputMaxAge,
                ),
              ),
            ),
          );
        const totals: Partial<Record<"chat" | "durable", number>> = {};
        let accepted = 0;
        let changed = false;
        let pyramidCurrent: (() => boolean) | undefined;
        for (const input of inputs) {
          if (!Schema.is(AutomationInputSchema)(input))
            throw new AutomationInputAdmissionError(
              "invalid",
              "Invalid automation input",
            );
          const receiptSource = authority
            ? chatReceiptSource(authority)
            : input.source;
          const fingerprint = inputFingerprint(
            immutableOrigin ?? input,
            observedAt,
            options?.deadline,
          );
          // Command-only and rich chat intake are both current writers. They share
          // the account-scoped identity and may acknowledge either exact current route.
          const command =
            projection?.kind === "twitch-chat" ||
            projection?.kind === "kick-chat"
              ? projection.command
              : undefined;
          const commandFingerprint =
            command && inputFingerprint(command, observedAt, options?.deadline);
          const prior = yield* orm
            .select()
            .from(automationInputReceipts)
            .where(
              and(
                eq(automationInputReceipts.source, receiptSource),
                eq(automationInputReceipts.id, input.id),
              ),
            )
            .get();
          if (prior) {
            if (
              prior.fingerprint !== fingerprint &&
              prior.fingerprint !== commandFingerprint
            )
              throw new AutomationInputAdmissionError(
                "identity-conflict",
                "Automation input identity was reused with different fields",
              );
            continue;
          }
          if (
            input.type === "chat" &&
            input.source === "youtube" &&
            typeof input.fields.message_id === "string"
          ) {
            const raw = yield* orm
              .select({ fingerprint: metricReceipts.fingerprint })
              .from(metricReceipts)
              .where(
                and(
                  eq(metricReceipts.source, "youtube"),
                  eq(metricReceipts.id, input.fields.message_id),
                ),
              )
              .get();
            if (raw?.fingerprint?.startsWith(youtubeChatMessageReceiptPrefix))
              continue;
          }
          if (options?.deadline !== undefined && Date.now() > options.deadline)
            throw new AutomationInputAdmissionError(
              "expired",
              "Upcoming ad warning missed its admission window",
            );
          if (authority && !authority.isCurrent())
            throw new AutomationInputAdmissionError(
              "superseded",
              "Authenticated chat binding changed before admission",
            );
          if (options && !options.isCurrent())
            throw new AutomationInputAdmissionError(
              "superseded",
              options?.deadline === undefined
                ? "Automation input owner was superseded before admission"
                : "Upcoming ad observation was superseded before admission",
            );
          assertHistoryOpen();
          const kind = input.type === "chat" ? "chat" : "durable";
          if (totals[kind] === undefined)
            totals[kind] = yield* retainedReceipts(orm, kind);
          if (totals[kind]! >= automationReceiptLimit)
            throw new RequestError(
              `${kind === "chat" ? "Chat" : "Durable automation"} input receipt capacity reached; admission is paused`,
              503,
            );
          if (
            authority &&
            input.userId &&
            input.type === "chat" &&
            (authority.provider === "youtube" ||
              authority.channelId === authority.accountId)
          ) {
            const text =
              projection?.kind === "twitch-chat"
                ? projection.fields.message_text
                : ((projection?.kind === "kick-chat"
                    ? projection.command?.fields.message
                    : undefined) ??
                  input.fields.message ??
                  input.fields.content);
            yield* recordAudienceChat(orm, {
              platform: authority.provider,
              accountId: authority.accountId,
              broadcastId: authority.broadcastId,
              userId: input.userId,
              observedAt,
              isCommand:
                typeof text === "string" && text.trimStart().startsWith("!"),
            });
          }
          let stagedInputs =
            projection?.kind === "whisper-routes" ||
            projection?.kind === "twitch-chat"
              ? [...projection.routes]
              : [input];
          if (projection?.kind === "kick-chat") {
            const activity = yield* kickUsers
              .observe(authority!.accountId, projection.user, observedAt)
              .pipe(
                Effect.mapError((error) =>
                  error instanceof ObservedUserHistoryCapacityError
                    ? new AutomationInputAdmissionError(
                        "capacity",
                        error.message,
                      )
                    : error,
                ),
              );
            stagedInputs = [
              ...(projection.command ? [projection.command] : []),
              ...(projection.source ? [projection.source] : []),
            ];
            if (projection.source) {
              const context = yield* readKickUserContext(
                orm,
                authority!.accountId,
                input.userId,
                activity,
              );
              const enriched = withKickUserContext(projection.source, [
                ...context,
                ...(projection.internal
                  ? [[{ internal_status: "matched", isInternal: true }]]
                  : []),
              ]);
              stagedInputs = [
                ...(projection.command ? [projection.command] : []),
                Schema.decodeUnknownSync(AutomationInputSchema)({
                  ...enriched,
                  fields: Schema.decodeUnknownSync(KickChatMessageFieldsSchema)(
                    enriched.fields,
                  ),
                }),
              ];
            }
          }
          if (projection?.kind === "kick-user") {
            const context = yield* readKickUserContext(
              orm,
              projection.accountId,
              input.userId,
            );
            stagedInputs = stagedInputs.map((route) =>
              withKickUserContext(route, context),
            );
          }
          if (projection?.kind === "twitch-chat") {
            const activity = yield* twitchUsers
              .observe(authority!.accountId, projection.user, observedAt)
              .pipe(
                Effect.mapError((error) =>
                  error instanceof ObservedUserHistoryCapacityError
                    ? new AutomationInputAdmissionError(
                        "capacity",
                        error.message,
                      )
                    : error,
                ),
              );
            const groupNames = stagedInputs.some(
              (route) => route.event === twitchChatMessageEvent,
            )
              ? yield* readUserGroupNames(orm, "twitch", input.userId).pipe(
                  Effect.catchIf(
                    (error): error is UserGroupMembershipOverflowError =>
                      error instanceof UserGroupMembershipOverflowError,
                    () =>
                      Effect.succeed({
                        user_groups_status: "overflow" as const,
                      }),
                  ),
                )
              : undefined;
            stagedInputs = stagedInputs.map((route) => {
              if (route.event !== twitchChatMessageEvent) return route;
              const fields = Schema.decodeUnknownSync(
                TwitchChatMessageFieldsSchema,
              )({
                ...route.fields,
                ...twitchActivityHistoryFields(
                  { status: "available", ...activity },
                  "user",
                ),
              });
              const base = Schema.decodeUnknownSync(AutomationInputSchema)({
                ...route,
                fields,
              });
              const enriched = withTwitchUserGroupFields(base, groupNames);
              let selected = Schema.decodeUnknownSync(AutomationInputSchema)({
                ...enriched,
                fields: Schema.decodeUnknownSync(TwitchChatMessageFieldsSchema)(
                  enriched.fields,
                ),
              });
              for (const bundle of projection.sourceBundles ?? []) {
                for (const patch of bundle) {
                  const candidate = {
                    ...selected,
                    fields: { ...selected.fields, ...patch },
                  };
                  if (
                    Schema.is(AutomationRuntimeFieldsSchema)(
                      candidate.fields,
                    ) &&
                    isAutomationValue(candidate.fields)
                  ) {
                    selected = Schema.decodeUnknownSync(AutomationInputSchema)({
                      ...candidate,
                      fields: Schema.decodeUnknownSync(
                        TwitchChatMessageFieldsSchema,
                      )(candidate.fields),
                    });
                    break;
                  }
                }
              }
              return selected;
            });
          }
          if (projection?.kind === "whisper-routes") {
            const route = projection.routes[0]!;
            const accountId = route.fields.account_id;
            if (
              typeof accountId !== "string" ||
              projection.routes.some(
                (candidate) => candidate.fields.account_id !== accountId,
              )
            )
              throw new AutomationInputAdmissionError(
                "invalid",
                "Whisper role routes must share their captured streamer account.",
              );
            const history = yield* readTwitchActivityHistory(
              orm,
              accountId,
              input.userId,
              options?.isCurrent,
            );
            stagedInputs = projection.routes.map((candidate) =>
              withTwitchUserActivityFields(candidate, {
                status: "available",
                ...history,
              }),
            );
          }
          if (projection?.kind === "twitch-chat" && projection.pyramid) {
            const pyramid = yield* observeTwitchPyramid(
              orm,
              input,
              projection.fields,
              observedAt,
              projection.pyramid,
            );
            if (pyramid.applied) pyramidCurrent = projection.pyramid.isCurrent;
            if (pyramid.applied && pyramid.input)
              stagedInputs.push(pyramid.input);
          }
          if (projection?.kind === "twitch-notification")
            stagedInputs = [yield* observeTwitchGiftBatch(orm, input, now)];
          if (projection?.kind === "chat-settings") {
            const { channelId, epoch, snapshot } = projection;
            const previous = yield* orm
              .select()
              .from(twitchChatSettingsState)
              .where(eq(twitchChatSettingsState.id, 1))
              .get();
            const changes =
              previous?.accountId === channelId && previous.epoch === epoch
                ? compareTwitchChatSettings(
                    Schema.decodeUnknownSync(TwitchChatSettingsSnapshotSchema)(
                      previous.snapshot,
                    ),
                    snapshot,
                  )
                : [];
            stagedInputs = changes.map((change) => ({
              ...input,
              id: createHash("sha256")
                .update(JSON.stringify([input.id, change.event]))
                .digest("hex"),
              event: change.event,
              fields: { ...input.fields, ...change.fields },
            }));
            const state = { id: 1, accountId: channelId, epoch, snapshot };
            yield* orm
              .insert(twitchChatSettingsState)
              .values(state)
              .onConflictDoUpdate({
                target: twitchChatSettingsState.id,
                set: state,
              });
          }
          if (input.source === "joysticktv" && input.type === "event")
            stagedInputs = yield* projectJoystick(input, observedAt);
          accepted += yield* handlers.stageInputs(
            orm,
            authority
              ? stagedInputs.map((candidate) => {
                  if (
                    candidate.type !== "chat" ||
                    candidate.source !== authority.provider
                  )
                    return candidate;
                  const origin = {
                    accountId: authority.accountId,
                    observedAt: Math.min(now, observedAt),
                  };
                  return {
                    ...candidate,
                    ...(candidate.source === "twitch" &&
                    authority.accountId === authority.channelId
                      ? { twitchChatOrigin: origin }
                      : {}),
                  };
                })
              : stagedInputs,
            conditionFields(
              projection?.kind === "obs" ? projection.transition : undefined,
            ),
            stagedInputs.some((candidate) => candidate.type === "chat")
              ? chat()
              : undefined,
            authority
              ? (candidate) =>
                  history.observe(
                    authority.provider,
                    authority.accountId,
                    candidate.userId!,
                    observedAt,
                  )
              : undefined,
            undefined,
            authority?.accountId,
          );
          if (options?.deadline !== undefined && Date.now() > options.deadline)
            throw new AutomationInputAdmissionError(
              "expired",
              "Upcoming ad warning missed its admission window",
            );
          if (options && !options.isCurrent())
            throw new AutomationInputAdmissionError(
              "superseded",
              options?.deadline === undefined
                ? "Automation input owner was superseded before admission"
                : "Upcoming ad observation was superseded before admission",
            );
          if (
            maxAge === automationChatMaxAge &&
            observedAt < Date.now() - maxAge
          )
            throw new AutomationInputAdmissionError(
              "expired",
              "Automation input expired during admission; this observation was missed",
            );
          yield* orm.insert(automationInputReceipts).values({
            source: receiptSource,
            id: input.id,
            fingerprint,
            received: Math.max(now, observedAt),
            kind,
          });
          totals[kind] = totals[kind]! + 1;
          changed = true;
        }
        if (maxAge === automationChatMaxAge && observedAt < Date.now() - maxAge)
          throw new AutomationInputAdmissionError(
            "expired",
            "Chat input expired before admission committed; this observation was missed",
          );
        if (changed && authority && !authority.isCurrent())
          throw new AutomationInputAdmissionError(
            "superseded",
            "Authenticated chat binding changed before admission committed",
          );
        if (
          changed &&
          (immutableOrigin || projection !== undefined) &&
          options &&
          !options.isCurrent()
        )
          throw new AutomationInputAdmissionError(
            "superseded",
            "Enriched automation authority changed before commit.",
          );
        if (pyramidCurrent && !pyramidCurrent())
          throw new TwitchPyramidAdmissionError(
            "superseded",
            "Pyramid authority changed before admission committed.",
          );
        return accepted;
      }),
    );
  const acceptChatSettings = (
    id: string,
    payload: unknown,
    observedAt: number,
    authority: { accountId: string; epoch: string; isCurrent: () => boolean },
  ) =>
    workflow(
      Effect.gen(function* () {
        const { accountId, epoch, isCurrent } = authority;
        const { channelId, fields, snapshot } = yield* Effect.try({
          try: () => projectTwitchChatSettings(payload),
          catch: () =>
            new AutomationInputAdmissionError(
              "invalid",
              "Invalid Twitch chat settings payload.",
            ),
        });
        if (channelId !== accountId || !epoch || epoch.length > 100)
          throw new AutomationInputAdmissionError(
            "invalid",
            "Chat settings authority does not match the observation.",
          );
        if (!isCurrent())
          throw new AutomationInputAdmissionError(
            "superseded",
            "Chat settings authority expired.",
          );
        return yield* admitInputs(
          [
            {
              id,
              type: "event",
              source: "twitch",
              event: "channel.chat_settings.update",
              userId: "",
              fields: { ...fields, account_id: accountId },
            },
          ],
          observedAt,
          { isCurrent },
          undefined,
          undefined,
          { kind: "chat-settings", epoch, channelId, snapshot },
        );
      }),
    );
  const acceptTwitchNotification = (
    input: AutomationInput,
    observedAt: number,
    fence: AutomationAdmissionFence,
    capture?: TwitchIrcMetadataCapture,
  ) =>
    workflow(
      Effect.gen(function* () {
        const captured = structuredClone(input);
        if (
          !Schema.is(AutomationInputSchema)(captured) ||
          captured.type !== "event" ||
          captured.source !== "twitch" ||
          !isTwitchNotificationEvent(captured.event ?? "") ||
          ["irc_metadata_status", "watchStreakId", "cumulativeMonths"].some(
            (key) => key in captured.fields,
          )
        )
          throw new AutomationInputAdmissionError(
            "invalid",
            "Invalid selected Twitch notification.",
          );
        let target;
        try {
          target = twitchIrcMetadataTarget(captured.fields);
          if (
            target &&
            (captured.fields.channel_id !== target.accountId ||
              captured.event !==
                (target.kind === "watch-streak"
                  ? "channel.chat.notification.watch_streak"
                  : target.kind === "resub"
                    ? target.sourceChannelId === undefined
                      ? "channel.chat.notification.resub"
                      : "channel.chat.notification.shared_chat_resub"
                    : target.sourceChannelId === undefined
                      ? "channel.chat.notification.sub_gift"
                      : "channel.chat.notification.shared_chat_sub_gift") ||
              captured.userId !== (target.actorId ?? ""))
          )
            throw Error();
        } catch {
          throw new AutomationInputAdmissionError(
            "invalid",
            "Invalid Twitch notification metadata target.",
          );
        }
        if (isSelectedIrcMetadataEvent(captured.event ?? "")) {
          const selected = target && Object.freeze(target);
          return yield* acceptEnrichedProjection(
            captured,
            observedAt,
            {
              kind: "twitch-notification",
              load: async () => {
                let fields: ReturnType<typeof twitchIrcMetadataFields> = {
                  irc_metadata_status: "unavailable",
                };
                if (capture && selected) {
                  try {
                    fields = twitchIrcMetadataFields(
                      selected,
                      structuredClone(await capture(selected)),
                    );
                  } catch {
                    // Optional transport metadata never invalidates EventSub facts.
                  }
                }
                return {
                  ...captured,
                  fields: { ...captured.fields, ...fields },
                };
              },
            },
            fence,
          );
        }
        return yield* admitInputs(
          [captured],
          observedAt,
          fence,
          undefined,
          undefined,
          { kind: "twitch-notification" },
        );
      }),
    );
  // Only the enrichment owner may use an immutable origin fingerprint.
  const acceptUniqueInputs = (
    inputs: readonly AutomationInput[],
    observedAt: number,
    options?: AutomationAdmissionFence,
    authority?: ChatAuthority,
  ) => admitInputs(inputs, observedAt, options, authority);
  const acceptAuthenticatedTwitchChat = (
    rawOrigin: AutomationInput,
    commandInput: AutomationInput | undefined,
    sourceInput: AutomationInput | undefined,
    observedAt: number,
    authority: ChatAuthority,
    pyramid?: TwitchPyramidObservation,
    capture?: TwitchIrcMetadataCapture,
    context?: (
      origin: TwitchChatMessageOriginFields,
    ) => Promise<TwitchChatContextFacts>,
  ) =>
    workflow(
      Effect.gen(function* () {
        const origin = structuredClone(rawOrigin);
        const command = commandInput && structuredClone(commandInput);
        const source = sourceInput && structuredClone(sourceInput);
        let sourceBundles:
          | readonly (readonly Readonly<Record<string, unknown>>[])[]
          | undefined;
        const capturedPyramid =
          pyramid &&
          Object.freeze({
            ...pyramid,
            row: structuredClone(pyramid.row),
            profile: structuredClone(pyramid.profile),
          });
        let user: TwitchKnownUser;
        let originFields: TwitchChatMessageOriginFields;
        try {
          const fields = Schema.decodeUnknownSync(
            TwitchChatMessageOriginFieldsSchema,
            { onExcessProperty: "error" },
          )(origin.fields);
          originFields = fields;
          if (
            !Schema.is(AutomationInputSchema)(origin) ||
            authority.provider !== "twitch" ||
            origin.source !== "twitch" ||
            origin.type !== "chat" ||
            origin.event !== "twitch-chat-origin" ||
            fields.channel_id !== authority.channelId ||
            fields.broadcaster_user_id !== authority.channelId ||
            origin.userId !== fields.chatter_user_id ||
            origin.id !==
              `twitch:${authority.channelId}:${fields.message_id}` ||
            origin.alertProjection !== undefined ||
            origin.valueTriggerChain !== undefined ||
            (!command && !source && !capturedPyramid)
          )
            throw Error();
          if (
            command &&
            (!Schema.is(AutomationInputSchema)(command) ||
              command.type !== "chat" ||
              command.source !== "twitch" ||
              command.event !== "command" ||
              command.id !== origin.id ||
              command.userId !== origin.userId ||
              command.fields.channel_id !== authority.channelId ||
              command.alertProjection !== undefined ||
              command.valueTriggerChain !== undefined)
          )
            throw Error();
          if (source) {
            const sourceFields = Schema.decodeUnknownSync(
              TwitchChatMessageFieldsSchema,
              { onExcessProperty: "error" },
            )(source.fields);
            if (
              !Schema.is(AutomationInputSchema)(source) ||
              source.type !== "event" ||
              source.source !== "twitch" ||
              source.event !== twitchChatMessageEvent ||
              source.id !==
                twitchChatMessageInputId(
                  origin.id,
                  authority.accountId,
                  authority.channelId,
                ) ||
              source.userId !== origin.userId ||
              sourceFields.account_id !== authority.channelId ||
              Date.parse(sourceFields.observed_at) !== observedAt ||
              source.alertProjection !== undefined ||
              source.valueTriggerChain !== undefined
            )
              throw Error();
            validateTwitchChatMessageSource(fields, sourceFields);
            if (
              sourceFields.userLastActive !== undefined ||
              sourceFields.userPreviousActive !== undefined ||
              sourceFields.activity_history_status === "available" ||
              sourceFields.userGroups !== undefined ||
              sourceFields.irc_metadata_status !== undefined ||
              sourceFields.firstMessage !== undefined ||
              sourceFields.isAction !== undefined ||
              sourceFields.internal_status !== undefined ||
              sourceFields.internal !== undefined ||
              sourceFields.shared_chat_status !== undefined ||
              sourceFields.inSharedChat !== undefined ||
              sourceFields.shared_chat_observed_at !== undefined ||
              sourceFields.user_groups_status === "available" ||
              sourceFields.user_groups_status === "overflow"
            )
              throw Error();
          }
          user = projectTwitchObservedChatUser(fields);
        } catch {
          throw new AutomationInputAdmissionError(
            "invalid",
            "Invalid authenticated Twitch chat routes.",
          );
        }
        if (source && (capture || context)) {
          const now = Date.now();
          if (!Number.isSafeInteger(observedAt) || observedAt > now + 60000)
            throw new AutomationInputAdmissionError(
              "invalid",
              "Invalid Twitch chat observation time.",
            );
          if (observedAt < now - automationChatMaxAge)
            throw new AutomationInputAdmissionError(
              "expired",
              "Twitch chat expired before optional metadata capture.",
            );
          // Keep optional transport work outside SQL and behind immutable origin proof.
          // The final transaction repeats this proof before staging any new route.
          const accepted = yield* writer.transaction(() =>
            Effect.gen(function* () {
              const prior = yield* orm
                .select({ fingerprint: automationInputReceipts.fingerprint })
                .from(automationInputReceipts)
                .where(
                  and(
                    eq(automationInputReceipts.id, origin.id),
                    eq(
                      automationInputReceipts.source,
                      chatReceiptSource(authority),
                    ),
                  ),
                );
              const fingerprint = inputFingerprint(origin, observedAt);
              const commandFingerprint =
                command && inputFingerprint(command, observedAt);
              if (
                prior.some(
                  (row) =>
                    row.fingerprint !== fingerprint &&
                    row.fingerprint !== commandFingerprint,
                )
              )
                throw new AutomationInputAdmissionError(
                  "identity-conflict",
                  "Authenticated Twitch chat identity was reused with different fields.",
                );
              return prior.length > 0;
            }),
          );
          if (accepted) return 0;
          if (!authority.isCurrent())
            throw new AutomationInputAdmissionError(
              "superseded",
              "Twitch chat account changed before metadata capture.",
            );
          sourceBundles = yield* Effect.promise(async () => {
            let fields: ReturnType<typeof twitchIrcMetadataFields> = {
              irc_metadata_status: "unavailable",
            };
            try {
              const target = twitchIrcMetadataTarget({
                ...originFields,
                account_id: authority.accountId,
              });
              if (target && capture)
                fields = twitchIrcMetadataFields(target, await capture(target));
            } catch {
              // Optional same-ID evidence never becomes an inferred false fact.
            }
            let capturedContext: TwitchChatContextFacts = {
              internal_status: "unavailable",
              shared_chat_status: "unavailable",
            };
            if (context) {
              try {
                capturedContext = Schema.decodeUnknownSync(
                  TwitchChatContextFactsSchema,
                )(await context(originFields));
              } catch {
                // Optional account observations never supply fabricated negative values.
              }
            }
            return [
              [fields, { irc_metadata_status: "unavailable" }],
              [
                capturedContext.internal_status === "matched"
                  ? { internal_status: "matched", internal: true }
                  : { internal_status: "unavailable" },
                { internal_status: "unavailable" },
              ],
              [
                capturedContext.shared_chat_status === "available"
                  ? {
                      shared_chat_status: "available",
                      inSharedChat: capturedContext.inSharedChat,
                      shared_chat_observed_at:
                        capturedContext.shared_chat_observed_at,
                    }
                  : { shared_chat_status: "unavailable" },
                { shared_chat_status: "unavailable" },
              ],
            ];
          });
        }
        return yield* admitInputs(
          [origin],
          observedAt,
          { isCurrent: authority.isCurrent },
          authority,
          undefined,
          {
            kind: "twitch-chat",
            command,
            user,
            routes: [
              ...(command ? [command] : []),
              ...(source ? [source] : []),
            ],
            fields: originFields,
            pyramid: capturedPyramid,
            sourceBundles,
          },
        );
      }),
    );
  const acceptEnrichedProjection = (
    baseInput: AutomationInput,
    observedAt: number,
    enrichment:
      | {
          kind: "single";
          load: (signal: AbortSignal) => Promise<AutomationInput>;
        }
      | {
          kind: "twitch-notification";
          load: (signal: AbortSignal) => Promise<AutomationInput>;
        }
      | {
          kind: "whisper";
          load: (signal: AbortSignal) => Promise<readonly AutomationInput[]>;
        },
    fence: AutomationAdmissionFence,
  ) =>
    workflow(
      Effect.gen(function* () {
        const base = structuredClone(baseInput);
        const validate = (mutable = true) => {
          const now = Date.now();
          validateDeadline(observedAt, fence.deadline);
          if (
            !Schema.is(AutomationInputSchema)(base) ||
            base.type !== "event" ||
            (enrichment.kind === "whisper" && !validWhisperOrigin(base)) ||
            !Number.isSafeInteger(observedAt) ||
            observedAt > now + 60000
          )
            throw new AutomationInputAdmissionError(
              "invalid",
              "Invalid enriched automation observation.",
            );
          if (
            observedAt < now - automationInputMaxAge ||
            (fence.deadline !== undefined && now > fence.deadline)
          )
            throw new AutomationInputAdmissionError(
              "expired",
              "Enriched automation observation expired.",
            );
          if (mutable && !fence.isCurrent())
            throw new AutomationInputAdmissionError(
              "superseded",
              "Enriched automation authority changed.",
            );
        };
        const accepted = yield* writer.transaction(() =>
          Effect.gen(function* () {
            validate(enrichment.kind !== "twitch-notification");
            const prior = yield* orm
              .select()
              .from(automationInputReceipts)
              .where(
                and(
                  eq(automationInputReceipts.source, base.source),
                  eq(automationInputReceipts.id, base.id),
                ),
              )
              .get();
            if (!prior) return false;
            if (
              prior.fingerprint !==
              inputFingerprint(base, observedAt, fence.deadline)
            )
              throw new AutomationInputAdmissionError(
                "identity-conflict",
                "Enriched automation identity was reused with different provider fields.",
              );
            if (enrichment.kind !== "twitch-notification") validate();
            return true;
          }),
        );
        if (accepted) return 0;
        validate();
        const routes = yield* Effect.tryPromise({
          try: async (signal) =>
            enrichment.kind !== "whisper"
              ? [structuredClone(await enrichment.load(signal))]
              : structuredClone(await enrichment.load(signal)),
          catch: (error) => error,
        });
        if (enrichment.kind !== "twitch-notification") validate();
        if (enrichment.kind === "whisper") {
          validateWhisperRoutes(base, routes);
          return yield* admitInputs(
            [base],
            observedAt,
            fence,
            undefined,
            undefined,
            { kind: "whisper-routes", routes },
          );
        }
        const enriched = routes[0];
        if (routes.length !== 1 || !Schema.is(AutomationInputSchema)(enriched))
          throw new AutomationInputAdmissionError(
            "invalid",
            "Invalid enriched automation input.",
          );
        const preserved = {
          ...enriched,
          fields: Object.fromEntries(
            Object.keys(base.fields).map((key) => [key, enriched.fields[key]]),
          ),
        };
        if (
          inputFingerprint(preserved, observedAt, fence.deadline) !==
          inputFingerprint(base, observedAt, fence.deadline)
        )
          throw new AutomationInputAdmissionError(
            "identity-conflict",
            "Enrichment changed immutable provider facts.",
          );
        return yield* admitInputs(
          [enriched],
          observedAt,
          fence,
          undefined,
          base,
          enrichment.kind === "twitch-notification"
            ? { kind: "twitch-notification" }
            : undefined,
        );
      }),
    );
  const acceptEnrichedInput = (
    base: AutomationInput,
    observedAt: number,
    enrich: (signal: AbortSignal) => Promise<AutomationInput>,
    fence: AutomationAdmissionFence,
  ) =>
    acceptEnrichedProjection(
      base,
      observedAt,
      { kind: "single", load: enrich },
      fence,
    );
  const acceptWhisperRoutes = (
    base: AutomationInput,
    observedAt: number,
    enrich: (signal: AbortSignal) => Promise<readonly AutomationInput[]>,
    fence: AutomationAdmissionFence,
  ) =>
    acceptEnrichedProjection(
      base,
      observedAt,
      { kind: "whisper", load: enrich },
      fence,
    );
  return {
    twitchPyramidStatus: (
      accountId: string,
      current: () => boolean = () => true,
    ) => workflow(readTwitchPyramid(orm, accountId, current)),
    configureTwitchPyramid: (
      input: TwitchPyramidConfigure,
      current: () => boolean,
    ) =>
      workflow(
        writer.transaction(() => configureTwitchPyramid(orm, input, current)),
      ),
    acceptWhisperRoutes,
    startFirstWords: (runId: string) =>
      workflow(
        writer.transaction(({ project }) =>
          Effect.gen(function* () {
            if (historyLifecycle.state !== "open")
              throw new RequestError(
                "First Words lifecycle already started or stopped",
                409,
              );
            historyLifecycle = { state: "sealed", runId, committed: false };
            const startup = yield* history.start(runId);
            yield* project(() => {
              historyLifecycle = { state: "running", runId };
            });
            return startup;
          }),
        ),
      ),
    stopFirstWords: (runId: string) =>
      workflow(
        writer.transaction(({ project }) =>
          Effect.gen(function* () {
            if (
              historyLifecycle.state === "sealed" &&
              historyLifecycle.runId === runId &&
              historyLifecycle.committed
            )
              return { stopped: true as const };
            if (
              historyLifecycle.state !== "running" ||
              historyLifecycle.runId !== runId
            )
              throw new RequestError(
                "First Words lifecycle owner changed or already stopped",
                409,
              );
            historyLifecycle = { state: "sealed", runId, committed: false };
            const result = yield* history.stop(runId);
            yield* project(() => {
              historyLifecycle = { state: "sealed", runId, committed: true };
            });
            return result;
          }),
        ),
      ),
    configureFirstWordsRule: (
      request: FirstWordsRule,
      isCurrent: () => boolean,
    ) => chatTransaction(() => history.configure(request, isCurrent)),
    chatTransaction,
    currentBroadcast,
    observeChatSession: writer.exclusive((commit) =>
      observeBroadcast(commit).pipe(
        Effect.andThen(() => Effect.sync(() => chat.prepare().commit())),
      ),
    ),
    get chatError() {
      return chat.error;
    },
    externalChat: {
      read: () => externalChat.read(recent),
      subscribe: externalChat.subscribe,
    },
    get recent() {
      return recent;
    },
    transaction,
    conditionFields,
    append: (event: Activity) => transaction((batch) => batch.append(event)),
    acceptInputs: (inputs: readonly AutomationInput[]) =>
      chatTransaction((chat) =>
        handlers.stageInputs(orm, inputs, conditionFields(), chat),
      ),
    // Retry identity includes its immutable observation time. Expired inputs are
    // rejected before pruning, so their receipts can never be replayed after expiry.
    acceptChatSettings,
    acceptUniqueInputs,
    acceptObsInputs: (
      inputs: readonly AutomationInput[],
      observedAt: number,
      transition?: ObsConditionTransition,
    ) =>
      admitInputs(
        inputs,
        observedAt,
        undefined,
        undefined,
        undefined,
        transition && { kind: "obs", transition },
      ),
    acceptTwitchNotification,
    acceptEnrichedInput,
    acceptAuthenticatedTwitchChat,
    acceptKickModeration: (
      input: AutomationInput,
      observedAt: number,
      accountId: string,
      isCurrent: () => boolean,
    ) =>
      workflow(
        Effect.gen(function* () {
          if (
            input.source !== "kick" ||
            ![
              "stream3.kick.user.banned",
              "stream3.kick.user.timed_out",
            ].includes(input.event) ||
            input.fields.account_id !== accountId ||
            input.fields.user_id !== input.userId
          )
            throw new AutomationInputAdmissionError(
              "invalid",
              "Kick moderation context requires its authenticated target identity.",
            );
          return yield* admitInputs(
            [input],
            observedAt,
            { isCurrent },
            undefined,
            undefined,
            { kind: "kick-user", accountId },
          );
        }),
      ),
    acceptAuthenticatedKickChat: (
      origin: AutomationInput,
      user: KickKnownUser,
      command: AutomationInput | undefined,
      observedAt: number,
      authority: ChatAuthority,
      sourceInput?: AutomationInput,
      internal = false,
    ) =>
      workflow(
        Effect.gen(function* () {
          const captured = structuredClone(origin),
            selected = structuredClone(user),
            route = command && structuredClone(command),
            source = sourceInput && structuredClone(sourceInput);
          if (
            authority.provider !== "kick" ||
            authority.channelId !== authority.accountId ||
            captured.type !== "chat" ||
            captured.source !== "kick" ||
            captured.event !== "kick-chat-origin" ||
            captured.userId !== selected.id ||
            captured.fields.user_id !== selected.id ||
            captured.fields.username !== selected.name ||
            typeof captured.fields.message_id !== "string" ||
            captured.id !==
              `kick:${authority.channelId}:${captured.fields.message_id}` ||
            captured.fields.channel_id !== authority.channelId ||
            (route &&
              (route.type !== "chat" ||
                route.source !== "kick" ||
                route.event !== "command" ||
                route.id !== captured.id ||
                route.userId !== captured.userId ||
                route.fields.channel_id !== authority.channelId))
          )
            throw new AutomationInputAdmissionError(
              "invalid",
              "Kick chat history identity does not match authenticated intake.",
            );
          if (source) {
            try {
              if (
                !Schema.is(AutomationInputSchema)(captured) ||
                !Schema.is(AutomationInputSchema)(source) ||
                captured.alertProjection !== undefined ||
                captured.valueTriggerChain !== undefined ||
                source.type !== "event" ||
                source.source !== "kick" ||
                source.event !== kickChatMessageEvent ||
                source.userId !== selected.id ||
                source.id !==
                  kickChatMessageInputId(captured.id, authority.accountId) ||
                source.fields.account_id !== authority.accountId ||
                source.fields.channel_id !== authority.channelId ||
                source.alertProjection !== undefined ||
                source.valueTriggerChain !== undefined
              )
                throw Error();
              validateKickChatMessageSource(
                captured.fields,
                source.fields,
                observedAt,
              );
            } catch {
              throw new AutomationInputAdmissionError(
                "invalid",
                "Kick chat source does not match its authenticated immutable origin.",
              );
            }
          }
          return yield* admitInputs(
            [captured],
            observedAt,
            { isCurrent: authority.isCurrent },
            authority,
            undefined,
            {
              kind: "kick-chat",
              user: selected,
              command: route,
              source,
              internal,
            },
          );
        }),
      ),
    selectKickUsers: (
      accountId: string,
      operation: KickRandomUsersOperation,
      selectedAt: number,
      current: () => boolean,
    ) => kickUsers.select(accountId, operation, selectedAt, current),
    kickUserHistory: () => kickUsers.status(),
    selectTwitchUsers: (
      accountId: string,
      operation: TwitchUserSelectionOperation,
      selectedAt: number,
      current: () => boolean,
      live?: TwitchChattersSnapshot,
      roles?: Parameters<TwitchUserHooks["select"]>[5],
    ) =>
      twitchUsers.select(
        accountId,
        operation,
        selectedAt,
        current,
        live,
        undefined,
        roles,
      ),
    twitchUserHistory: () => twitchUsers.status(),
    twitchActivityHistory: (
      accountId: string,
      userId: string,
      current?: () => boolean,
    ) =>
      writer.exclusive(() =>
        readTwitchActivityHistory(orm, accountId, userId, current),
      ),
    youtubeUserHistory: () => youtubeUsers.status(),
    forgetYoutubeUsers: (
      input: YoutubeKnownUsersForget,
      current: () => boolean,
    ) => writer.exclusive(() => youtubeUsers.forget(input, current)),
    forgetTwitchUsers: (
      input: TwitchKnownUsersForget,
      current: () => boolean,
    ) => chatTransaction(() => twitchUsers.forget(input, current)),
    forgetKickUsers: (input: KickKnownUsersForget, current: () => boolean) =>
      chatTransaction(() => kickUsers.forget(input, current)),
    acceptAuthenticatedChat: (
      input: AutomationInput,
      observedAt: number,
      authority: ChatAuthority,
    ) =>
      acceptUniqueInputs(
        [input],
        observedAt,
        { isCurrent: authority.isCurrent },
        authority,
      ),
    firstWordsHistory: (
      connected: (
        provider: FirstWordsIdentity["provider"],
        accountId: string,
      ) => boolean,
      connectedAccounts: FirstWordsStatus["connectedAccounts"] = [],
    ) =>
      workflow(
        writer.transaction(() => history.history(connected, connectedAccounts)),
      ),
    prepareFirstWordsReset: (
      provider: FirstWordsIdentity["provider"],
      accountId: string,
      isCurrent: () => boolean,
    ) => chatTransaction(() => history.prepare(provider, accountId, isCurrent)),
    resetFirstWords: (plan: FirstWordsResetPlan, isCurrent: () => boolean) =>
      chatTransaction(() => history.reset(plan, isCurrent)),
    forgetFirstWords: (
      identity: FirstWordsForget,
      isDisconnected: () => boolean,
    ) => chatTransaction(() => history.forget(identity, isDisconnected)),
    reconcileUniqueInput: (
      input: AutomationInput,
      observedAt: number,
      deadline?: number,
    ) =>
      workflow(
        writer.transaction(() =>
          Effect.gen(function* () {
            validateDeadline(observedAt, deadline);
            if (
              !Schema.is(AutomationInputSchema)(input) ||
              !Number.isSafeInteger(observedAt)
            )
              throw new AutomationInputAdmissionError(
                "invalid",
                "Invalid pending automation input",
              );
            const prior = yield* orm
              .select()
              .from(automationInputReceipts)
              .where(
                and(
                  eq(automationInputReceipts.source, input.source),
                  eq(automationInputReceipts.id, input.id),
                ),
              )
              .get();
            if (!prior) return "unseen" as const;
            if (
              prior.fingerprint !==
              inputFingerprint(input, observedAt, deadline)
            )
              throw new AutomationInputAdmissionError(
                "identity-conflict",
                "Automation input identity was reused with different fields",
              );
            return "accepted" as const;
          }),
        ),
      ),
    subscribe: (listener: () => void) =>
      activityChanges.subscribe(orm, listener),
  };
});
export type ActivityJournal = Effect.Success<
  ReturnType<typeof makeActivityJournal>
>;
