import { observedHistoryUserLimit } from "../automation/audience-stats";
import * as Schema from "effect/Schema";
import type {
  AutomationPlatformOperation,
  AutomationPlatformResult,
} from "../automation/automation-platform";
import { normalizeTwitchUserLogin } from "./twitch-login";
import { LocalUserGroupsFilterSchema } from "../automation/user-groups";

const integer = (minimum: number, maximum = Number.MAX_SAFE_INTEGER) =>
  Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }));
const clean = (maximum: number) =>
  Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(maximum),
    Schema.makeFilter(
      (value) =>
        value === value.trim() && !/[\p{Cc}\p{Cf}\uD800-\uDFFF]/u.test(value),
    ),
  );
export const TwitchPresenceUserIdSchema = clean(100).check(
  Schema.isPattern(/^[1-9][0-9]*$/),
);
export const twitchKnownUserLimit = 10000;
export const twitchKnownAccountLimit = 32;
// Complete namespaced results include 60 indexed aliases and optional observed attributes.
export const twitchRandomUserLimit = 60;
export const twitchRandomUserAliasLimit = 15;
export const TwitchObservedUserAttributes = {
  role: Schema.optional(Schema.Literals([1, 2, 3, 4])),
  isSubscribed: Schema.optional(Schema.Boolean),
};
export const TwitchKnownUserSchema = Schema.Struct({
  id: TwitchPresenceUserIdSchema,
  name: clean(100),
  login: clean(25).check(Schema.isPattern(/^[a-z0-9_]+$/)),
  platform: Schema.Literal("twitch"),
  ...TwitchObservedUserAttributes,
});
export const TwitchDrawRolesSchema = Schema.Array(
  Schema.Literals(["viewer", "vip", "moderator", "broadcaster"]),
).check(
  Schema.isMaxLength(4),
  Schema.makeFilter(
    (list) =>
      list.length === new Set(list).size || "Choose each role only once.",
  ),
);
export const TwitchDrawLoginsSchema = Schema.Array(
  TwitchKnownUserSchema.fields.login,
).check(
  Schema.isMaxLength(100),
  Schema.makeFilter(
    (list) =>
      list.length === new Set(list).size || "Enter distinct Twitch logins.",
  ),
);
export type TwitchDrawRole = (typeof TwitchDrawRolesSchema.Type)[number];
export type TwitchKnownUser = typeof TwitchKnownUserSchema.Type;
export const TwitchUserPresenceModeSchema = Schema.Literals(["recent", "live"]);
export type TwitchUserPresenceMode = typeof TwitchUserPresenceModeSchema.Type;
export type TwitchPresentUserOperation = Extract<
  AutomationPlatformOperation,
  { type: "present-user-get"; provider: "twitch" }
>;
export type TwitchRandomUsersOperation = Extract<
  AutomationPlatformOperation,
  { type: "random-users-get"; provider: "twitch" }
>;
export type TwitchUserSelectionOperation =
  | TwitchPresentUserOperation
  | TwitchRandomUsersOperation;
const minutes = integer(1, 1440);
export const TwitchUserSelectionMinutesSchema = minutes;
function decimal(value: number | string): number | undefined {
  const number =
    typeof value === "number"
      ? value
      : /^\d+$/.test(value.trim())
        ? Number(value.trim())
        : NaN;
  return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
}
export function resolveTwitchUserIndex(
  value: number | string,
): number | undefined {
  return decimal(value);
}
export function resolveTwitchUserCount(
  value: number | string,
): number | undefined {
  const count = decimal(value);
  return count !== undefined && count >= 1 && count <= twitchRandomUserLimit
    ? count
    : undefined;
}
export function isTwitchUserSelectionOperation(
  operation: AutomationPlatformOperation,
): operation is TwitchUserSelectionOperation {
  return (
    operation.provider === "twitch" &&
    (operation.type === "present-user-get" ||
      operation.type === "random-users-get")
  );
}
const activeRecent = (operation: TwitchUserSelectionOperation) =>
  operation.mode === "recent" &&
  (operation.type === "present-user-get" || operation.presentOnly);
export function twitchUserSelectionError(
  operation: TwitchUserSelectionOperation,
  resolved = false,
): string | undefined {
  if (
    operation.type === "random-users-get" &&
    !Schema.is(LocalUserGroupsFilterSchema)(operation.groups)
  )
    return "Choose 1–20 distinct existing local groups, or all users.";
  if (operation.type === "random-users-get") {
    if (
      operation.activeOnly &&
      (!operation.presentOnly || operation.mode !== "live")
    )
      return "Active participation requires live chat connections and Present only.";
    if (
      operation.excludeRoles &&
      !Schema.is(TwitchDrawRolesSchema)(operation.excludeRoles)
    )
      return "Choose distinct roles to exclude.";
    if (
      operation.excludeLogins &&
      !Schema.is(TwitchDrawLoginsSchema)(
        operation.excludeLogins.map((login) => normalizeTwitchUserLogin(login)),
      )
    )
      return "Enter up to 100 distinct Twitch logins to exclude.";
  }
  if (
    operation.type === "present-user-get" &&
    operation.userLogin !== undefined
  ) {
    if (resolveTwitchUserIndex(operation.index) !== 0)
      return "Use index zero when checking one login.";
    if (
      (resolved || !operation.userLogin.includes("{{")) &&
      !normalizeTwitchUserLogin(operation.userLogin)
    )
      return "Enter one Twitch login without @, or a template.";
  }
  const value =
    operation.type === "present-user-get" ? operation.index : operation.count;
  if (
    (resolved || typeof value !== "string" || !value.includes("{{")) &&
    (operation.type === "present-user-get"
      ? resolveTwitchUserIndex(value) === undefined
      : resolveTwitchUserCount(value) === undefined)
  )
    return operation.type === "present-user-get"
      ? "Choose a whole user index starting at zero, or a template."
      : `Choose 1–${twitchRandomUserLimit} users, or a template.`;
  if (
    activeRecent(operation) &&
    (resolved ||
      typeof operation.withinMinutes !== "string" ||
      !operation.withinMinutes.includes("{{"))
  ) {
    const selected = decimal(operation.withinMinutes);
    if (selected === undefined || selected < 1 || selected > 1440)
      return "Choose an activity threshold from 1 to 1440 minutes, or a template.";
  }
  return;
}
export function normalizeTwitchUserSelection(
  operation: TwitchUserSelectionOperation,
): TwitchUserSelectionOperation {
  const error = twitchUserSelectionError(operation);
  if (error) throw new Error(error);
  const value =
    operation.type === "present-user-get" ? operation.index : operation.count;
  const selected =
    typeof value === "string" && value.includes("{{") ? value : decimal(value)!;
  const withinMinutes = !activeRecent(operation)
    ? 5
    : typeof operation.withinMinutes === "string" &&
        operation.withinMinutes.includes("{{")
      ? operation.withinMinutes
      : decimal(operation.withinMinutes)!;
  return operation.type === "present-user-get"
    ? {
        ...operation,
        index: selected,
        withinMinutes,
        ...(operation.userLogin === undefined
          ? {}
          : {
              userLogin:
                normalizeTwitchUserLogin(operation.userLogin) ??
                operation.userLogin,
            }),
      }
    : {
        ...operation,
        count: selected,
        withinMinutes,
        ...(operation.excludeLogins
          ? {
              excludeLogins: operation.excludeLogins.map((login) =>
                normalizeTwitchUserLogin(login)!,
              ),
            }
          : {}),
        groups:
          operation.groups.mode === "all"
            ? operation.groups
            : {
                ...operation.groups,
                names: operation.groups.names.map((name) => name.trim()),
              },
      };
}
const planCommon = {
  account_id: TwitchPresenceUserIdSchema,
  mode: TwitchUserPresenceModeSchema,
  within_minutes: minutes,
  selected_at: integer(0),
  epoch: Schema.NullOr(Schema.String.check(Schema.isUUID())),
  pool_size: integer(0, twitchKnownUserLimit),
};
const selectionUsers = Schema.Array(TwitchKnownUserSchema).check(
  Schema.isMaxLength(twitchRandomUserLimit),
  Schema.makeFilter(
    (rows) => new Set(rows.map((user) => user.id)).size === rows.length,
  ),
);
export const TwitchPresentUserPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-present-user"),
  ...planCommon,
  index: integer(0),
  user_login: Schema.optional(TwitchKnownUserSchema.fields.login),
  users: Schema.Array(TwitchKnownUserSchema).check(Schema.isMaxLength(1)),
}).check(
  Schema.makeFilter(
    (value) =>
      (value.user_login === undefined ||
        (value.index === 0 &&
          value.pool_size <= 1 &&
          value.users.every((u) => u.login === value.user_login))) &&
      value.users.length === (value.index < value.pool_size ? 1 : 0) &&
      (value.mode !== "live" || value.epoch === null),
  ),
);
export const TwitchRandomUsersPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-random-users"),
  ...planCommon,
  requested_count: integer(1, twitchRandomUserLimit),
  present_only: Schema.Boolean,
  groups: LocalUserGroupsFilterSchema,
  active_only: Schema.optional(Schema.Boolean),
  exclude_roles: Schema.optional(TwitchDrawRolesSchema),
  exclude_logins: Schema.optional(TwitchDrawLoginsSchema),
  population_size: integer(0, twitchKnownUserLimit),
  users: selectionUsers,
}).check(
  Schema.makeFilter(
    (value) =>
      (!value.active_only || (value.present_only && value.mode === "live")) &&
      value.population_size >= value.pool_size &&
      value.users.length === Math.min(value.requested_count, value.pool_size) &&
      (!value.present_only || value.mode !== "live" || value.epoch === null),
  ),
);
export const TwitchUserSelectionPlanSchema = Schema.Union([
  TwitchPresentUserPlanSchema,
  TwitchRandomUsersPlanSchema,
]);
export type TwitchPresentUserPlan = typeof TwitchPresentUserPlanSchema.Type;
export type TwitchRandomUsersPlan = typeof TwitchRandomUsersPlanSchema.Type;
export type TwitchUserSelectionPlan = typeof TwitchUserSelectionPlanSchema.Type;
export const TwitchPresentUserResultSchema = Schema.Union([
  Schema.Struct({
    presentUsersCount: integer(0, twitchKnownUserLimit),
    presentUser: Schema.Literal(false),
  }),
  Schema.Struct({
    presentUsersCount: integer(1, twitchKnownUserLimit),
    presentUser: TwitchKnownUserSchema.fields.name,
    presentUserId: TwitchPresenceUserIdSchema,
    presentUserName: TwitchKnownUserSchema.fields.login,
    presentUserType: Schema.Literal("twitch"),
  }),
]);
type AliasIndex =
  | 0
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14;
type AliasKey =
  `${"randomUser" | "randomUserId" | "randomUserName" | "randomUserType"}${AliasIndex}`;
const aliases = Object.fromEntries(
  Array.from({ length: twitchRandomUserAliasLimit }, (_, index) =>
    ["randomUser", "randomUserId", "randomUserName", "randomUserType"].map(
      (prefix) => [`${prefix}${index}`, Schema.optional(Schema.String)],
    ),
  ).flat(),
) as Record<AliasKey, Schema.optional<typeof Schema.String>>;
export const TwitchRandomUsersResultSchema = Schema.Struct({
  users: Schema.mutable(selectionUsers),
  randomUserCount: integer(0, twitchRandomUserLimit),
  poolSize: integer(0, twitchKnownUserLimit),
  populationSize: integer(0, twitchKnownUserLimit),
  ...aliases,
}).check(
  Schema.makeFilter(
    (value) =>
      value.randomUserCount === value.users.length &&
      value.randomUserCount <= value.poolSize &&
      value.populationSize >= value.poolSize &&
      Array.from({ length: twitchRandomUserAliasLimit }, (_, index) => {
        const user = value.users[index];
        return (
          value[`randomUser${index}` as AliasKey] === user?.name &&
          value[`randomUserId${index}` as AliasKey] === user?.id &&
          value[`randomUserName${index}` as AliasKey] === user?.login &&
          value[`randomUserType${index}` as AliasKey] === user?.platform
        );
      }).every(Boolean),
  ),
);
export function twitchPresentUserResult(
  plan: TwitchPresentUserPlan,
): AutomationPlatformResult {
  const user = plan.users[0];
  return user
    ? {
        presentUsersCount: plan.pool_size,
        presentUser: user.name,
        presentUserId: user.id,
        presentUserName: user.login,
        presentUserType: "twitch",
      }
    : { presentUsersCount: plan.pool_size, presentUser: false };
}
export function twitchRandomUsersResult(
  users: readonly TwitchKnownUser[],
  poolSize: number,
  populationSize = poolSize,
): AutomationPlatformResult {
  const result: AutomationPlatformResult = {
    users: structuredClone([...users]),
    randomUserCount: users.length,
    populationSize,
    poolSize,
  };
  for (const [index, user] of users
    .slice(0, twitchRandomUserAliasLimit)
    .entries())
    Object.assign(result, {
      [`randomUser${index}`]: user.name,
      [`randomUserId${index}`]: user.id,
      [`randomUserName${index}`]: user.login,
      [`randomUserType${index}`]: user.platform,
    });
  return result;
}
export function twitchUserSelectionResult(
  plan: TwitchUserSelectionPlan,
): AutomationPlatformResult {
  return plan.kind === "twitch-present-user"
    ? twitchPresentUserResult(plan)
    : twitchRandomUsersResult(plan.users, plan.pool_size, plan.population_size);
}
export function twitchUserSelectionPlanMatches(
  operation: TwitchUserSelectionOperation,
  plan: TwitchUserSelectionPlan,
): boolean {
  const currentMinutes = activeRecent(operation)
    ? decimal(operation.withinMinutes)
    : 5;
  if (plan.mode !== operation.mode || plan.within_minutes !== currentMinutes)
    return false;
  if (operation.type === "present-user-get")
    return (
      plan.kind === "twitch-present-user" &&
      (operation.userLogin === undefined
        ? plan.user_login === undefined
        : plan.user_login !== undefined &&
          plan.user_login === normalizeTwitchUserLogin(operation.userLogin)) &&
      plan.index === resolveTwitchUserIndex(operation.index)
    );
  if (
    plan.kind !== "twitch-random-users" ||
    plan.requested_count !== resolveTwitchUserCount(operation.count) ||
    plan.present_only !== operation.presentOnly ||
    !!plan.active_only !== !!operation.activeOnly ||
    JSON.stringify(plan.exclude_roles ?? []) !==
      JSON.stringify(operation.excludeRoles ?? []) ||
    JSON.stringify(plan.exclude_logins ?? []) !==
      JSON.stringify(
        operation.excludeLogins?.map((login) =>
          normalizeTwitchUserLogin(login),
        ) ?? [],
      ) ||
    plan.groups.mode !== operation.groups.mode
  )
    return false;
  return (
    operation.groups.mode === "all" ||
    (plan.groups.mode !== "all" &&
      plan.groups.names.length === operation.groups.names.length &&
      plan.groups.names.every(
        (name, index) =>
          operation.groups.mode !== "all" &&
          name === operation.groups.names[index],
      ))
  );
}
const exampleUser = {
  id: "456",
  name: "Viewer",
  login: "viewer",
  platform: "twitch",
  role: 1,
  isSubscribed: false,
} as const;
export function twitchPresentUserExample(
  operation?: Pick<TwitchPresentUserOperation, "index" | "userLogin">,
): AutomationPlatformResult {
  if (
    operation &&
    resolveTwitchUserIndex(operation.index) !== undefined &&
    resolveTwitchUserIndex(operation.index) !== 0
  )
    return { presentUsersCount: 1, presentUser: false };
  return {
    presentUsersCount: 1,
    presentUser: exampleUser.name,
    presentUserId: exampleUser.id,
    presentUserName:
      normalizeTwitchUserLogin(operation?.userLogin ?? "") ?? exampleUser.login,
    presentUserType: "twitch",
  };
}
export function twitchPresentUserCapacity(
  _operation?: Pick<TwitchPresentUserOperation, "index">,
): AutomationPlatformResult {
  return {
    presentUsersCount: twitchKnownUserLimit,
    presentUser: "\u0800".repeat(100),
    presentUserId: "9".repeat(100),
    presentUserName: "z".repeat(25),
    presentUserType: "twitch",
  };
}
export function twitchRandomUsersExample(
  operation: Pick<TwitchRandomUsersOperation, "count"> &
    Partial<Pick<TwitchRandomUsersOperation, "mode" | "presentOnly">>,
): AutomationPlatformResult {
  const { role: _role, isSubscribed: _subscription, ...identity } = exampleUser;
  const user =
    operation.mode === "live" && operation.presentOnly ? identity : exampleUser;
  return twitchRandomUsersResult(
    [user].slice(0, resolveTwitchUserCount(operation.count) ?? 1),
    1,
  );
}
export function twitchRandomUsersCapacity(
  operation: Pick<TwitchRandomUsersOperation, "count">,
): AutomationPlatformResult {
  const count =
    resolveTwitchUserCount(operation.count) ?? twitchRandomUserLimit;
  return twitchRandomUsersResult(
    Array.from({ length: count }, (_, index) => ({
      id: "9".repeat(97) + String(index).padStart(3, "0"),
      name: "\u0800".repeat(100),
      login: "z".repeat(25),
      platform: "twitch",
      role: 4,
      isSubscribed: false,
    })),
    twitchKnownUserLimit,
    twitchKnownUserLimit,
  );
}
export const TwitchKnownUsersStatusSchema = Schema.Struct({
  accounts: Schema.Array(
    Schema.Struct({
      accountId: TwitchPresenceUserIdSchema,
      epoch: Schema.String.check(Schema.isUUID()),
      userCount: integer(0, observedHistoryUserLimit),
      lastActiveAt: integer(0),
    }),
  ).check(Schema.isMaxLength(twitchKnownAccountLimit)),
  userCount: integer(0, observedHistoryUserLimit),
  userLimit: Schema.Literal(observedHistoryUserLimit),
  accountLimit: Schema.Literal(twitchKnownAccountLimit),
});
export type TwitchKnownUsersStatus = typeof TwitchKnownUsersStatusSchema.Type;
export const TwitchKnownUsersForgetSchema = Schema.Struct({
  accountId: TwitchPresenceUserIdSchema,
  expectedEpoch: Schema.String.check(Schema.isUUID()),
  confirmed: Schema.Literal(true),
});
export type TwitchKnownUsersForget = typeof TwitchKnownUsersForgetSchema.Type;
