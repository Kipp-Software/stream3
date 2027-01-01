import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
export const KickUserIdSchema = Schema.String.check(
  Schema.isPattern(/^[1-9]\d{0,15}$/),
  Schema.makeFilter((value) => Number.isSafeInteger(Number(value))),
);
export const kickBanActions = ["ban", "timeout", "unban", "untimeout"] as const;
export const kickTimeoutSecondsLimit = 10080 * 60;
export function normalizeKickLogin(value: string): string | undefined {
  const login = value.trim().toLowerCase();
  return login &&
    Array.from(login).length <= 25 &&
    !/[\s\p{Cc}\p{Cf}]/u.test(login)
    ? login
    : undefined;
}
export type KickBanOperation = Extract<
  AutomationPlatformOperation,
  { type: "moderate"; provider: "kick" }
>;
export function kickTimeoutError(
  duration: number | undefined,
): string | undefined {
  return duration === undefined ||
    !Number.isInteger(duration) ||
    duration < 0 ||
    duration > kickTimeoutSecondsLimit ||
    duration % 60 !== 0
    ? "Kick timeout duration requires whole minutes in seconds, up to 604800. Zero permanently bans the viewer."
    : undefined;
}
export function kickBanInputError(
  operation: {
    action: (typeof kickBanActions)[number];
    userId?: string;
    userLogin?: string;
    duration?: number;
    reason?: string;
  },
  resolved = false,
): string | undefined {
  if ((operation.userId === undefined) === (operation.userLogin === undefined))
    return "Choose either a Kick viewer ID or a user login.";
  const target = operation.userLogin ?? operation.userId ?? "";
  if (
    (resolved || !target.includes("{{")) &&
    !(operation.userLogin !== undefined
      ? normalizeKickLogin(target)
      : Schema.is(KickUserIdSchema)(target))
  )
    return operation.userLogin !== undefined
      ? "Enter an exact Kick channel slug of 1–25 characters, or a template."
      : "Enter a positive safe-integer Kick viewer ID, or a template.";
  if (operation.action === "timeout") {
    const error = kickTimeoutError(operation.duration);
    if (error) return error;
  }
  if (
    (operation.action === "ban" || operation.action === "timeout") &&
    (resolved || !operation.reason?.includes("{{")) &&
    Array.from(operation.reason ?? "").length > 100
  )
    return "Kick moderation reasons can have up to 100 Unicode characters.";
}
export const kickBanAliases = {
  ban: {
    name: "bannedUser",
    result: "banResult",
    id: "bannedUserId",
    login: "bannedUserName",
    platform: "bannedUserType",
  },
  timeout: {
    name: "timedOutUser",
    result: "timeoutResult",
    id: "timedOutUserId",
    login: "timedOutUserName",
    platform: "timedOutUserType",
  },
  unban: {
    name: "unbannedUser",
    result: "unbanResult",
    id: "unbannedUserId",
    login: "unbannedUserName",
    platform: "unbannedUserType",
  },
  untimeout: {
    name: "unTimedOutUser",
    result: "unTimedOutResult",
    id: "unTimedOutUserId",
    login: "unTimedOutUserName",
    platform: "unTimedOutUserType",
  },
} as const;
export const KickBanResultSchema = Schema.Struct({
  confirmed: Schema.Literal(true),
  acknowledged: Schema.Literal(true),
  user_id: KickUserIdSchema,
  details_available: Schema.Boolean,
  effective_action: Schema.Literals(["ban", "timeout", "remove"]),
  user_login: Schema.optional(Schema.String.check(Schema.isMaxLength(50))),
  banResult: Schema.optional(Schema.Literal(true)),
  bannedUser: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
  bannedUserId: Schema.optional(KickUserIdSchema),
  bannedUserName: Schema.optional(Schema.String.check(Schema.isMaxLength(50))),
  bannedUserType: Schema.optional(Schema.Literal("kick")),
  timeoutResult: Schema.optional(Schema.Literal(true)),
  timedOutUser: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
  timedOutUserId: Schema.optional(KickUserIdSchema),
  timedOutUserName: Schema.optional(
    Schema.String.check(Schema.isMaxLength(50)),
  ),
  timedOutUserType: Schema.optional(Schema.Literal("kick")),
  unbanResult: Schema.optional(Schema.Literal(true)),
  unbannedUser: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
  unbannedUserId: Schema.optional(KickUserIdSchema),
  unbannedUserName: Schema.optional(
    Schema.String.check(Schema.isMaxLength(50)),
  ),
  unbannedUserType: Schema.optional(Schema.Literal("kick")),
  unTimedOutResult: Schema.optional(Schema.Literal(true)),
  unTimedOutUser: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
  unTimedOutUserId: Schema.optional(KickUserIdSchema),
  unTimedOutUserName: Schema.optional(
    Schema.String.check(Schema.isMaxLength(50)),
  ),
  unTimedOutUserType: Schema.optional(Schema.Literal("kick")),
});
export function kickBanResult(
  operation: KickBanOperation,
  target: { id: string; login?: string; name?: string },
) {
  const alias = kickBanAliases[operation.action];
  return {
    confirmed: true,
    acknowledged: true,
    user_id: target.id,
    details_available: target.login !== undefined,
    effective_action:
      operation.action === "unban" || operation.action === "untimeout"
        ? "remove"
        : operation.action === "ban" || operation.duration === 0
          ? "ban"
          : "timeout",
    [alias.result]: true,
    [alias.id]: target.id,
    [alias.platform]: "kick",
    ...(target.name === undefined ? {} : { [alias.name]: target.name }),
    ...(target.login === undefined
      ? {}
      : { user_login: target.login, [alias.login]: target.login }),
  };
}
export const kickBanCapacity = (operation: KickBanOperation) =>
  kickBanResult(operation, {
    id: "9".repeat(16),
    ...(operation.userLogin === undefined ? {} : { login: "\0".repeat(50) }),
  });
export const kickBanPreview = (operation: KickBanOperation) =>
  kickBanResult(operation, {
    id: operation.userId ?? "789",
    ...(operation.userLogin === undefined
      ? {}
      : { login: normalizeKickLogin(operation.userLogin) ?? "viewer" }),
  });
