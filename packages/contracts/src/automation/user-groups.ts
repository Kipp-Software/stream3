import { KickUserIdSchema, normalizeKickLogin } from "../kick/kick-ban";
import { normalizeProviderLogin } from "./account-target";
import { YoutubeModerationIdentitySchema } from "../youtube/youtube-moderation";
import * as Schema from "effect/Schema";
import type {
  AutomationPlatformOperation,
  AutomationPlatformResult,
} from "./automation-platform";
const uuid = Schema.String.check(Schema.isUUID());
const integer = (minimum: number, maximum = Number.MAX_SAFE_INTEGER) =>
  Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }));
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
export function localUserGroupNameError(value: string): string | undefined {
  return value.length > 100 || !value.trim()
    ? "Enter a group name up to 100 characters."
    : undefined;
}
export const LocalUserGroupNameSchema = text(100).check(
  Schema.makeFilter((value) => localUserGroupNameError(value) ?? true),
);
export const LocalUserGroupsFilterSchema = Schema.Union([
  Schema.Struct({ mode: Schema.Literal("all") }),
  Schema.Struct({
    mode: Schema.Literals(["include", "exclude"]),
    names: Schema.Array(LocalUserGroupNameSchema).check(
      Schema.makeFilter(
        (names) =>
          (names.length >= 1 && names.length <= 20) ||
          "Choose 1–20 distinct local groups.",
      ),
      Schema.makeFilter(
        (names) =>
          new Set(names.map((name) => name.trim())).size === names.length,
      ),
    ),
  }),
]);
export type LocalUserGroupsFilter = typeof LocalUserGroupsFilterSchema.Type;
const storedName = LocalUserGroupNameSchema.check(
  Schema.makeFilter(
    (value) => value === value.trim() || "Group names must be trimmed.",
  ),
);
export const LocalUserGroupSchema = Schema.Struct({
  id: uuid,
  revision: integer(1),
  name: storedName,
  memberCount: integer(0, 10000),
});
export type LocalUserGroup = typeof LocalUserGroupSchema.Type;
export const LocalUserGroupListSchema = Schema.Struct({
  records: Schema.Array(LocalUserGroupSchema).check(Schema.isMaxLength(256)),
  memberCount: integer(0, 10000),
  limit: Schema.Literal(256),
  memberLimit: Schema.Literal(10000),
});
export type LocalUserGroupList = typeof LocalUserGroupListSchema.Type;
export const LocalUserGroupSaveSchema = Schema.Struct({
  expected: Schema.NullOr(
    Schema.Struct({ groupId: uuid, revision: integer(1) }),
  ),
  name: LocalUserGroupNameSchema,
});
export type LocalUserGroupSave = typeof LocalUserGroupSaveSchema.Type;
export const LocalUserGroupDeleteSchema = Schema.Struct({
  groupId: uuid,
  expectedRevision: integer(1),
  confirmed: Schema.Literal(true),
});
export type LocalUserGroupDelete = typeof LocalUserGroupDeleteSchema.Type;
export type UserGroupOperation = Extract<
  AutomationPlatformOperation,
  { type: "user-group-add" | "user-group-remove" | "user-group-contains" }
>;
export type UserGroupMutationOperation = Extract<
  UserGroupOperation,
  { type: "user-group-add" | "user-group-remove" }
>;
export const isUserGroupOperation = (
  op: AutomationPlatformOperation,
): op is UserGroupOperation =>
  op.type === "user-group-add" ||
  op.type === "user-group-remove" ||
  op.type === "user-group-contains";
export const isUserGroupMutationOperation = (
  op: AutomationPlatformOperation,
): op is UserGroupMutationOperation =>
  op.type === "user-group-add" || op.type === "user-group-remove";
const planFields = {
  action: Schema.Literals(["add", "remove"]),
  account_id: text(100).check(Schema.isPattern(/^[1-9][0-9]*$/)),
  group_id: uuid,
  group_revision: integer(1),
  group_name: storedName,
  user_id: text(100).check(Schema.isPattern(/^[1-9][0-9]*$/)),
};
export const UserGroupPlanSchema = Schema.Union([
  Schema.Struct({
    ...planFields,
    kind: Schema.Literal("twitch-id-user-group"),
  }),
  Schema.Struct({
    ...planFields,
    kind: Schema.Literal("kick-id-user-group"),
    account_id: KickUserIdSchema,
    user_id: KickUserIdSchema,
  }),
  Schema.Struct({
    ...planFields,
    kind: Schema.Literal("twitch-user-group"),
    user_login: text(25).check(Schema.isPattern(/^[a-z0-9_]{1,25}$/)),
  }),
  Schema.Struct({
    ...planFields,
    kind: Schema.Literal("kick-user-group"),
    account_id: KickUserIdSchema,
    user_id: KickUserIdSchema,
    user_login: text(100).check(
      Schema.makeFilter(
        (value) =>
          normalizeKickLogin(value) === value ||
          "Enter a normalized exact Kick login.",
      ),
    ),
  }),
  Schema.Struct({
    ...planFields,
    kind: Schema.Literal("youtube-user-group"),
    account_id: YoutubeModerationIdentitySchema,
    user_id: YoutubeModerationIdentitySchema,
  }),
]);
export type UserGroupPlan = typeof UserGroupPlanSchema.Type;
const youtubeResultFields = {
  user_id: YoutubeModerationIdentitySchema,
  platform: Schema.Literal("youtube"),
  in_group: Schema.Boolean,
};
export const YoutubeUserGroupResultSchema = Schema.Struct(youtubeResultFields);
export const UserGroupMutationOutcomeSchema = Schema.Literals([
  "added",
  "already-present",
  "removed",
  "already-absent",
]);
export type UserGroupMutationOutcome =
  typeof UserGroupMutationOutcomeSchema.Type;
const addOutcome = {
  membershipChange: Schema.Literals(["added", "already-present"]),
};
const removeOutcome = {
  membershipChange: Schema.Literals(["removed", "already-absent"]),
};
export const UserGroupAddResultSchema = Schema.Union([
  Schema.Struct({ addResult: Schema.Literal(true), ...addOutcome }),
  Schema.Struct({
    ...youtubeResultFields,
    in_group: Schema.Literal(true),
    ...addOutcome,
  }),
]);
export const UserGroupRemoveResultSchema = Schema.Union([
  Schema.Struct({ removeResult: Schema.Literal(true), ...removeOutcome }),
  Schema.Struct({
    ...youtubeResultFields,
    in_group: Schema.Literal(false),
    ...removeOutcome,
  }),
]);
export const UserGroupContainsResultSchema = Schema.Union([
  Schema.Struct({
    foundUser: text(200).check(Schema.isMinLength(1)),
    foundUserId: text(100).check(Schema.isPattern(/^[1-9][0-9]*$/)),
    foundUserName: text(100).check(Schema.isMinLength(1)),
    foundUserType: Schema.Literals(["twitch", "kick"]),
    inGroup: Schema.Boolean,
  }),
  YoutubeUserGroupResultSchema,
]);
export const userGroupResultCapacity = (
  op: UserGroupOperation,
): AutomationPlatformResult =>
  op.provider === "youtube"
    ? {
        user_id: "\u0000".repeat(512),
        platform: "youtube",
        in_group: false,
        ...(op.type !== "user-group-contains"
          ? { membershipChange: "already-present" }
          : {}),
      }
    : op.type === "user-group-add"
      ? { addResult: false, membershipChange: "already-present" }
      : op.type === "user-group-remove"
        ? { removeResult: false, membershipChange: "already-absent" }
        : {
            foundUser: "\u0000".repeat(200),
            foundUserId: "\u0000".repeat(100),
            foundUserName: "\u0000".repeat(100),
            foundUserType: op.provider,
            inGroup: false,
          };
export const userGroupExample = (
  op: UserGroupOperation,
): AutomationPlatformResult =>
  op.provider === "youtube"
    ? {
        user_id: "UCViewer_Example-CaseSensitive",
        platform: "youtube",
        in_group: op.type !== "user-group-remove",
        ...(op.type !== "user-group-contains"
          ? {
              membershipChange:
                op.type === "user-group-add" ? "added" : "removed",
            }
          : {}),
      }
    : op.type === "user-group-add"
      ? { addResult: true, membershipChange: "added" }
      : op.type === "user-group-remove"
        ? { removeResult: true, membershipChange: "removed" }
        : {
            foundUser: "Alex",
            foundUserId: "456",
            foundUserName: "alex",
            foundUserType: op.provider,
            inGroup: true,
          };
export function userGroupPlanMatches(
  operation: UserGroupMutationOperation,
  plan: UserGroupPlan,
): boolean {
  if ("userId" in operation && operation.provider !== "youtube")
    return (
      plan.kind === `${operation.provider}-id-user-group` &&
      plan.action ===
        (operation.type === "user-group-add" ? "add" : "remove") &&
      plan.group_name === operation.groupName.trim() &&
      plan.user_id === operation.userId
    );
  if (
    plan.kind !== `${operation.provider}-user-group` ||
    plan.action !== (operation.type === "user-group-add" ? "add" : "remove") ||
    plan.group_name !== operation.groupName.trim()
  )
    return false;
  return operation.provider === "youtube"
    ? plan.kind === "youtube-user-group" && plan.user_id === operation.userId
    : "user_login" in plan &&
        "userLogin" in operation &&
        plan.user_login ===
          normalizeProviderLogin(operation.provider, operation.userLogin);
}
