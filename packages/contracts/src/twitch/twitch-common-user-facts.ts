import * as Schema from "effect/Schema";
import {
  AutomationRuntimeTextSchema,
  AutomationRuntimeFieldsSchema,
  isAutomationRuntimeText,
  isAutomationValue,
  type AutomationRuntimeFields,
} from "../automation/automation-value";
import type { AutomationInput } from "../automation/automation";
import {
  twitchActivityHistoryFields,
  TwitchActivityHistoryStatusSchema,
  TwitchActivityHistoryTimeSchema,
  twitchActivityHistoryFieldsMatch,
  type TwitchActivityHistorySnapshot,
} from "./twitch-activity-history";
export const TwitchUserGroupsStatusSchema = Schema.Literals([
  "available",
  "overflow",
  "unavailable",
]);
export const twitchUserGroupFactFields = {
  user_groups_status: TwitchUserGroupsStatusSchema,
  userGroups: Schema.optional(AutomationRuntimeTextSchema),
};
export function twitchUserGroupFieldsMatch(
  status: "available" | "overflow" | "unavailable" | undefined,
  groups: string | undefined,
): boolean {
  return (status === "available") === (groups !== undefined);
}
export const TwitchUserGroupFactsSchema = Schema.Struct(
  twitchUserGroupFactFields,
).check(
  Schema.makeFilter((value) =>
    twitchUserGroupFieldsMatch(value.user_groups_status, value.userGroups),
  ),
);
export type TwitchUserGroupFacts = typeof TwitchUserGroupFactsSchema.Type;
export function twitchUserGroupFacts(
  names: readonly string[] | undefined,
): TwitchUserGroupFacts {
  if (names === undefined)
    return Object.freeze({ user_groups_status: "unavailable" });
  const text = names.join(",");
  return Object.freeze(
    isAutomationRuntimeText(text)
      ? { user_groups_status: "available", userGroups: text }
      : { user_groups_status: "overflow" },
  );
}
export const twitchOptionalUserActivityFields = {
  activity_history_status: Schema.optional(TwitchActivityHistoryStatusSchema),
  userLastActive: Schema.optional(TwitchActivityHistoryTimeSchema),
  userPreviousActive: Schema.optional(TwitchActivityHistoryTimeSchema),
};
export function twitchUserActivityFieldsMatch(value: {
  activity_history_status?: "available" | "unavailable";
  userLastActive?: string;
  userPreviousActive?: string;
}): boolean {
  return twitchActivityHistoryFieldsMatch(
    value.activity_history_status,
    value.userLastActive,
    value.userPreviousActive,
  );
}
const fits = (input: AutomationInput) =>
  Schema.is(AutomationRuntimeFieldsSchema)(input.fields) &&
  isAutomationValue(input.fields);
function optionalFields(
  input: AutomationInput,
  keys: readonly string[],
  patches: readonly AutomationRuntimeFields[],
): AutomationInput {
  const fields = { ...input.fields };
  for (const key of keys) delete fields[key];
  Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(fields);
  for (const patch of patches) {
    const candidate = { ...input, fields: { ...fields, ...patch } };
    if (fits(candidate)) return candidate;
  }
  return { ...input, fields };
}
/** Optional local context never truncates a complete value or displaces a valid base input. */
export function withTwitchUserGroupFields(
  input: AutomationInput,
  names: readonly string[] | TwitchUserGroupFacts | undefined,
): AutomationInput {
  const facts =
    names === undefined || Array.isArray(names)
      ? twitchUserGroupFacts(names)
      : Schema.decodeUnknownSync(TwitchUserGroupFactsSchema)(names);
  return optionalFields(
    input,
    ["user_groups_status", "userGroups"],
    [facts, { user_groups_status: "overflow" }],
  );
}
/** Reads public history only; this helper never creates a public activity observation. */
export function withTwitchUserActivityFields(
  input: AutomationInput,
  snapshot: TwitchActivityHistorySnapshot,
): AutomationInput {
  return optionalFields(
    input,
    ["activity_history_status", "userLastActive", "userPreviousActive"],
    [
      twitchActivityHistoryFields(snapshot, "user"),
      { activity_history_status: "unavailable" },
    ],
  );
}
const lookupStatus = Schema.Literals([
  "available",
  "missing-permission",
  "unavailable",
]);
export const twitchCommonUserFactFields = {
  ...twitchUserGroupFactFields,
  moderator_status: lookupStatus,
  vip_status: lookupStatus,
  subscription_status: lookupStatus,
  isModerator: Schema.optional(Schema.Boolean),
  isVip: Schema.optional(Schema.Boolean),
  isSubscribed: Schema.optional(Schema.Boolean),
  subscriptionTier: Schema.optional(Schema.Literals([1000, 2000, 3000])),
};
const facts = Schema.Struct(twitchCommonUserFactFields);
export const TwitchCommonUserFactsSchema = facts.check(
  Schema.makeFilter(
    (value) =>
      twitchUserGroupFieldsMatch(value.user_groups_status, value.userGroups) &&
      (value.moderator_status === "available") ===
        (value.isModerator !== undefined) &&
      (value.vip_status === "available") === (value.isVip !== undefined) &&
      (value.subscription_status === "available") ===
        (value.isSubscribed !== undefined) &&
      (value.isSubscribed === true) === (value.subscriptionTier !== undefined),
  ),
);
export type TwitchCommonUserFacts = typeof TwitchCommonUserFactsSchema.Type;
export const twitchCommonUserFactLabels: Record<string, string> = {
  user_groups_status: "Local groups lookup (native)",
  moderator_status: "Moderator lookup (native)",
  vip_status: "VIP lookup (native)",
  subscription_status: "Subscription lookup (native)",
  userGroups: "Local user groups",
  isModerator: "User is a moderator",
  isVip: "User is a VIP",
  isSubscribed: "User is subscribed",
  subscriptionTier: "Subscription tier",
};
export const twitchCommonUserFactsExample = {
  user_groups_status: "available",
  moderator_status: "available",
  vip_status: "available",
  subscription_status: "available",
  userGroups: "Regulars,Community",
  isModerator: false,
  isVip: false,
  isSubscribed: true,
  subscriptionTier: 1000,
} satisfies TwitchCommonUserFacts;
