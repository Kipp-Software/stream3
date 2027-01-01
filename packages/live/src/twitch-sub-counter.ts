import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { count, eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  AutomationInputSchema,
  TwitchConnectionProfileSchema,
  TwitchSubCounterStateSchema,
  TwitchSubCounterConfigureSchema,
  TwitchSubCounterSetPlanSchema,
  twitchSubCounterRolloverEvent,
  twitchSubCounterRolloverFields,
  twitchSubCounterAccountLimit,
  type TwitchConnectionProfile,
  type TwitchSubCounterConfigure,
  type TwitchSubCounterSetPlan,
  type TwitchSubCounterState,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import { AutomationInputAdmissionError } from "./activity-journal.ts";
import { twitchSubCounters } from "./event-schema.ts";
const maximum = BigInt(Number.MAX_SAFE_INTEGER);
function fence(current: () => boolean) {
  if (!current())
    throw new RequestError(
      "Twitch sub counter account or request changed. Refresh before trying again.",
      409,
    );
}
function nextRevision(value: number): number {
  if (value === Number.MAX_SAFE_INTEGER)
    throw new RequestError("Twitch sub counter revision range exhausted.", 409);
  return value + 1;
}
function configured(
  value: TwitchSubCounterState | undefined,
): TwitchSubCounterState {
  if (!value)
    throw new RequestError(
      "Configure this Twitch account's sub counter and positive rollover threshold in Connections before using it.",
      409,
    );
  return value;
}
export const readTwitchSubCounter = (
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  current: () => boolean = () => true,
) =>
  Effect.gen(function* () {
    fence(current);
    const row = yield* db
      .select()
      .from(twitchSubCounters)
      .where(eq(twitchSubCounters.accountId, accountId))
      .get();
    fence(current);
    if (!row) return undefined;
    const state = Schema.decodeUnknownSync(TwitchSubCounterStateSchema)(
      row.json,
    );
    if (state.accountId !== accountId)
      throw new RequestError(
        "Stored Twitch sub counter identity does not match its account.",
        409,
      );
    return Object.freeze(state);
  });
export const configureTwitchSubCounter = (
  db: EffectSQLiteNodeDatabase,
  value: TwitchSubCounterConfigure,
  current: () => boolean,
) =>
  Effect.gen(function* () {
    const input = Schema.decodeUnknownSync(TwitchSubCounterConfigureSchema)(
      structuredClone(value),
    );
    const prior = yield* readTwitchSubCounter(db, input.accountId, current);
    if ((prior?.settingsRevision ?? null) !== input.expectedSettingsRevision)
      throw new RequestError(
        "Twitch sub counter settings changed. Refresh before saving.",
        409,
      );
    if (
      !prior &&
      ((yield* db.select({ n: count() }).from(twitchSubCounters).get())?.n ??
        0) >= twitchSubCounterAccountLimit
    )
      throw new RequestError(
        "Twitch sub counter limit reached (32 accounts). Existing counters are retained; configure a previously tracked account.",
        409,
      );
    if (prior?.rollover === input.rollover) return prior;
    const state = Schema.decodeUnknownSync(TwitchSubCounterStateSchema)(
      prior
        ? {
            ...prior,
            rollover: input.rollover,
            settingsRevision: nextRevision(prior.settingsRevision),
          }
        : {
            accountId: input.accountId,
            settingsRevision: 1,
            valuesRevision: 1,
            rollover: input.rollover,
            count: 0,
            rolloverCount: 0,
          },
    );
    yield* db
      .insert(twitchSubCounters)
      .values({ accountId: state.accountId, json: state })
      .onConflictDoUpdate({
        target: twitchSubCounters.accountId,
        set: { json: state },
      });
    fence(current);
    return Object.freeze(state);
  });
export const prepareTwitchSubCounterSet = (
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  count: number,
  current: () => boolean,
) =>
  Effect.gen(function* () {
    const row = configured(yield* readTwitchSubCounter(db, accountId, current));
    return Object.freeze(
      Schema.decodeUnknownSync(TwitchSubCounterSetPlanSchema)({
        kind: "twitch-sub-counter-set",
        account_id: accountId,
        settings_revision: row.settingsRevision,
        values_revision: row.valuesRevision,
        count,
      }),
    );
  });
export const setTwitchSubCounter = (
  db: EffectSQLiteNodeDatabase,
  input: TwitchSubCounterSetPlan,
  current: () => boolean,
) =>
  Effect.gen(function* () {
    const plan = Schema.decodeUnknownSync(TwitchSubCounterSetPlanSchema)(
      structuredClone(input),
    );
    const prior = configured(
      yield* readTwitchSubCounter(db, plan.account_id, current),
    );
    if (
      prior.settingsRevision !== plan.settings_revision ||
      prior.valuesRevision !== plan.values_revision
    )
      throw new RequestError(
        "Twitch sub counter changed after this Set was prepared. Run again against its current values.",
        409,
      );
    if (prior.count !== plan.count) {
      yield* db
        .update(twitchSubCounters)
        .set({
          json: {
            ...prior,
            count: plan.count,
            valuesRevision: nextRevision(prior.valuesRevision),
          },
        })
        .where(eq(twitchSubCounters.accountId, prior.accountId));
    }
    fence(current);
    return { setResult: true as const };
  });
/** Same authenticated channel.subscribe receipt transaction; no independent delivery proof. */
export const observeTwitchSubCounter = (
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  messageId: string,
  observedAt: number,
  profile: TwitchConnectionProfile | undefined,
  current: () => boolean,
) =>
  Effect.gen(function* () {
    const prior = yield* readTwitchSubCounter(db, accountId, current);
    if (!prior) return undefined;
    if (
      !profile ||
      !Schema.is(TwitchConnectionProfileSchema)(profile) ||
      profile.broadcastUserId !== accountId
    )
      throw new AutomationInputAdmissionError(
        "invalid",
        "Twitch sub counter requires its captured broadcaster profile availability.",
      );
    const sum = BigInt(prior.count) + 1n;
    const delta = sum / BigInt(prior.rollover);
    const rolloverCount = BigInt(prior.rolloverCount) + delta;
    if (rolloverCount > maximum || delta > maximum)
      throw new AutomationInputAdmissionError(
        "capacity",
        "Twitch sub counter integer range exhausted. Existing values are unchanged; this subscription was not accepted.",
      );
    if (prior.valuesRevision === Number.MAX_SAFE_INTEGER)
      throw new AutomationInputAdmissionError(
        "capacity",
        "Twitch sub counter revision range exhausted. Existing values are unchanged; this subscription was not accepted.",
      );
    const state = {
      ...prior,
      count: Number(sum % BigInt(prior.rollover)),
      rolloverCount: Number(rolloverCount),
      valuesRevision: nextRevision(prior.valuesRevision),
    };
    const input =
      delta > 0n
        ? Schema.decodeUnknownSync(AutomationInputSchema)({
            id: JSON.stringify(["twitch-sub-counter", accountId, messageId]),
            type: "event",
            source: "twitch",
            event: twitchSubCounterRolloverEvent,
            userId: "",
            fields: twitchSubCounterRolloverFields(
              state,
              Number(delta),
              observedAt,
              profile,
            ),
          })
        : undefined;
    yield* db
      .update(twitchSubCounters)
      .set({ json: state })
      .where(eq(twitchSubCounters.accountId, accountId));
    fence(current);
    return input;
  });
