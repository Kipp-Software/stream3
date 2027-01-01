import * as Schema from "effect/Schema";
import type {
  AutomationPlatformOperation,
  AutomationPlatformResult,
} from "../automation/automation-platform";
import {
  TwitchConnectionProfileSchema,
  type TwitchConnectionProfile,
} from "./twitch-connection-events";
import { isAutomationValue } from "../automation/automation-value";
import { isProviderTimestamp } from "../integrations/provider-time";

const safe = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const positive = safe.check(Schema.isGreaterThanOrEqualTo(1));
const id = Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/));
export const twitchSubCounterAccountLimit = 32;
const state = {
  accountId: id,
  settingsRevision: positive,
  valuesRevision: positive,
  rollover: positive,
  count: safe,
  rolloverCount: safe,
};
export const TwitchSubCounterStateSchema = Schema.Struct(state);
export type TwitchSubCounterState = typeof TwitchSubCounterStateSchema.Type;
export const TwitchSubCounterStatusSchema = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("disconnected"),
    limit: Schema.Literal(32),
  }),
  Schema.Struct({
    status: Schema.Literal("unconfigured"),
    accountId: id,
    limit: Schema.Literal(32),
  }),
  Schema.Struct({
    status: Schema.Literal("configured"),
    ...state,
    limit: Schema.Literal(32),
  }),
]);
export type TwitchSubCounterStatus = typeof TwitchSubCounterStatusSchema.Type;
export const TwitchSubCounterConfigureSchema = Schema.Struct({
  accountId: id,
  expectedSettingsRevision: Schema.NullOr(positive),
  rollover: positive,
});
export type TwitchSubCounterConfigure =
  typeof TwitchSubCounterConfigureSchema.Type;
export type TwitchSubCounterGetOperation = Extract<
  AutomationPlatformOperation,
  { type: "sub-counter-get" }
>;
export type TwitchSubCounterSetOperation = Extract<
  AutomationPlatformOperation,
  { type: "sub-counter-set" }
>;
export function resolveTwitchSubCounterCount(
  value: number | string,
): number | undefined {
  const count =
    typeof value === "number"
      ? value
      : /^\d+$/.test(value.trim())
        ? Number(value.trim())
        : NaN;
  return Number.isSafeInteger(count) && count >= 0 ? count : undefined;
}
const reference = /^\{\{\s*[\w.]+\s*\}\}$/;
export function twitchSubCounterSetError(
  operation: { count: number | string },
  resolved = false,
): string | undefined {
  if (
    !resolved &&
    typeof operation.count === "string" &&
    reference.test(operation.count)
  )
    return undefined;
  return resolveTwitchSubCounterCount(operation.count) === undefined
    ? "Enter a nonnegative whole count up to 9007199254740991, or a single template."
    : undefined;
}
export function normalizeTwitchSubCounterSet(
  operation: TwitchSubCounterSetOperation,
): TwitchSubCounterSetOperation {
  const count = resolveTwitchSubCounterCount(operation.count);
  if (count === undefined)
    throw new Error(twitchSubCounterSetError(operation, true));
  return { ...operation, count };
}
export function isTwitchSubCounterOperation(
  operation: AutomationPlatformOperation,
): operation is TwitchSubCounterGetOperation | TwitchSubCounterSetOperation {
  return (
    operation.provider === "twitch" &&
    (operation.type === "sub-counter-get" ||
      operation.type === "sub-counter-set")
  );
}
export const TwitchSubCounterSetPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-sub-counter-set"),
  account_id: id,
  settings_revision: positive,
  values_revision: positive,
  count: safe,
});
export type TwitchSubCounterSetPlan = typeof TwitchSubCounterSetPlanSchema.Type;
export function twitchSubCounterSetPlanMatches(
  operation: TwitchSubCounterSetOperation,
  plan: TwitchSubCounterSetPlan,
): boolean {
  return plan.count === resolveTwitchSubCounterCount(operation.count);
}
export const TwitchSubCounterGetResultSchema = Schema.Struct({
  "subCounter.count": safe,
  "subCounter.rollover": positive,
  "subCounter.rolloverCount": safe,
});
export const TwitchSubCounterSetResultSchema = Schema.Struct({
  setResult: Schema.Boolean,
});
export const twitchSubCounterGetResultFields = Object.keys(
  TwitchSubCounterGetResultSchema.fields,
);
export const twitchSubCounterGetResultCapacity = {
  "subCounter.count": Number.MAX_SAFE_INTEGER,
  "subCounter.rollover": Number.MAX_SAFE_INTEGER,
  "subCounter.rolloverCount": Number.MAX_SAFE_INTEGER,
};
export const twitchSubCounterSetResultCapacity = { setResult: false };
export const twitchSubCounterGetExample = {
  "subCounter.count": 20,
  "subCounter.rollover": 50,
  "subCounter.rolloverCount": 3,
};
export const twitchSubCounterSetExample = { setResult: true };
export function twitchSubCounterGetResult(
  value: TwitchSubCounterState,
): AutomationPlatformResult {
  return {
    "subCounter.count": value.count,
    "subCounter.rollover": value.rollover,
    "subCounter.rolloverCount": value.rolloverCount,
  };
}
export const twitchSubCounterRolloverEvent =
  "stream3.twitch.sub-counter.rollover" as const;
export function isTwitchSubCounterRolloverEvent(
  value: string,
): value is typeof twitchSubCounterRolloverEvent {
  return value === twitchSubCounterRolloverEvent;
}
const eventFields = {
  account_id: id,
  broadcaster_user_id: id,
  observed_at: Schema.String.check(
    Schema.isMaxLength(100),
    Schema.makeFilter(isProviderTimestamp),
  ),
  subCounter: safe,
  rollover: positive,
  rolloverCount: positive,
  rollover_delta: positive,
};
export const TwitchSubCounterRolloverFieldsSchema =
  TwitchConnectionProfileSchema.mapMembers((members) => [
    Schema.Struct({ ...eventFields, ...members[0].fields }),
    Schema.Struct({ ...eventFields, ...members[1].fields }),
  ]).check(
    Schema.makeFilter(
      (value) =>
        Schema.is(TwitchConnectionProfileSchema)(value) &&
        value.account_id === value.broadcaster_user_id &&
        value.broadcastUserId === value.account_id &&
        value.subCounter < value.rollover &&
        value.rollover_delta <= value.rolloverCount &&
        isAutomationValue(value),
    ),
  );
export type TwitchSubCounterRolloverFields =
  typeof TwitchSubCounterRolloverFieldsSchema.Type;
export function twitchSubCounterRolloverFields(
  value: TwitchSubCounterState,
  delta: number,
  observedAt: number,
  profile?: TwitchConnectionProfile,
): TwitchSubCounterRolloverFields {
  return Schema.decodeUnknownSync(TwitchSubCounterRolloverFieldsSchema)({
    ...(profile ?? {
      profile_status: "unavailable",
      broadcastUserId: value.accountId,
    }),
    account_id: value.accountId,
    broadcaster_user_id: value.accountId,
    observed_at: new Date(observedAt).toISOString(),
    subCounter: value.count,
    rollover: value.rollover,
    rolloverCount: value.rolloverCount,
    rollover_delta: delta,
  });
}
export const twitchSubCounterRolloverExample = {
  account_id: "12345",
  broadcaster_user_id: "12345",
  observed_at: "2026-10-25T12:00:00.000Z",
  profile_status: "unavailable",
  broadcastUserId: "12345",
  subCounter: 20,
  rollover: 50,
  rolloverCount: 3,
  rollover_delta: 1,
} satisfies TwitchSubCounterRolloverFields;
