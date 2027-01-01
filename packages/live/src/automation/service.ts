import { forkLiveConsumer, forkDurableConsumer } from "../activation.ts";
import { publishedTriggerId, timerClockId } from "./trigger-identity.ts";
import { reviewAppCooldown, expiredAppCooldowns } from "./app-cooldown.ts";
import { nextAutomationRunOrder } from "./queue-order.ts";
import { actionArguments } from "./arguments.ts";
import {
  canRunManuallyWithoutArguments,
  isCallableManualTrigger,
  automationHostCatalogLimits,
  newAutomation,
  cronWindow,
  AutomationInputSchema,
  AutomationRuntimeFieldsSchema,
  suspendedByShowMode,
  type AutomationSaved,
  type AutomationRun,
  type AutomationInput,
  type ApiInput,
  type AutomationFields,
  type AutomationRuntimeFields,
  type AutomationQueue,
  type AutomationStep,
  type AutomationContextSnapshot,
} from "@stream3/contracts";
import type {
  CommunityRequestInput,
  AppFileOperation,
  AppFileResult,
  CommunityRequestOutput,
  CommunitySettingValues,
} from "@stream3/contracts";
import { compileScript } from "./script-compiler.ts";
import { authorizeDeveloperOperation } from "../developer/operation-authorization.ts";
import { executeScript } from "./script-process.ts";
import {
  appendScheduleFired,
  appendActionLifecycle,
} from "../developer/events.ts";
import { allowsStreamDeckInput } from "./stream-deck-authorization.ts";
import { makeElgato } from "../integrations/elgato.ts";
import type { ConnectorExecute } from "../integrations/connector-session.ts";
import type { messageDeletion } from "./delete-message.ts";
import type { ReadProviderSnapshot } from "./provider-snapshots.ts";
import { makeCoreProcesses, type CoreProcess } from "./core-processes.ts";
import { makeCoreDesktop } from "./core-desktop-owner.ts";
import { coreQueueOrder } from "./core-control-schema.ts";
import { automationCoreControls } from "./core-controls.ts";
import { makePayoutWorker } from "./payout-work.ts";
import { makeViewerWorker } from "./viewer-work.ts";
import { automationCore } from "./core.ts";
import type { makeCommunitySettings } from "../community/settings.ts";
import {
  changedTarget,
  validateParameters,
  type Selection,
} from "../community/targets.ts";
import { retainedCollections } from "./retained.ts";

import { automationPoints } from "./points.ts";
import {
  AutomationIntakeFull,
  onAutomationIntake,
  stageAutomationInputs,
} from "./event-intake.ts";
import {
  makeTwitchPresenceTicker,
  type TwitchPresenceHooks,
} from "./twitch-presence.ts";
import {
  makeYoutubePresenceTicker,
  type YoutubePresenceHooks,
} from "./youtube-presence.ts";
import { readAutomationCatalog } from "./catalog-reader.ts";
import {
  makeKickPresenceTicker,
  type KickPresenceHooks,
} from "./kick-presence.ts";
import {
  selectSourceRangeInputs,
  type SelectedAutomationMatch,
} from "./source-range.ts";
import { readConditionFields } from "./condition-fields.ts";
import { recordAutomationAdmission } from "./admission-diagnostics.ts";
import { readShowModes, saveShowModeChange } from "./show-modes.ts";
import { AutomationActions, mayHaveExternalEffect } from "./actions.ts";
import { automationSignals } from "./signals.ts";
import { executeAutomation } from "./runner.ts";
import { automationValues } from "./values.ts";
import {
  youtubeChapterReviews,
  type OwnerArchive,
} from "./youtube-chapters.ts";
import { ownerControls } from "./owner-controls.ts";
import type { ChatFeed } from "../chat/service.ts";
import {
  automationRunStore,
  activeRunStatuses as active,
  terminalRunStatuses as terminal,
} from "./run-store.ts";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Deferred from "effect/Deferred";
import * as Schema from "effect/Schema";
import {
  and,
  asc,
  or,
  desc,
  eq,
  inArray,
  isNull,
  notInArray,
  lt,
  count,
  sql,
} from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import {
  automationRuns as runs,
  automationReceipts as receipts,
  automationAdmissions as admissions,
  automationValues as values,
  automationQueues as queues,
  automationClocks as clocks,
} from "./schema.ts";
import {
  automationDefinitions as definitions,
  automationEventIntents as eventIntents,
} from "../event-schema.ts";
import { workflow, type Workflow } from "@stream3/workflows";
import { automationQuotes } from "./quotes.ts";
import { RequestError } from "@stream3/workflows/errors";
import type { EventResources } from "../event-resources.ts";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
import type { EffectApiHandlersFor } from "../api-router.ts";
import { pinQueuedDependencies } from "./dependencies.ts";
import { automationPlanEntries, matchAutomationInput } from "./engine.ts";
import { firstWordsInput } from "./input.ts";
import {
  commandAt,
  recordCommandAdmission,
  globalCooldownId,
  cooldownScope,
  userCooldownId,
} from "./command-controls.ts";

const admissionKey = (
  actionId: string,
  source: string,
  type: string,
  inputId: string,
  dryRun: boolean,
) => hash(JSON.stringify([actionId, source, type, inputId, dryRun]));
const defaultQueue: AutomationQueue = {
  name: "default",
  concurrency: 1,
  paused: false,
  revision: 0,
};
const err = (message: string, status = 409) =>
  new RequestError(message, status);

export const makeAutomations = Effect.fn(function* (
  store: EventResources,
  options: {
    /** Do not attach desktop or device executors to an isolated test runner. */
    isolated?: boolean;
    calculationDraw?: Parameters<
      typeof executeAutomation
    >[2]["calculationDraw"];
    ownerMessages?: ChatFeed["ownerMessages"];
    snapshots?: ReadProviderSnapshot;
    connector?: ConnectorExecute;
    readView?: Effect.Success<
      ReturnType<typeof makeCommunitySettings>
    >["readView"];
    observeActions?: Effect.Success<
      ReturnType<typeof makeCommunitySettings>
    >["observeActions"];
    ownerArchive?: OwnerArchive;
    ownerRewards?: Parameters<typeof ownerControls>[3];
    removeMessage?: ReturnType<typeof messageDeletion>;
    actionOwner?: (id: string) => string | undefined;
    communitySettings: (appId: string) => Workflow<CommunitySettingValues>;
    resolveTarget?: Effect.Success<
      ReturnType<typeof makeCommunitySettings>
    >["resolveTarget"];
    appFile?: (
      operation: AppFileOperation,
      snapshot?: Workflow<readonly CoreProcess[]>,
    ) => Workflow<AppFileResult>;
    authorizeCommand?: Effect.Success<
      ReturnType<typeof makeCommunitySettings>
    >["authorizeCommand"];
    whisper?: Effect.Success<
      ReturnType<typeof makeCommunitySettings>
    >["whisper"];
    assertCommunityReady?: (actionIds: readonly string[]) => Workflow<void>;
    communityRequest: (
      input: CommunityRequestInput,
    ) => Workflow<CommunityRequestOutput>;
    kickPresence?: KickPresenceHooks;
    twitchPresence?: TwitchPresenceHooks;
    youtubePresence?: YoutubePresenceHooks;
  },
) {
  const actions = yield* AutomationActions;
  const intakeWake = yield* Queue.sliding<void>(1);
  const notifyIntake = () => {
    Queue.offerUnsafe(intakeWake, undefined);
  };
  const quoteActions = automationQuotes(store);
  const processWatch = yield* makeCoreProcesses(store);
  const emit = (inputs: readonly AutomationInput[]) =>
    workflow(
      store.orm.transaction(() =>
        stageAutomationInputs(
          store.orm,
          inputs,
          store.events.conditionFields(),
        ),
      ),
    ).pipe(Effect.asVoid);
  const coreDesktop = yield* makeCoreDesktop({
    actionOwner: options.actionOwner,
    orm: store.orm,
    processWatch,
    emit,
  });
  const elgato = yield* makeElgato({ orm: store.orm, emit });
  const presence = options.kickPresence
    ? yield* makeKickPresenceTicker(store, options.kickPresence)
    : undefined;
  const twitchPresence = options.twitchPresence
    ? yield* makeTwitchPresenceTicker(store, options.twitchPresence)
    : undefined;
  const youtubePresence = options.youtubePresence
    ? yield* makeYoutubePresenceTicker(store, options.youtubePresence)
    : undefined;
  const savedValues = automationValues(store);
  const owner = ownerControls(
    store.orm,
    savedValues,
    options.ownerMessages,
    options.ownerRewards,
  );
  const runStore = automationRunStore(store);
  const chapterReviews = youtubeChapterReviews(
    runStore,
    owner,
    savedValues,
    options.ownerArchive,
  );
  const {
    getRun,
    putRun,
    pruneHistory,
    summaryColumns,
    summarize,
    historyPage,
  } = runStore;
  let workerError: string | null = null;
  const actionError = () =>
    runStore.retryingFinish
      ? "Retrying the final action status. No steps will be replayed."
      : (workerError ?? store.events.chatError);
  let intakeError: string | null = null;
  const intakeQueues = store.orm
    .select({
      name: sql<string>`json_extract(${eventIntents.payload}, '$.definition.definition.queue')`,
      pending: count(),
      oldest:
        sql<number>`min(json_extract(${eventIntents.payload}, '$.acceptedAt'))`.mapWith(
          Number,
        ),
    })
    .from(eventIntents)
    .groupBy(
      sql`json_extract(${eventIntents.payload}, '$.definition.definition.queue')`,
    );
  const intakeStatus = Effect.gen(function* () {
    const usage = yield* store.orm
      .select({
        pending: count(),
        oldestAcceptedAt: sql<
          number | null
        >`min(json_extract(${eventIntents.payload}, '$.acceptedAt'))`.mapWith(
          Number,
        ),
      })
      .from(eventIntents)
      .get();
    return {
      pending: usage?.pending ?? 0,
      oldestAcceptedAt: usage?.oldestAcceptedAt ?? null,
      error: intakeError,
    };
  });
  const cancellations = new Map<string, Deferred.Deferred<void>>();
  const wake = yield* Queue.sliding<void>(8);
  const namedSignal = automationSignals(store, runStore, () => {
    Queue.offerUnsafe(wake, undefined);
  });
  const previewWake = yield* Queue.sliding<void>(2);
  const signal = Effect.forEach(
    Array.from({ length: 10 }, (_, i) => (i < 8 ? wake : previewWake)),
    (queue) => Queue.offer(queue, undefined),
    { discard: true },
  );
  const coreControls = automationCoreControls(
    store.orm,
    () => {
      Queue.offerUnsafe(wake, undefined);
    },
    (intent) =>
      workflow(
        Effect.gen(function* () {
          const runId = yield* admit(
            intent.payload.definition,
            intent.payload.input,
            { kind: "accepted", intent: intent.payload },
          );
          yield* store.orm
            .delete(eventIntents)
            .where(eq(eventIntents.sequence, intent.sequence));
          return runId;
        }),
      ),
    runStore,
  );
  const all = () =>
    readAutomationCatalog(store.orm).pipe(
      Effect.map((catalog) => catalog.items),
    );
  const prefilterCatalog = store.orm.transaction(() =>
    readAutomationCatalog(store.orm),
  );
  const diagnose = (
    item: AutomationSaved,
    input: AutomationInput,
    reason: string,
    runId: string | null = null,
  ) =>
    recordAutomationAdmission(
      store.orm,
      item.definition.id,
      input,
      reason,
      runId,
    );
  const get = (id: string) =>
    all().pipe(
      Effect.map((items) => items.find((item) => item.definition.id === id)),
    );
  const check = (item: AutomationSaved | undefined, revision: number) => {
    if (!item || item.revision !== revision)
      throw err("Automation changed. Refresh before continuing.");
    return item;
  };
  const queueFor = (name: string) =>
    store.orm
      .select()
      .from(queues)
      .where(eq(queues.name, name))
      .get()
      .pipe(Effect.map((row) => row?.json ?? { ...defaultQueue, name }));
  /** Must be called inside an automation SQL transaction. Receipts, cooldowns and queue insertion are atomic. */
  type ParentCall = {
    parentRunId: string;
    broadcastDependency?: string;
    ancestry: string[];
    arguments: AutomationRuntimeFields;
    communityCall?: AutomationRun["communityCall"];
  };
  type Intent = typeof eventIntents.$inferSelect.payload;
  // A route can match the source, reuse a pinned match, or be entered by an
  // explicit caller. Native inputs never provide caller arguments.
  type Invocation =
    | { kind: "trigger"; match?: SelectedAutomationMatch }
    | { kind: "accepted"; intent: Intent }
    | {
        kind: "preview";
        catalog?: AutomationSaved[];
        arguments?: AutomationRuntimeFields;
      }
    | { kind: "manual" | "companion"; arguments?: AutomationRuntimeFields }
    | {
        kind: "owner";
        target: NonNullable<ApiInput<"/api/automations/run">["ownerControl"]>;
        fields: AutomationFields;
      }
    | { kind: "selected"; parent: ParentCall }
    | {
        kind: "queued";
        parent: ParentCall;
        intent: Omit<Intent, "triggerIndex">;
      }
    | {
        kind: "operation";
        step: AutomationStep;
        authority: NonNullable<AutomationRun["developerOperation"]>;
      };

  const admit = Effect.fn(function* (
    item: AutomationSaved,
    input: AutomationInput,
    origin: Invocation = { kind: "trigger" },
  ) {
    const dryRun = origin.kind === "preview";
    const catalog = dryRun ? origin.catalog : undefined;
    let selectedMatch = origin.kind === "trigger" ? origin.match : undefined;
    const accepted = "intent" in origin ? origin.intent : undefined;
    const parent = "parent" in origin ? origin.parent : undefined;
    const manual =
      origin.kind !== "trigger" &&
      origin.kind !== "accepted" &&
      origin.kind !== "selected";
    const operation = origin.kind === "operation" ? origin : undefined;
    if (!manual && !accepted && selectedMatch) input = selectedMatch.input;
    else if (!manual && !accepted) {
      input = firstWordsInput(item.definition, input);
      const match = matchAutomationInput(
        item.definition,
        input,
        yield* readConditionFields(
          store.orm,
          item.definition.conditions.map((c) => c.field),
          store.events.conditionFields(),
        ),
      );
      if (!match.matched) {
        if (match.reason !== "trigger")
          yield* diagnose(item, input, match.reason);
        return null;
      }
      if (origin.kind === "trigger") selectedMatch = match;
      input = match.input;
      if (
        suspendedByShowMode(
          yield* readShowModes(store.orm),
          item.definition.id,
          input,
        )
      ) {
        yield* diagnose(item, input, "show-mode");
        return null;
      }
    }
    if (!dryRun && !item.enabled) {
      yield* diagnose(item, input, "disabled");
      return null;
    }
    if (!accepted && !Schema.is(AutomationInputSchema)(input))
      throw err("Automation trigger exceeds the supported input limits", 422);
    const receiptId = admissionKey(
      item.definition.id,
      input.source,
      input.type,
      input.id,
      dryRun,
    );
    const old = yield* store.orm
      .select()
      .from(receipts)
      .where(eq(receipts.id, receiptId))
      .get();
    if (old) {
      yield* diagnose(item, input, "duplicate", old.runId);
      return old.runId;
    }
    if (
      (origin.kind === "manual" || origin.kind === "companion") &&
      !item.definition.triggers.some(isCallableManualTrigger)
    )
      throw err("Choose an enabled action with an enabled manual trigger", 403);
    const supplied =
      parent?.arguments ??
      ("arguments" in origin ? origin.arguments : undefined);
    const args = yield* actionArguments(
      item.definition.argumentSchema,
      supplied,
    );
    // Direct commands should report setup failures to the caller. Durable
    // events are acknowledged by recording their result in the runner.
    if (manual && !dryRun && !accepted && options.assertCommunityReady)
      yield* options.assertCommunityReady([item.definition.id]);
    let ownerControl: AutomationRun["ownerControl"];
    if (origin.kind === "owner") {
      const resolved = yield* owner.admit(
        { id: item.definition.id, expectedRevision: item.revision },
        origin.target,
        origin.fields,
      );
      input = { ...input, fields: resolved.fields };
      if (!Schema.is(AutomationInputSchema)(input))
        throw err("Selected inputs exceed action limits.", 422);
      ownerControl = resolved.ownerControl;
    }
    // New direct commands must not jump ahead of older durable events in the same queue.
    if (!accepted && !dryRun) {
      const waiting = yield* store.orm
        .select({ sequence: eventIntents.sequence })
        .from(eventIntents)
        .where(
          sql`json_extract(${eventIntents.payload}, '$.definition.definition.queue') = ${item.definition.queue}`,
        )
        .limit(1)
        .get();
      if (waiting)
        throw err(
          "Accepted event actions are waiting in this queue. Retry after admission resumes.",
          503,
        );
    }
    const now = accepted?.acceptedAt ?? Date.now();
    const pending = yield* store.orm
      .select({ n: count() })
      .from(runs)
      .where(
        and(
          inArray(runs.status, active),
          sql`json_extract(${runs.json}, '$.dryRun') = ${dryRun ? 1 : 0}`,
        ),
      )
      .get();
    if ((pending?.n ?? 0) >= (dryRun ? 100 : 1000))
      throw err(
        dryRun
          ? "Preview capacity reached (100 runs). Retry after it drains."
          : "Automation queue is full (1000 runs). Retry after it drains.",
        503,
      );
    const receiptCount = yield* store.orm
      .select({ n: count() })
      .from(receipts)
      .get();
    if ((receiptCount?.n ?? 0) >= 100000)
      throw err(
        "Automation receipt capacity reached; admission is paused",
        503,
      );
    // Count only a direct chat match or the exact match pinned by durable
    // admission. A queued child can inherit chat fields without matching chat.
    const triggerIndex =
      origin.kind === "accepted"
        ? origin.intent.triggerIndex
        : selectedMatch?.triggerIndex;
    const trigger =
      triggerIndex === undefined
        ? undefined
        : commandAt(item.definition, triggerIndex);
    const scope = cooldownScope(
      item.definition.id,
      trigger && publishedTriggerId(trigger),
    );
    const cooldowns = dryRun
      ? []
      : [
          {
            id: globalCooldownId(scope),
            ms:
              (trigger?.cooldownSeconds ?? item.definition.cooldownSeconds) *
              1000,
          },
          ...(input.userId
            ? [
                {
                  id: userCooldownId(scope, input.source, input.userId),
                  ms:
                    (trigger?.userCooldownSeconds ??
                      item.definition.userCooldownSeconds) * 1000,
                },
              ]
            : []),
        ].filter((c) => c.ms > 0);
    let limited = false;
    let globalCooldownLeft = 0,
      userCooldownLeft = 0;
    for (const c of cooldowns) {
      const previous = yield* store.orm
        .select()
        .from(clocks)
        .where(eq(clocks.id, c.id))
        .get();
      if (previous && previous.time > now) {
        limited = true;
        const remaining = Math.ceil((previous.time - now) / 1000);
        if (c.id.startsWith("cooldown:")) globalCooldownLeft = remaining;
        else userCooldownLeft = remaining;
      }
    }
    if (triggerIndex !== undefined && trigger) {
      if (limited) {
        yield* stageAutomationInputs(store.orm, [
          {
            id: `cooldown:${receiptId}`,
            type: "event",
            source: "core",
            event: "command.cooldown",
            userId: input.userId,
            fields: {
              actionId: item.definition.id,
              command:
                typeof input.fields.command === "string"
                  ? input.fields.command
                  : "",
              commandId: publishedTriggerId(trigger),
              commandSource: input.source,
              commandType: "message",
              cooldownLeft: Math.max(globalCooldownLeft, userCooldownLeft),
              globalCooldownLeft,
              userCooldownLeft,
            },
          },
        ]);
      } else
        yield* recordCommandAdmission(
          store.orm,
          item,
          publishedTriggerId(trigger),
          trigger.provider,
          input.userId,
        );
    }
    let runId: string | null = null;
    if (!limited) {
      runId = randomUUID();
      const deployed =
        dryRun || accepted
          ? undefined
          : (yield* readAutomationCatalog(store.orm)).rows.find(
              (row) => row.id === item.definition.id,
            );
      const plan = operation
        ? automationPlanEntries(item.definition, new Map())
        : dryRun
          ? automationPlanEntries(
              item.definition,
              new Map(
                (catalog ?? (yield* all())).map((d) => [
                  d.definition.id,
                  d.definition,
                ]),
              ),
            )
          : (accepted?.plan ?? deployed?.deployed);
      if (!plan)
        throw err("Enable this automation to deploy its current steps");
      const previewValues = dryRun
        ? yield* savedValues.fields(
            input,
            plan.flatMap(({ step }) =>
              "condition" in step && step.condition
                ? [step.condition.field]
                : [],
            ),
          )
        : undefined;
      const run: AutomationRun = {
        previewValues,
        ...(triggerIndex === undefined
          ? {}
          : {
              matchedTriggerId:
                item.definition.triggers[triggerIndex]?.triggerId,
            }),
        ...(ownerControl ? { ownerControl } : {}),
        ...(operation ? { developerOperation: operation.authority } : {}),
        ...parent,
        ...(args ? { arguments: args } : {}),
        id: runId,
        automationId: item.definition.id,
        name: item.definition.name,
        revision: item.revision,
        queue: item.definition.queue,
        queuePriority: item.definition.queuePriority,
        createdAt: now,
        updatedAt: now,
        input,
        dryRun,
        ...(accepted?.bypassQueue ? { bypassQueue: true } : {}),
        dependencies: dryRun
          ? []
          : accepted
            ? accepted.dependencies
            : pinQueuedDependencies(
                plan,
                (yield* readAutomationCatalog(store.orm)).rows,
              ),
        steps: plan.map((entry) => entry.step),
        sources: plan.map((entry) => entry.source),
        log: [],
        status: "queued",
        cancelRequested: false,
      };
      yield* store.orm
        .insert(runs)
        .values({
          id: runId,
          status: "queued",
          queue: run.queue,
          created: now,
          json: run,
        })
        .run();
      yield* appendActionLifecycle(store.orm, run, null);
      yield* store.orm.$client.afterCommit(
        Queue.offer(dryRun ? previewWake : wake, undefined).pipe(Effect.asVoid),
      );
      for (const c of cooldowns)
        yield* store.orm
          .insert(clocks)
          .values({ id: c.id, time: now + c.ms })
          .onConflictDoUpdate({ target: clocks.id, set: { time: now + c.ms } })
          .run();
    }
    yield* store.orm
      .insert(receipts)
      .values({ id: receiptId, created: now, runId })
      .run();
    yield* diagnose(
      item,
      input,
      limited ? "cooldown" : dryRun ? "preview" : "admitted",
      runId,
    );
    return runId;
  }, workflow);
  if (options.observeActions) {
    const { read, run } = options.observeActions;
    yield* run(
      Effect.suspend(() =>
        read((handler, input) => admit(handler, input)),
      ).pipe(
        Effect.flatMap((result) => {
          if ("gap" in result && result.gap) workerError = String(result.gap);
          return result.more ? Effect.yieldNow : Effect.sleep(100);
        }),
      ),
    ).pipe(
      forkLiveConsumer("Action observation", (message, _, error) => {
        workerError = error ? "Action observation: " + message : message;
      }),
    );
  }
  const ingest = (
    original: AutomationInput,
    allowedHueOwner?: (appId: string | undefined) => boolean,
  ) =>
    store.events.chatTransaction((chat) =>
      Effect.gen(function* () {
        const snapshot = yield* readAutomationCatalog(store.orm);
        const input = chat.annotate(
          original,
          snapshot.index.trackingFirstWords,
        );
        const current = snapshot.index
          .candidates(input)
          .filter(
            (row) =>
              input.source !== "hue" ||
              allowedHueOwner?.(options.actionOwner?.(row.json.definition.id)),
          )
          .map((row) => row.json);
        if (!current.length) return;
        const stored = yield* readConditionFields(
          store.orm,
          current.flatMap((item) =>
            item.definition.conditions.map((c) => c.field),
          ),
          store.events.conditionFields(),
        );
        const selection = selectSourceRangeInputs(
          current,
          input,
          stored,
          yield* readShowModes(store.orm),
        );
        for (const [id, reason] of selection.rejected) {
          if (reason !== "trigger")
            yield* recordAutomationAdmission(store.orm, id, input, reason);
        }
        for (const item of current) {
          if (
            !(yield* allowsStreamDeckInput(
              store.orm,
              input,
              item.definition.id,
            ))
          )
            continue;
          const match = selection.selected.get(item.definition.id);
          if (match) yield* admit(item, input, { kind: "trigger", match });
        }
      }),
    );
  // Deployment is explicit. Startup must never compile a draft into live work.
  yield* workflow(
    store.orm.transaction(() =>
      Effect.gen(function* () {
        const invalid = yield* store.orm
          .select({ id: definitions.id })
          .from(definitions)
          .where(
            and(
              sql`json_extract(${definitions.json}, '$.enabled') = 1`,
              isNull(definitions.deployed),
            ),
          )
          .limit(1)
          .get();
        if (invalid)
          throw err(
            `Automation ${invalid.id} has no deployed plan. Redeploy it from Studio.`,
          );
        yield* pruneHistory;
      }),
    ),
  );
  // Recovery never repeats an external operation with an unknown outcome.
  yield* workflow(
    store.orm.transaction(() =>
      Effect.gen(function* () {
        const unfinished = yield* store.orm
          .select()
          .from(runs)
          .where(eq(runs.status, "running"));
        for (const row of unfinished) {
          const run = (yield* getRun(row.id))!;
          yield* putRun({
            ...run,
            status: "interrupted",
            log: run.log.map((entry) =>
              entry.status === "running"
                ? {
                    ...entry,
                    scriptCalls: entry.scriptCalls?.map((call) =>
                      call.status === "pending"
                        ? { ...call, status: "unknown" as const }
                        : call,
                    ),
                    status: mayHaveExternalEffect(run.steps[entry.index])
                      ? ("unknown" as const)
                      : ("failed" as const),
                    message:
                      "Host stopped during execution; no automatic retry.",
                    finishedAt: Date.now(),
                  }
                : entry,
            ),
            finishedAt: Date.now(),
            updatedAt: Date.now(),
            error: run.log.some(
              (entry) =>
                entry.status === "running" &&
                mayHaveExternalEffect(run.steps[entry.index]),
            )
              ? "Host stopped during execution. External effects may have occurred; inspect before starting a new run."
              : "Host stopped during execution. Completed steps are retained; no automatic retry.",
          });
        }
      }),
    ),
  );
  const cancelInTransaction = (rootId: string) =>
    workflow(
      Effect.gen(function* () {
        const pending = [rootId];
        const visited = new Set<string>();
        while (pending.length) {
          const id = pending.pop()!;
          if (visited.has(id)) continue;
          visited.add(id);
          const run = yield* getRun(id);
          // A terminal child can age out of history after its parent is
          // cancelled in this transaction. Active descendants cannot.
          if (!run && id !== rootId) continue;
          if (!run) throw err("Run not found", 404);
          const call =
            run.checkpoint && "childRunId" in run.checkpoint
              ? run.checkpoint
              : undefined;
          if (
            (run.status === "waiting" || run.status === "running") &&
            call?.cancelChildren
          )
            pending.push(call.childRunId, ...(call.siblings ?? []));
          if (run.status === "queued" || run.status === "waiting")
            yield* putRun({
              ...run,
              status: "cancelled",
              checkpoint: null,
              log: run.log.map((entry) =>
                entry.status === "waiting"
                  ? {
                      ...entry,
                      status: "cancelled" as const,
                      finishedAt: Date.now(),
                      message:
                        run.checkpoint && "type" in run.checkpoint
                          ? "Signal wait cancelled"
                          : call?.cancelChildren
                            ? "Parent cancelled. Cancellation requested for queued children."
                            : "Parent cancelled; queued child remains independent",
                    }
                  : entry,
              ),
              finishedAt: Date.now(),
              cancelRequested: true,
              updatedAt: Date.now(),
            });
          else if (run.status === "running") {
            yield* putRun({
              ...run,
              cancelRequested: true,
              updatedAt: Date.now(),
            });
            // The enclosing owner may still roll back its receipt or savepoint.
            yield* store.orm.$client.afterCommit(
              Effect.gen(function* () {
                const signal = cancellations.get(id);
                if (signal) yield* Deferred.succeed(signal, undefined);
              }),
            );
          }
        }
        return { ok: true as const };
      }),
    );
  const cancel = (id: string) =>
    workflow(store.orm.transaction(() => cancelInTransaction(id)));
  const resolveTarget = (call: Selection) => {
    if (!options.resolveTarget) return Effect.fail(changedTarget());
    return options.resolveTarget(call);
  };
  const assertBoundAction = (
    call: NonNullable<AutomationRun["communityCall"]>,
  ) =>
    workflow(
      store.orm.transaction(() =>
        Effect.gen(function* () {
          const { target } = yield* resolveTarget(call);
          if (
            target.choice.value !== call.selection ||
            target.choice.type !== "action"
          )
            throw changedTarget();
        }),
      ),
    );
  const payoutWorker = yield* makePayoutWorker(
    store.orm,
    (id) => workflow(getRun(id)),
    (message) => {
      workerError = "Points payout: " + message;
    },
    options.assertCommunityReady,
  );
  const pointsActions = automationPoints(store, payoutWorker);
  const viewerWorker = yield* makeViewerWorker(
    store.orm,
    savedValues,
    (id) => workflow(getRun(id)),
    (message) => {
      workerError = "Viewer job: " + message;
    },
    options.assertCommunityReady,
  );
  // Resolve the slot under the same database transaction as admission or
  // timer override. A guest supplies no target ID or scheduling authority.
  const coreActions = automationCore(
    store,
    savedValues,
    options.communitySettings,
    options.communityRequest,
    options.removeMessage,
    options.appFile
      ? (op) =>
          options.appFile!(
            op,
            options.isolated ? undefined : processWatch.snapshot,
          )
      : undefined,
    (operation, parentId, identity) => {
      const active = Effect.gen(function* () {
        const parent = yield* getRun(parentId);
        if (
          !parent ||
          parent.dryRun ||
          parent.developerOperation ||
          parent.cancelRequested ||
          parent.status !== "running"
        )
          throw changedTarget();
        const call = {
          caller: parent.automationId,
          callerRevision: parent.revision,
          slot: operation.slot,
          appId: operation.appId,
        };
        const { target, slot, actionIds } = yield* resolveTarget(call);
        return { parent, call, slot, target, actionIds };
      });
      if (operation.type === "community-timer")
        return coreControls.execute(
          () =>
            workflow(
              Effect.gen(function* () {
                const { target } = yield* active;
                if (target.choice.type !== "timer") throw changedTarget();
                const selected = (yield* readAutomationCatalog(
                  store.orm,
                )).items.find((item) => item.definition.id === target.id);
                if (!selected || selected.revision !== target.choice.revision)
                  throw changedTarget();
                return {
                  type: "timer-state" as const,
                  actionId: target.id,
                  triggerId: target.triggerId,
                  expectedRevision:
                    selected.controlRevision ?? selected.revision,
                  state: operation.state,
                };
              }),
            ),
          parentId,
        );
      return workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            const { parent, call, target, slot, actionIds } = yield* active;
            validateParameters(slot, operation.parameters);
            const item = check(yield* get(target.id), target.choice.revision);
            const ancestry = [...(parent.ancestry ?? []), parent.automationId];
            const chain = [
              ...new Set([
                ...(parent.input.valueTriggerChain ?? []),
                ...ancestry,
              ]),
            ];
            if (
              ancestry.length >= 8 ||
              chain.length >= 64 ||
              chain.includes(target.id)
            )
              throw err("Selected action cycle or call depth limit reached");
            const request = hash("app:" + identity);
            if (operation.cooldown) {
              const prior = yield* store.orm
                .select({ runId: receipts.runId })
                .from(receipts)
                .where(
                  eq(
                    receipts.id,
                    admissionKey(
                      item.definition.id,
                      "app",
                      "manual",
                      request,
                      false,
                    ),
                  ),
                )
                .get();
              if (prior)
                return {
                  accepted: !!prior.runId,
                  runId: prior.runId ?? "",
                  limited: false,
                  pending: false,
                  remainingSeconds: 0,
                };
            }
            const gate = operation.cooldown
              ? yield* reviewAppCooldown(
                  store.orm,
                  operation.cooldown,
                  parent,
                  [operation.appId, operation.slot, ...[...actionIds].sort()],
                )
              : undefined;
            if (gate && (gate.result.limited || operation.cooldown?.checkOnly))
              return { accepted: false, runId: "", ...gate.result };
            // Only explicit arguments cross the boundary. No inherited chat role,
            // message authority, companion grant or owner confirmation.
            const runId = yield* admit(
              item,
              {
                id: request,
                type: "manual",
                source: "app",
                event: "manual",
                userId: "",
                fields: {},
                valueTriggerChain: chain,
              },
              {
                kind: "selected",
                parent: {
                  parentRunId: parent.id,
                  ancestry,
                  arguments: operation.parameters,
                  communityCall: { ...call, selection: target.choice.value },
                },
              },
            );
            if (gate) yield* gate.record(runId);
            return { accepted: !!runId, runId: runId ?? "", ...gate?.result };
          }),
        ),
      );
    },
    (op, parentId) =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            const run = yield* getRun(parentId);
            if (
              !run ||
              run.cancelRequested ||
              run.status !== "running" ||
              options.actionOwner?.(run.automationId) !== op.appId ||
              run.dryRun ||
              run.developerOperation ||
              !options.readView
            )
              throw new RequestError(
                "Only the active reader may use this view.",
                403,
              );
            return yield* options.readView(op);
          }),
        ),
      ),
    options.ownerMessages,
    options.snapshots,
    options.connector,
    viewerWorker,
  );
  // Child admission and the parent checkpoint/journal commit together. A retry
  // cannot create a second child, and a suspended parent holds no worker slot.
  const enqueue = (
    parent: AutomationRun,
    index: number,
    step: Extract<AutomationStep, { type: "enqueue" }>,
    context: AutomationContextSnapshot,
  ) =>
    workflow(
      store.orm.transaction(() =>
        Effect.gen(function* () {
          const latest = yield* getRun(parent.id);
          if (!latest || latest.status !== "running" || latest.cancelRequested)
            throw err("Parent run was cancelled before child admission");
          const dependency = parent.dependencies.find(
            (item) => item.definition.definition.id === step.automationId,
          );
          if (!dependency?.definition.enabled || !dependency.plan)
            throw err(
              "Queued action was not enabled when the parent was accepted",
            );
          const target = dependency.definition;
          const ancestry = [...(parent.ancestry ?? []), parent.automationId];
          const sourceId = parent.sources?.[index]?.automationId;
          if (sourceId && sourceId !== parent.automationId)
            ancestry.push(sourceId);
          if (ancestry.includes(step.automationId) || ancestry.length >= 8)
            throw err("Queued action cycle or call depth limit reached");
          const wait =
            step.completion.type === "wait" ? step.completion : undefined;
          const parallel = wait?.parallel;
          const children: string[] = [];
          const inputs = parallel
            ? parallel.values.map((value) => ({
                ...step.arguments,
                [parallel.argument]: value,
              }))
            : [step.arguments ?? {}];
          // One transaction admits the complete group or rolls it all back.
          // Stable branch ordinals keep receipts distinct for repeated values.
          for (const [ordinal, args] of inputs.entries()) {
            if (parallel && !Schema.is(AutomationRuntimeFieldsSchema)(args))
              throw err(
                "The parallel arguments exceed the action input limit.",
                422,
              );
            const childRunId = yield* admit(
              target,
              {
                ...parent.input,
                id: `call:${parent.id}:${index}:${ordinal}`,
              },
              {
                kind: "queued",
                parent: {
                  parentRunId: parent.id,
                  broadcastDependency: context.broadcastDependency,
                  communityCall: parent.communityCall,
                  ancestry,
                  arguments: args,
                },
                intent: {
                  definition: target,
                  input: parent.input,
                  plan: dependency.plan,
                  dependencies: parent.dependencies,
                  acceptedAt: Date.now(),
                },
              },
            );
            if (!childRunId) throw err("Queued action suppressed by cooldown");
            children.push(childRunId);
          }
          const [childRunId, ...siblings] = children;
          const now = Date.now();
          const entry = latest.log.find((entry) => entry.index === index)!;
          const waiting = step.completion.type === "wait";
          const checkpoint = waiting
            ? {
                index,
                childRunId,
                ...(siblings.length ? { siblings } : {}),
                ...(wait?.cancelChildren ? { cancelChildren: true } : {}),
                deadline:
                  now +
                  (step.completion.type === "wait"
                    ? step.completion.timeoutMs
                    : 0),
                context,
              }
            : null;
          const log = latest.log.map((log) =>
            log.index === index
              ? {
                  ...entry,
                  resolved: step,
                  output: siblings.length
                    ? { runIds: children }
                    : { runId: childRunId },
                  status: waiting
                    ? ("waiting" as const)
                    : ("complete" as const),
                  message: waiting
                    ? "Waiting for queued action"
                    : "Queued independently",
                  ...(waiting ? {} : { finishedAt: now }),
                }
              : log,
          );
          yield* putRun(
            checkpoint
              ? {
                  ...latest,
                  status: "waiting",
                  checkpoint,
                  log,
                  updatedAt: now,
                }
              : { ...latest, log, updatedAt: now },
          );
          return { childRunId, suspended: waiting };
        }),
      ),
    );
  const waitingReady = () => sql`(
    json_extract(${runs.progress}, '$.checkpoint.deadline') <= ${Date.now()}
    OR json_extract(${runs.progress}, '$.checkpoint.outcome') IS NOT NULL
    OR (
      EXISTS (SELECT 1 FROM automation_runs AS child
        WHERE child.id = json_extract(${runs.progress}, '$.checkpoint.childRunId')
        AND child.status IN ('completed','cancelled','failed','interrupted'))
      AND NOT EXISTS (
        SELECT 1 FROM json_each(${runs.progress}, '$.checkpoint.siblings') AS sibling
        JOIN automation_runs AS peer ON peer.id = sibling.value
        WHERE peer.status IN ('queued','running','waiting')
      )
    )
  )`;
  const execute = (run: AutomationRun) =>
    Effect.acquireUseRelease(
      Effect.sync(() => {
        const signal = Deferred.makeUnsafe<void>();
        cancellations.set(run.id, signal);
        return signal;
      }),
      (cancelSignal) =>
        executeAutomation(run, cancelSignal, {
          actions,
          calculationDraw: options.isolated
            ? options.calculationDraw
            : undefined,
          assertOwnerControlCurrent: owner.assertCurrent,
          authorizeCommand: options.authorizeCommand,
          whisper: options.whisper,
          assertCommunityReady: options.assertCommunityReady,
          assertBoundAction,
          executeScript,
          authorizeOperation: (authority) =>
            authorizeDeveloperOperation(store.orm, authority),
          quoteActions,
          savedValues,
          coreControls,
          coreActions,
          pointsActions,
          elgato: options.isolated ? "isolated" : elgato,
          coreDesktop: options.isolated ? "isolated" : coreDesktop,
          runStore,
          enqueue,
          cancelChildren: (ids) =>
            workflow(
              store.orm.transaction(() =>
                Effect.forEach(ids, cancelInTransaction, { discard: true }),
              ),
            ),
          signal: namedSignal,
        }),
      () =>
        Effect.sync(() => {
          cancellations.delete(run.id);
        }),
    );
  const claim = (preview: boolean) =>
    workflow(
      store.orm.transaction(() =>
        Effect.gen(function* () {
          const mode = sql`json_extract(${runs.json}, '$.dryRun') = ${preview ? 1 : 0}`;
          const forced = sql`EXISTS (SELECT 1 FROM automation_core_queue_order AS scheduling WHERE scheduling.run_id = ${runs.id} AND scheduling.forced = 1)`;
          const settings = yield* store.orm.select().from(queues);
          const running = yield* store.orm
            .select({ queue: runs.queue, n: count() })
            .from(runs)
            .where(
              and(
                eq(runs.status, "running"),
                mode,
                sql`coalesce(json_extract(${runs.json}, '$.bypassQueue'),0) = 0`,
              ),
            )
            .groupBy(runs.queue);
          const blocked = preview
            ? []
            : [
                ...new Set([
                  ...settings.filter((q) => q.json.paused).map((q) => q.name),
                  ...running
                    .filter(
                      (q) =>
                        q.n >=
                        (settings.find((s) => s.name === q.queue)?.json
                          .concurrency ?? 1),
                    )
                    .map((q) => q.queue),
                ]),
              ];
          const row = yield* store.orm
            .select()
            .from(runs)
            .where(
              and(
                or(
                  eq(runs.status, "queued"),
                  and(eq(runs.status, "waiting"), waitingReady()),
                ),
                mode,
                !preview && settings.some((q) => q.json.paused)
                  ? or(
                      forced,
                      notInArray(
                        runs.queue,
                        settings
                          .filter((q) => q.json.paused)
                          .map((q) => q.name),
                      ),
                    )
                  : undefined,
                blocked.length
                  ? or(
                      forced,
                      sql`json_extract(${runs.json}, '$.bypassQueue') = 1`,
                      notInArray(runs.queue, blocked),
                    )
                  : undefined,
              ),
            )
            .orderBy(...nextAutomationRunOrder())
            .limit(1)
            .get();
          if (!row) return null;
          yield* store.orm
            .delete(coreQueueOrder)
            .where(eq(coreQueueOrder.runId, row.id));
          const run: AutomationRun = {
            ...row.json,
            ...row.progress,
            status: "running",
            startedAt: row.progress.startedAt ?? Date.now(),
            updatedAt: Date.now(),
          };
          yield* putRun(run);
          return (yield* getRun(run.id))!;
        }),
      ),
    );
  // A saturated queue can only drain after activation. Retain one unadmitted
  // start event for this host and retry it in FIFO order as slots free up.
  let pendingStart: AutomationInput | undefined;
  const stageStart = (input: AutomationInput) =>
    workflow(
      store.orm.transaction(() =>
        stageAutomationInputs(store.orm, [input]).pipe(
          Effect.tap(() =>
            store.orm.$client.afterCommit(
              Effect.sync(() => {
                pendingStart = undefined;
              }),
            ),
          ),
        ),
      ),
    ).pipe(
      Effect.catchIf(
        (error) => error instanceof AutomationIntakeFull,
        () =>
          Effect.sync(() => {
            pendingStart = input;
          }),
      ),
    );
  const hostStarted = Effect.suspend(() =>
    stageStart({
      id: `started:${randomUUID()}`,
      type: "event",
      source: "core",
      event: "started",
      userId: "",
      fields: { startedAt: new Date().toISOString() },
    }),
  );
  yield* onAutomationIntake(store.orm, notifyIntake);
  yield* forkDurableConsumer(
    "Automation intake",
    intakeWake,
    workflow(
      store.orm.transaction(() =>
        Effect.gen(function* () {
          const next = yield* store.orm
            .select()
            .from(eventIntents)
            .orderBy(asc(eventIntents.sequence))
            .limit(1)
            .get();
          if (!next) {
            intakeError =
              pendingStart && (yield* stageStart(pendingStart)) === undefined
                ? "Startup actions exceed the event intake limit."
                : null;
            return false;
          }
          const { definition, input } = next.payload;
          yield* admit(definition, input, {
            kind: "accepted",
            intent: next.payload,
          });
          yield* store.orm
            .delete(eventIntents)
            .where(eq(eventIntents.sequence, next.sequence))
            .run();
          if (pendingStart) yield* stageStart(pendingStart);
          intakeError = null;
          return true;
        }),
      ),
    ),
    (message, _, error) => {
      intakeError =
        error instanceof RequestError && error.status === 503
          ? "They will resume automatically when capacity is available."
          : message;
    },
  );
  // Fixed worker pool bounds all queues together; persisted rows are the work queue.
  for (let i = 0; i < 10; i++) {
    const preview = i >= 8;
    yield* forkDurableConsumer(
      "Automation worker",
      preview ? previewWake : wake,
      Effect.gen(function* () {
        const run = yield* claim(preview);
        if (!run) return false;
        yield* execute(run);
        return true;
      }),
      (message) => {
        workerError = message;
      },
    );
  }
  let lastMaintenance = 0;
  const timerTransaction = store.events.chatTransaction((chat) =>
    Effect.gen(function* () {
      const list = yield* all();
      chat.retainTimers(
        new Set(
          list.flatMap((item) =>
            item.enabled
              ? item.definition.triggers.flatMap((trigger) =>
                  trigger.type === "timer" && trigger.enabled !== false
                    ? [timerClockId(item.definition.id, trigger)]
                    : [],
                )
              : [],
          ),
        ),
      );
      const now = Date.now();

      for (const item of list) {
        if (!item.enabled) continue;
        for (const trigger of item.definition.triggers) {
          if (trigger.enabled === false) continue;
          if (trigger.type === "cron") {
            const minute = Math.floor(now / 60000);
            const id = timerClockId(item.definition.id, trigger);
            const last = yield* store.orm
              .select()
              .from(clocks)
              .where(eq(clocks.id, id))
              .get();
            if (last && last.time >= minute) continue;
            const { cursor, due, expired } = cronWindow(
              trigger,
              last?.time,
              now,
              chat.live,
            );
            yield* store.orm
              .insert(clocks)
              .values({ id, time: cursor })
              .onConflictDoUpdate({ target: clocks.id, set: { time: cursor } });
            if (expired)
              yield* diagnose(
                item,
                {
                  id:
                    item.revision +
                    ":" +
                    publishedTriggerId(trigger) +
                    ":" +
                    minute,
                  type: "timer",
                  source: "timer",
                  event: "cron",
                  userId: "",
                  fields: { triggerId: publishedTriggerId(trigger) },
                },
                "cron-expired-minutes:" + expired,
              );
            for (const at of due) {
              const runId = yield* admit(item, {
                id:
                  item.revision +
                  ":" +
                  publishedTriggerId(trigger) +
                  ":" +
                  Math.floor(at / 60000),
                type: "timer",
                source: "timer",
                event: "cron",
                userId: "",
                fields: {
                  triggerId: publishedTriggerId(trigger),
                  expression: trigger.expression,
                  timezone: trigger.timezone,
                  triggeredAt: new Date(at).toISOString(),
                },
              });
              yield* appendScheduleFired(store.orm, now, {
                actionId: item.definition.id,
                revision: item.revision,
                triggerId: publishedTriggerId(trigger),
                kind: "cron",
                scheduledAt: at,
                runId,
              });
            }
            continue;
          }
          if (trigger.type !== "timer") continue;
          const id = timerClockId(item.definition.id, trigger);
          const last = yield* store.orm
            .select()
            .from(clocks)
            .where(eq(clocks.id, id))
            .get();
          if (last?.time === -1 && trigger.once) continue;
          let next =
            trigger.maxSeconds === undefined
              ? undefined
              : yield* store.orm
                  .select()
                  .from(clocks)
                  .where(eq(clocks.id, `next:${id}`))
                  .get();
          if (trigger.maxSeconds !== undefined && !next) {
            next = {
              id: `next:${id}`,
              time:
                (last?.time ?? now) +
                (trigger.seconds +
                  Math.random() * (trigger.maxSeconds - trigger.seconds)) *
                  1000,
            };
            yield* store.orm
              .insert(clocks)
              .values(next)
              .onConflictDoUpdate({
                target: clocks.id,
                set: { time: next.time },
              })
              .run();
          }
          const due =
            !last && trigger.first === "immediate"
              ? true
              : next
                ? now >= next.time
                : !last || now - last.time >= trigger.seconds * 1000;
          const counterKey = id;
          const baseline = chat.baseline(counterKey) ?? chat.messages;
          if (chat.baseline(counterKey) === undefined)
            chat.consume(counterKey, chat.messages);
          const gate =
            trigger.liveOnly && chat.live !== true
              ? chat.live === undefined
                ? "timer-live-unknown"
                : "timer-offline"
              : chat.messages - baseline < (trigger.minMessages ?? 0)
                ? "timer-messages"
                : "eligible";
          if (due && chat.gate(counterKey, gate) && gate !== "eligible")
            yield* diagnose(
              item,
              {
                id: `${item.revision}:${publishedTriggerId(trigger)}:${last?.time ?? "initial"}`,
                type: "timer",
                source: "timer",
                event: "timer",
                userId: "",
                fields: { triggerId: publishedTriggerId(trigger) },
              },
              gate === "timer-messages"
                ? `${gate}:${chat.messages - baseline}/${trigger.minMessages ?? 0}`
                : gate,
            );
          if (due && gate === "eligible") {
            const fire = !!last || trigger.first === "immediate";
            if (fire) {
              const runId = yield* admit(item, {
                id: `${item.revision}:${publishedTriggerId(trigger)}:${last?.time ?? "initial"}`,
                type: "timer",
                source: "timer",
                event: "timer",
                userId: "",
                fields: { triggerId: publishedTriggerId(trigger) },
              });
              yield* appendScheduleFired(store.orm, now, {
                actionId: item.definition.id,
                revision: item.revision,
                triggerId: publishedTriggerId(trigger),
                kind: "timer",
                scheduledAt:
                  next?.time ??
                  (last ? last.time + trigger.seconds * 1000 : now),
                runId,
              });
            }
            yield* store.orm
              .insert(clocks)
              .values({ id, time: trigger.once && fire ? -1 : now })
              .onConflictDoUpdate({
                target: clocks.id,
                set: { time: trigger.once && fire ? -1 : now },
              })
              .run();
            if (next)
              yield* store.orm
                .update(clocks)
                .set({
                  time:
                    now +
                    (trigger.seconds +
                      Math.random() * (trigger.maxSeconds! - trigger.seconds)) *
                      1000,
                })
                .where(eq(clocks.id, next.id))
                .run();
            chat.consume(`${item.revision}:${id}`, chat.messages);
          }
        }
      }
    }),
  );
  const maintain = workflow(
    store.orm.transaction(() =>
      Effect.gen(function* () {
        const now = Date.now();
        yield* store.orm
          .delete(receipts)
          .where(lt(receipts.created, now - 30 * 86400000))
          .run();
        yield* pruneHistory;
        yield* store.orm
          .delete(clocks)
          .where(
            or(
              and(
                lt(clocks.time, now),
                sql`(${clocks.id} LIKE 'cooldown:%' OR ${clocks.id} LIKE 'user:%')`,
              ),
              expiredAppCooldowns(now),
            ),
          )
          .run();
      }),
    ),
  );
  const tick = workflow(
    Effect.gen(function* () {
      if (Date.now() - lastMaintenance >= 60000) {
        yield* maintain;
        lastMaintenance = Date.now();
      }
      yield* coreActions.tick(Date.now()).pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            workerError = `Scheduled jobs: ${String(error)}`;
          }),
        ),
      );
      yield* store.events.observeChatSession;
      for (const [provider, owner] of [
        ["Kick", presence],
        ["Twitch", twitchPresence],
        ["YouTube", youtubePresence],
      ] as const) {
        if (owner)
          yield* owner.tick.pipe(
            Effect.catch((error) =>
              Effect.sync(() => {
                workerError = `${provider} presence: ${String(error)}`;
              }),
            ),
          );
      }
      const readyWait = yield* store.orm
        .select({ id: runs.id })
        .from(runs)
        .where(and(eq(runs.status, "waiting"), waitingReady()))
        .limit(1);
      if (readyWait.length) yield* signal;
      const candidates = (yield* all()).some(
        (item) =>
          item.enabled &&
          item.definition.triggers.some(
            (trigger) =>
              trigger.enabled !== false &&
              (trigger.type === "timer" || trigger.type === "cron"),
          ),
      );
      if (!candidates) return;
      yield* timerTransaction;
    }),
  );
  // Timer clock rows must persist across restarts; cleanup only expiring cooldown keys below.
  yield* Effect.forever(
    Effect.sleep("1 second").pipe(
      Effect.andThen(tick),
      Effect.catch((error) =>
        Effect.sync(() => {
          workerError = String(error);
        }),
      ),
    ),
  ).pipe(
    forkLiveConsumer("Automation clock", (message) => {
      workerError = message;
    }),
  );
  // Queries for lists never deserialize pinned plans, trigger payloads or traces.
  const handlers: Omit<
    EffectApiHandlersFor<"/api/automations/">,
    | "/api/automations/first-words/history"
    | "/api/automations/first-words/rule"
    | "/api/automations/first-words/reset"
    | "/api/automations/first-words/forget"
    | "/api/automations/catalog"
    | "/api/automations/deploy"
    | "/api/automations/deployment"
  > = {
    "/api/automations/live": () =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            const catalog = yield* all();
            const actions = catalog
              .filter(({ definition }) =>
                canRunManuallyWithoutArguments(definition),
              )
              .map(({ definition, enabled, revision }) => ({
                id: definition.id,
                name: definition.name,
                revision,
                enabled,
              }));
            const definitionQueues = catalog.map(({ definition }) => ({
              name: definition.queue,
            }));
            const settings = yield* store.orm.select().from(queues);
            const counts = yield* store.orm
              .select({
                queue: runs.queue,
                status: runs.status,
                n: count(),
                oldest: sql<number>`min(${runs.created})`.mapWith(Number),
              })
              .from(runs)
              .where(
                and(
                  inArray(runs.status, active),
                  sql`json_extract(${runs.json}, '$.dryRun') = 0`,
                ),
              )
              .groupBy(runs.queue, runs.status);
            const stagedQueues = yield* intakeQueues;
            const names = new Set([
              ...stagedQueues.map((q) => q.name),
              "default",
              ...definitionQueues.map((q) => q.name),
              ...settings.map((q) => q.name),
              ...counts.map((q) => q.queue),
            ]);
            const recent = yield* store.orm
              .select({ status: runs.status })
              .from(runs)
              .where(
                and(
                  inArray(runs.status, terminal),
                  sql`json_extract(${runs.json}, '$.dryRun') = 0`,
                ),
              )
              .orderBy(desc(runs.created), desc(runs.id))
              .limit(100);
            return {
              actions,
              queues: [...names].map((name) => {
                const pending = counts.find(
                  (q) => q.queue === name && q.status === "queued",
                );
                return {
                  ...(settings.find((q) => q.name === name)?.json ?? {
                    ...defaultQueue,
                    name,
                  }),
                  pending:
                    (pending?.n ?? 0) +
                    (stagedQueues.find((q) => q.name === name)?.pending ?? 0),
                  waiting:
                    counts.find(
                      (q) => q.queue === name && q.status === "waiting",
                    )?.n ?? 0,
                  running:
                    counts.find(
                      (q) => q.queue === name && q.status === "running",
                    )?.n ?? 0,
                  oldestQueuedAt:
                    pending?.oldest ??
                    stagedQueues.find((q) => q.name === name)?.oldest ??
                    null,
                };
              }),
              failureCount: recent.filter(
                (r) => r.status === "failed" || r.status === "interrupted",
              ).length,
              showModes: yield* readShowModes(store.orm),
              intake: yield* intakeStatus,
              error: actionError(),
            };
          }),
        ),
      ),
    "/api/automations/list": () =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            const items = yield* all();
            const storedQueues = yield* store.orm.select().from(queues);
            const stagedQueues = yield* intakeQueues;
            const names = new Set([
              ...stagedQueues.map((q) => q.name),
              "default",
              ...items.map((i) => i.definition.queue),
              ...storedQueues.map((q) => q.name),
            ]);
            const activeRows = yield* store.orm
              .select(summaryColumns)
              .from(runs)
              .where(inArray(runs.status, active))
              .orderBy(asc(runs.created), sql`rowid`);
            for (const row of activeRows) names.add(row.queue);
            const queueViews = [...names].map((name) => {
              const setting = storedQueues.find((q) => q.name === name)
                ?.json ?? {
                ...defaultQueue,
                name,
              };
              const pending = activeRows.filter(
                (r) => r.queue === name && !r.dryRun && r.status === "queued",
              );
              return {
                ...setting,
                pending:
                  pending.length +
                  (stagedQueues.find((q) => q.name === name)?.pending ?? 0),
                waiting: activeRows.filter(
                  (r) =>
                    r.queue === name && !r.dryRun && r.status === "waiting",
                ).length,
                running: activeRows.filter(
                  (r) =>
                    r.queue === name && !r.dryRun && r.status === "running",
                ).length,
                oldestQueuedAt:
                  pending[0]?.createdAt ??
                  stagedQueues.find((q) => q.name === name)?.oldest ??
                  null,
              };
            });
            const history = yield* historyPage();
            const runningCount = activeRows.filter(
              (r) => r.status === "running" && !r.dryRun,
            ).length;
            return {
              definitions: items,
              queues: queueViews,
              historyCursor: history.next,
              runs: [
                ...activeRows.map((row) => {
                  const run = summarize(row);
                  const q = queueViews.find((q) => q.name === run.queue)!;
                  return {
                    ...run,
                    ...(run.status === "waiting"
                      ? {
                          waiting:
                            row.waitingType === "signal"
                              ? ("signal" as const)
                              : ("child" as const),
                        }
                      : {}),
                    ...(run.status === "queued"
                      ? {
                          waiting: run.dryRun
                            ? activeRows.filter(
                                (r) => r.status === "running" && r.dryRun,
                              ).length >= 2
                              ? ("workers-busy" as const)
                              : ("ready" as const)
                            : q.paused
                              ? ("paused" as const)
                              : !row.bypassQueue &&
                                  activeRows.filter(
                                    (r) =>
                                      r.queue === run.queue &&
                                      r.status === "running" &&
                                      !r.dryRun &&
                                      !r.bypassQueue,
                                  ).length >= q.concurrency
                                ? ("queue-busy" as const)
                                : runningCount >= 8
                                  ? ("workers-busy" as const)
                                  : ("ready" as const),
                        }
                      : {}),
                  };
                }),
                ...history.runs,
              ],
              valueReferences: yield* savedValues.references(),
              values: yield* store.orm
                .select()
                .from(values)
                .where(eq(values.scope, "global"))
                .limit(64),
              showModes: yield* readShowModes(store.orm),
              intake: yield* intakeStatus,
              error: actionError(),
            };
          }),
        ),
      ),
    "/api/automations/inspect": ({ id }) =>
      workflow(
        Effect.gen(function* () {
          const run = yield* getRun(id);
          if (!run) throw err("Run not found or no longer retained", 404);
          return run;
        }),
      ),
    "/api/automations/history": ({ before }) => workflow(historyPage(before)),
    "/api/automations/queue-control": (input) =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            const requested =
              input.type === "pause-all" ? input.queues : [input.queue];
            const known = new Set([
              ...(yield* intakeQueues).map((q) => q.name),
              "default",
              ...(yield* all()).map((d) => d.definition.queue),
              ...(yield* store.orm.select().from(queues)).map((q) => q.name),
              ...(yield* store.orm
                .select()
                .from(runs)
                .where(inArray(runs.status, active))).map((r) => r.queue),
            ]);
            if (
              new Set(requested.map((q) => q.name)).size !== requested.length ||
              requested.some((q) => !known.has(q.name)) ||
              (input.type === "pause-all" && requested.length !== known.size)
            )
              throw err("Queues changed. Refresh first.");
            for (const q of requested) {
              const previous = yield* queueFor(q.name);
              if (previous.revision !== q.revision)
                throw err("Queue changed. Refresh first.");
            }
            if (input.type === "cancel-pending")
              return yield* coreControls.clearPending(input.queue.name);
            const configured = yield* store.orm.select().from(queues);
            if (
              new Set([
                ...configured.map((q) => q.name),
                ...requested.map((q) => q.name),
              ]).size > automationHostCatalogLimits.queues
            )
              throw err(
                `Use at most ${automationHostCatalogLimits.queues} queues`,
              );
            for (const q of requested) {
              const previous = yield* queueFor(q.name);
              const next = {
                ...previous,
                paused: true,
                revision: previous.revision + 1,
              };
              yield* store.orm
                .insert(queues)
                .values({ name: q.name, json: next })
                .onConflictDoUpdate({
                  target: queues.name,
                  set: { json: next },
                })
                .run();
            }
            return { affected: requested.length };
          }),
        ),
      ),
    "/api/automations/show-modes": () =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            return {
              state: yield* readShowModes(store.orm),
              actions: (yield* all()).map((item) => ({
                id: item.definition.id,
                name: item.definition.name,
                group: item.definition.group ?? "",
              })),
            };
          }),
        ),
      ),
    "/api/automations/show-modes/change": (input) =>
      saveShowModeChange(store.orm, input),
    "/api/automations/quotes/list": ({ cursor, search }) =>
      quoteActions.list(cursor, search),
    "/api/automations/quotes/save": (input) => quoteActions.save(input),
    "/api/automations/quotes/remove": ({ id, expectedRevision }) =>
      quoteActions
        .remove(id, expectedRevision)
        .pipe(Effect.as({ removed: true })),
    ...savedValues.handlers,
    "/api/automations/script/check": ({ source }) =>
      Effect.sync(() => {
        try {
          compileScript(source);
          return { ok: true, error: null };
        } catch (error) {
          return {
            ok: false,
            error: error instanceof Error ? error.message : "Invalid script",
          };
        }
      }),
    "/api/automations/diagnostics": () =>
      workflow(
        store.orm
          .select()
          .from(admissions)
          .orderBy(desc(admissions.at), sql`rowid DESC`)
          .limit(200)
          .pipe(Effect.map((entries) => ({ entries }))),
      ),
    "/api/automations/simulate": ({ id, input }) =>
      workflow(
        Effect.gen(function* () {
          const item = yield* get(id);
          if (!item) throw err("Automation not found", 404);
          const match = matchAutomationInput(
            item.definition,
            input,
            yield* readConditionFields(
              store.orm,
              item.definition.conditions.map((c) => c.field),
              store.events.conditionFields(),
            ),
            "simulate",
          );
          return {
            matches: match.matched,
            reason: match.matched
              ? item.enabled
                ? "matched"
                : "matched-disabled"
              : match.reason,
            fields: match.matched ? match.input.fields : input.fields,
            triggerIndex: match.matched ? match.triggerIndex : null,
          };
        }),
      ),
    "/api/automations/run-receipt": ({ id, requestId, dryRun }) =>
      workflow(
        Effect.gen(function* () {
          const receiptId = hash(
            JSON.stringify([id, "manual", "manual", requestId, dryRun]),
          );
          const receipt = yield* store.orm
            .select()
            .from(receipts)
            .where(eq(receipts.id, receiptId))
            .get();
          return receipt
            ? { status: "accepted" as const, runId: receipt.runId }
            : { status: "missing" as const };
        }),
      ),
    ...retainedCollections(store.orm),
    "/api/automations/reservations": pointsActions.pending,
    "/api/automations/reservations/settle": pointsActions.settleReviewed,
    "/api/automations/youtube-chapters/review": chapterReviews.prepare,
    "/api/automations/youtube-chapters/publish": chapterReviews.publish,
    "/api/automations/control-options": (target) =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            if (options.assertCommunityReady)
              yield* options.assertCommunityReady([target.id]);
            return yield* owner.options(target);
          }),
        ),
      ),
    "/api/automations/run": ({
      id,
      requestId,
      expectedRevision,
      dryRun,
      fields,
      arguments: args,
      ownerControl,
    }) =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            const item = check(yield* get(id), expectedRevision);
            if (ownerControl && (dryRun || args))
              throw err(
                "Owner controls accept only their declared fields",
                422,
              );
            if (!dryRun && !item.enabled)
              throw err("Enable this automation before running it");
            if (!requestId || requestId.length > 100)
              throw err("Use a stable request ID", 400);
            return {
              runId: yield* admit(
                item,
                {
                  id: requestId,
                  type: "manual",
                  source: "manual",
                  event: "manual",
                  userId:
                    dryRun && typeof fields.userId === "string"
                      ? fields.userId.slice(0, 200)
                      : "",
                  fields,
                },
                ownerControl
                  ? { kind: "owner", target: ownerControl, fields }
                  : dryRun
                    ? { kind: "preview", arguments: args }
                    : { kind: "manual", arguments: args },
              ),
            };
          }),
        ),
      ),
    "/api/automations/preview": ({
      id,
      requestId,
      definitions,
      fields,
      arguments: args,
    }) =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            if (!requestId || requestId.length > 100)
              throw err("Use a stable request ID", 400);
            const catalog = definitions.map((draft) => ({
              ...draft,
              enabled: false,
            }));
            const item = catalog.find(
              (candidate) => candidate.definition.id === id,
            );
            if (!item) throw err("Preview action not found", 404);
            if (
              new Set(catalog.map((candidate) => candidate.definition.id))
                .size !== catalog.length
            )
              throw err("Duplicate automation IDs in preview", 400);
            return {
              runId: yield* admit(
                item,
                {
                  id: requestId,
                  type: "manual",
                  source: "draft-preview",
                  event: "manual",
                  userId:
                    typeof fields.userId === "string"
                      ? fields.userId.slice(0, 200)
                      : "",
                  fields,
                },
                { kind: "preview", catalog, arguments: args },
              ),
            };
          }),
        ),
      ),
    "/api/automations/cancel": ({ id }) => cancel(id),
    "/api/automations/queue": (input) =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            const previous = yield* queueFor(input.name);
            if (previous.revision !== input.revision)
              throw err("Queue changed. Refresh first.");
            const list = yield* store.orm.select().from(queues);
            if (
              !list.some((q) => q.name === input.name) &&
              list.length >= automationHostCatalogLimits.queues
            )
              throw err(
                `Use at most ${automationHostCatalogLimits.queues} queues`,
              );
            const next = { ...input, revision: previous.revision + 1 };
            yield* store.orm
              .insert(queues)
              .values({ name: input.name, json: next })
              .onConflictDoUpdate({ target: queues.name, set: { json: next } })
              .run();
            yield* store.orm.$client.afterCommit(signal);
            return next;
          }),
        ),
      ),
  };
  /** Caller owns the SQL transaction, including authorization and any public receipt. */
  const invokeInTransaction = (
    input: {
      id: string;
      requestId: string;
      fields: AutomationFields;
      arguments?: AutomationRuntimeFields;
      companion?: AutomationInput["companion"];
    },
    authorize: Workflow<string>,
  ) =>
    workflow(
      Effect.gen(function* () {
        const source = yield* authorize;
        const item = yield* get(input.id);
        if (
          !item?.enabled ||
          !item.definition.triggers.some(isCallableManualTrigger)
        )
          throw err("Choose an enabled action with a manual trigger", 403);
        return {
          runId: yield* admit(
            item,
            {
              id: input.requestId,
              type: "manual",
              source,
              event: "manual",
              userId: "",
              fields: input.fields,
              ...(input.companion ? { companion: input.companion } : {}),
            },
            {
              kind: input.companion ? "companion" : "manual",
              arguments: input.arguments,
            },
          ),
        };
      }),
    );
  const invoke = (
    input: Parameters<typeof invokeInTransaction>[0],
    authorize: Workflow<string>,
  ) =>
    workflow(
      store.orm.transaction(() => invokeInTransaction(input, authorize)),
    );
  return {
    hostStarted,
    readDefinition: (id: string) => workflow(get(id)),
    eventDemand: (event: string, accountId: string) =>
      workflow(
        Effect.gen(function* () {
          const snapshot = yield* prefilterCatalog;
          return snapshot.index
            .candidates({
              id: "demand",
              type: "event",
              source: "twitch",
              event,
              userId: "",
              fields: {},
            })
            .some(
              ({ json: item }) =>
                item.enabled &&
                item.definition.triggers.some(
                  (trigger) =>
                    trigger.type === "event" &&
                    (!trigger.source || trigger.source === "twitch") &&
                    trigger.event === event &&
                    (!trigger.accountId || trigger.accountId === accountId),
                ),
            );
        }),
      ),
    elgato,
    coreDesktop,
    handlers,
    ingest,
    invoke,
    invokeInTransaction,
    cancelInTransaction,
    runStatus: runStore.status,
    values: savedValues,
    invokeOperationInTransaction: (input: {
      step: AutomationStep;
      requestId: string;
      authority: NonNullable<AutomationRun["developerOperation"]>;
    }) =>
      workflow(
        Effect.gen(function* () {
          yield* authorizeDeveloperOperation(store.orm, input.authority);
          const definition = {
            ...newAutomation(
              `developer-operation:${input.authority.principal}`,
            ),
            name: input.authority.operation,
            steps: [input.step],
          };
          return {
            runId: yield* admit(
              { definition, revision: 1, enabled: true },
              {
                id: input.requestId,
                type: "manual",
                source: `developer:${input.authority.principal}`,
                event: "manual",
                userId: "",
                fields: {},
              },
              {
                kind: "operation",
                step: input.step,
                authority: input.authority,
              },
            ),
          };
        }),
      ),
    reportIntakeError: (message: string) => {
      workerError = message.slice(0, 2000);
    },
  };
});
