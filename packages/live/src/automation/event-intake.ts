import { appendDeveloperSourceEvents } from "../developer/source-events.ts";
import { allowsStreamDeckInput } from "./stream-deck-authorization.ts";
import { readAutomationCatalog } from "./catalog-reader.ts";
import { selectSourceRangeInputs } from "./source-range.ts";
import type { ChatAdmission } from "./chat-admission.ts";
import { readConditionFields } from "./condition-fields.ts";
import { readShowModes } from "./show-modes.ts";
import { recordAutomationAdmission } from "./admission-diagnostics.ts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { count, sql } from "drizzle-orm";
import {
  AutomationInputSchema,
  type Activity,
  type AutomationInput,
  type AutomationRuntimeFields,
} from "@stream3/contracts";
import { automationEventIntents } from "../event-schema.ts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { commitTopic } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { pinQueuedDependencies } from "./dependencies.ts";
import { activityInput } from "./input.ts";
import { prepareSourceAdmission } from "./source-admission.ts";

export const eventIntakeLimits = { intents: 4096, bytes: 32 * 1024 * 1024 };
export class AutomationIntakeFull extends RequestError {
  constructor() {
    super(
      "Durable automation event intake is full; retry after it drains",
      503,
    );
  }
}

// Only the wakeup is transient. The worker reads its backlog from SQLite on
// startup and after each wake, including work staged by other service scopes.
const intake = commitTopic<void>("automation.intake");
export const onAutomationIntake = intake.listen;

/** Called inside the event transaction. Accepted plans survive editing, disabling,
 * restart and automation saturation; no external work executes at intake. */
export const stageAutomationInputs = Effect.fn(function* (
  orm: EffectSQLiteNodeDatabase,
  inputs: readonly AutomationInput[],
  current: AutomationRuntimeFields = {},
  chat?: ChatAdmission,
  observeFirstWords?: (
    input: AutomationInput,
  ) => Effect.Effect<boolean, unknown>,
  shared?: AutomationRuntimeFields,
  chatAccountId?: string,
) {
  if (!inputs.length) return 0;
  yield* appendDeveloperSourceEvents(orm, inputs, shared);
  const { rows: catalog, index } = yield* readAutomationCatalog(orm);
  const tracking = index.trackingFirstWords || !!chatAccountId;
  const prepared = inputs.map((input) =>
    chat ? chat.annotate(input, tracking, chatAccountId) : input,
  );
  if (chat?.live && observeFirstWords) {
    for (let i = 0; i < prepared.length; i++) {
      const input = prepared[i]!;
      if (input.type === "chat" && index.untilReset.has(input.source)) {
        const first = yield* observeFirstWords(input);
        prepared[i] = {
          ...input,
          fields: { ...input.fields, firstWordsUntilReset: first },
        };
      }
    }
  }
  // The authenticated journal owns the session roster and its transaction.
  // A matching local chat trigger is not required for a controller subscription.
  if (chatAccountId) {
    const signals: AutomationInput[] = [];
    for (const input of prepared) {
      if (
        input.type !== "chat" ||
        input.fields.firstMessage !== true ||
        !input.userId ||
        typeof input.fields.channel_id !== "string" ||
        typeof input.fields.message_id !== "string" ||
        !input.fields.message_id
      )
        continue;
      signals.push({
        type: "event",
        id: input.id,
        source: input.source,
        event: `stream3.${input.source}.first_message`,
        userId: input.userId,
        fields: {
          account_id: chatAccountId,
          channel_id: input.fields.channel_id,
          user_id: input.userId,
          message_id: input.fields.message_id,
          ...(input.broadcastId ? { broadcast_id: input.broadcastId } : {}),
        },
      });
    }
    if (signals.length) {
      yield* appendDeveloperSourceEvents(orm, signals);
      prepared.push(...signals);
    }
  }
  const candidates = [
    ...new Set(prepared.flatMap((input) => index.candidates(input))),
  ];
  if (!candidates.length) return 0;
  const conditionFields = yield* readConditionFields(
    orm,
    candidates.flatMap((row) =>
      row.json.definition.conditions.map((c) => c.field),
    ),
    current,
  );
  const showModes = yield* readShowModes(orm);
  const usage = yield* orm
    .select({
      n: count(),
      bytes:
        sql<number>`coalesce(sum(${automationEventIntents.bytes}),0)`.mapWith(
          Number,
        ),
    })
    .from(automationEventIntents)
    .get();
  let bytes = usage?.bytes ?? 0;
  const pending: (typeof automationEventIntents.$inferInsert)[] = [];
  for (const original of prepared) {
    const routed = index.candidates(original);
    if (!routed.length) continue;
    const admission = yield* prepareSourceAdmission(orm, original);
    const enriched = admission.input;
    const selection = selectSourceRangeInputs(
      routed.map((row) => row.json),
      enriched,
      conditionFields,
      showModes,
    );
    for (const [id, reason] of selection.rejected) {
      if (reason === "source-range" || reason === "show-mode")
        yield* recordAutomationAdmission(orm, id, original, reason);
    }
    for (const row of routed) {
      const match = selection.selected.get(row.json.definition.id);
      if (!match) continue;
      if (
        !(yield* allowsStreamDeckInput(orm, original, row.json.definition.id))
      )
        continue;
      if (admission.type === "rejected") {
        yield* recordAutomationAdmission(
          orm,
          row.json.definition.id,
          enriched,
          admission.reason,
        );
        continue;
      }
      const input = match.input;
      if (!Schema.is(AutomationInputSchema)(input))
        throw new RequestError(
          "Automation event exceeds supported input limits",
          422,
        );
      if (!row.deployed)
        throw new RequestError("Enabled automation has no deployed plan", 409);
      const payload = {
        definition: row.json,
        triggerIndex: match.triggerIndex,
        input,
        plan: row.deployed,
        dependencies: pinQueuedDependencies(row.deployed, catalog),
        acceptedAt: Date.now(),
        ...(admission.bypassQueue ? { bypassQueue: true } : {}),
      };
      const size = Buffer.byteLength(JSON.stringify(payload));
      bytes += size;
      if (
        (usage?.n ?? 0) + pending.length + 1 > eventIntakeLimits.intents ||
        bytes > eventIntakeLimits.bytes
      )
        throw new AutomationIntakeFull();
      pending.push({ payload, bytes: size });
    }
  }
  for (const row of pending)
    yield* orm.insert(automationEventIntents).values(row).run();
  if (pending.length) yield* intake.publish(orm, undefined);
  return pending.length;
});

export const stageAutomationEvents = (
  orm: EffectSQLiteNodeDatabase,
  events: readonly Activity[],
  current: AutomationRuntimeFields = {},
) =>
  stageAutomationInputs(
    orm,
    events.flatMap((event) => {
      const input = activityInput(event);
      return input ? [input] : [];
    }),
    current,
  );
