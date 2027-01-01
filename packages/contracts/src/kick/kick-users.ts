import { observedHistoryUserLimit } from "../automation/audience-stats";
import * as Schema from "effect/Schema";
import { KickUserIdSchema, normalizeKickLogin } from "./kick-ban";
import { LocalUserGroupsFilterSchema } from "../automation/user-groups";
import type {
  AutomationPlatformOperation,
  AutomationPlatformResult,
} from "../automation/automation-platform";
const integer = (min: number, max = Number.MAX_SAFE_INTEGER) =>
  Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: min, maximum: max }),
  );
const time = integer(0);
export const kickKnownUserLimit = 10000;
export const kickKnownAccountLimit = 32;
export const kickRandomUserLimit = 100;
export const kickRandomUserAliasLimit = 15;
const name = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(50),
  Schema.makeFilter(
    (value) =>
      value === value.trim() && !/[\uD800-\uDFFF\p{Cc}\p{Cf}]/u.test(value),
  ),
);
const login = name.check(
  Schema.makeFilter((value) => normalizeKickLogin(value) === value),
);
export const KickKnownUserSchema = Schema.Struct({
  id: KickUserIdSchema,
  name,
  login,
  platform: Schema.Literal("kick"),
  role: Schema.optional(Schema.Literals([1, 2, 3, 4])),
  isSubscribed: Schema.optional(Schema.Boolean),
});
export type KickKnownUser = typeof KickKnownUserSchema.Type;
export function resolveKickUserCount(
  value: number | string,
): number | undefined {
  const count =
    typeof value === "number"
      ? value
      : /^\d+$/.test(value.trim())
        ? Number(value.trim())
        : NaN;
  return Number.isInteger(count) && count >= 1 && count <= kickRandomUserLimit
    ? count
    : undefined;
}
export type KickRandomUsersOperation = Extract<
  AutomationPlatformOperation,
  { type: "random-users-get"; provider: "kick" }
>;
export const KickRandomUsersPlanSchema = Schema.Struct({
  kind: Schema.Literal("kick-random-users"),
  account_id: KickUserIdSchema,
  requested_count: integer(1, kickRandomUserLimit),
  present_only: Schema.Boolean,
  within_minutes: integer(1, 1440),
  groups: LocalUserGroupsFilterSchema,
  selected_at: time,
  epoch: Schema.NullOr(Schema.String.check(Schema.isUUID())),
  pool_size: integer(0, kickKnownUserLimit),
  users: Schema.Array(KickKnownUserSchema).check(
    Schema.isMaxLength(kickRandomUserLimit),
  ),
}).check(
  Schema.makeFilter(
    (value) =>
      value.users.length === Math.min(value.requested_count, value.pool_size) &&
      new Set(value.users.map((user) => user.id)).size === value.users.length,
  ),
);
export type KickRandomUsersPlan = typeof KickRandomUsersPlanSchema.Type;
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
const aliasFields = Object.fromEntries(
  Array.from({ length: kickRandomUserAliasLimit }, (_, index) =>
    ["randomUser", "randomUserId", "randomUserName", "randomUserType"].map(
      (prefix) => [`${prefix}${index}`, Schema.optional(Schema.String)],
    ),
  ).flat(),
) as Record<AliasKey, Schema.optional<typeof Schema.String>>;
export const KickRandomUsersResultSchema = Schema.Struct({
  users: Schema.Array(KickKnownUserSchema).check(
    Schema.isMaxLength(kickRandomUserLimit),
  ),
  randomUserCount: integer(0, kickRandomUserLimit),
  indexedUserCount: integer(0, kickRandomUserAliasLimit),
  poolSize: integer(0, kickKnownUserLimit),
  ...aliasFields,
}).check(
  Schema.makeFilter((value) => {
    if (
      value.randomUserCount !== value.users.length ||
      value.randomUserCount > value.poolSize ||
      value.indexedUserCount !==
        Math.min(value.randomUserCount, kickRandomUserAliasLimit) ||
      new Set(value.users.map((user) => user.id)).size !== value.users.length
    )
      return false;
    return Array.from({ length: kickRandomUserAliasLimit }, (_, index) => {
      const user = value.users[index];
      return (
        value[`randomUser${index}` as AliasKey] === user?.name &&
        value[`randomUserId${index}` as AliasKey] === user?.id &&
        value[`randomUserName${index}` as AliasKey] === user?.login &&
        value[`randomUserType${index}` as AliasKey] === user?.platform
      );
    }).every(Boolean);
  }),
);
/** Selection exposes stable identity only; observed attributes belong to presence. */
export function kickRandomUserIdentity({
  id,
  name,
  login,
  platform,
}: KickKnownUser) {
  return { id, name, login, platform };
}
export function kickRandomUsersResult(
  users: readonly KickKnownUser[],
  poolSize: number,
): AutomationPlatformResult {
  const result: AutomationPlatformResult = {
    users: users.map(kickRandomUserIdentity),
    randomUserCount: users.length,
    indexedUserCount: Math.min(users.length, kickRandomUserAliasLimit),
    poolSize,
  };
  for (const [index, user] of users
    .slice(0, kickRandomUserAliasLimit)
    .entries())
    Object.assign(result, {
      [`randomUser${index}`]: user.name,
      [`randomUserId${index}`]: user.id,
      [`randomUserName${index}`]: user.login,
      [`randomUserType${index}`]: "kick",
    });
  return result;
}
export function kickRandomUsersCapacity(
  operation: Pick<KickRandomUsersOperation, "count">,
): AutomationPlatformResult {
  const count = resolveKickUserCount(operation.count) ?? kickRandomUserLimit;
  // Each allowed name/login needs at most three UTF-8 bytes per UTF-16 unit.
  return kickRandomUsersResult(
    Array.from({ length: count }, () => ({
      id: "9".repeat(16),
      name: "\u0800".repeat(50),
      login: "\u0800".repeat(50),
      platform: "kick",
    })),
    kickKnownUserLimit,
  );
}
export function kickRandomUsersExample(
  operation: Pick<KickRandomUsersOperation, "count">,
) {
  return kickRandomUsersResult(
    [
      { id: "456", name: "Viewer", login: "viewer", platform: "kick" as const },
    ].slice(0, resolveKickUserCount(operation.count) ?? 1),
    1,
  );
}
export const KickKnownUsersStatusSchema = Schema.Struct({
  accounts: Schema.Array(
    Schema.Struct({
      accountId: KickUserIdSchema,
      epoch: Schema.String.check(Schema.isUUID()),
      userCount: integer(0, observedHistoryUserLimit),
      lastActiveAt: time,
    }),
  ).check(Schema.isMaxLength(kickKnownAccountLimit)),
  userCount: integer(0, observedHistoryUserLimit),
  userLimit: Schema.Literal(observedHistoryUserLimit),
  accountLimit: Schema.Literal(kickKnownAccountLimit),
});
export type KickKnownUsersStatus = typeof KickKnownUsersStatusSchema.Type;
export const KickKnownUsersForgetSchema = Schema.Struct({
  accountId: KickUserIdSchema,
  expectedEpoch: Schema.String.check(Schema.isUUID()),
  confirmed: Schema.Literal(true),
});
export type KickKnownUsersForget = typeof KickKnownUsersForgetSchema.Type;
