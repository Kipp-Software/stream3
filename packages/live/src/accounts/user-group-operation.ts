import { OperationError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  normalizeProviderLogin,
  validProviderUserId,
  localUserGroupNameError,
  YoutubeModerationIdentitySchema,
  UserGroupPlanSchema,
  type AccountConnection,
  type AutomationPlatformResult,
  type UserGroupOperation,
  type UserGroupPlan,
} from "@stream3/contracts";

import type { UserGroupHooks } from "../user-groups.ts";
import {
  decodeKickChannelTarget,
  decodeKickUserTarget,
} from "./kick-user-target.ts";
import { decodeTwitchLoginTarget } from "./twitch-moderation-target.ts";
export class UserGroupError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export async function executeUserGroup(
  account: AccountConnection,
  input: UserGroupOperation,
  repo: UserGroupHooks,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  committing: () => void,
  prepare?: (plan: UserGroupPlan) => Promise<void>,
  originChain?: readonly string[],
): Promise<AutomationPlatformResult> {
  if (
    originChain &&
    (originChain.length > 64 ||
      originChain.some((id) => !id || id.length > 100))
  )
    throw new UserGroupError(
      "failure",
      "Automation event chain exceeds its bounds.",
    );
  const operation = structuredClone(input);
  const accountId = account.accountId,
    action = operation.type,
    login =
      "userId" in operation
        ? undefined
        : normalizeProviderLogin(operation.provider, operation.userLogin),
    rawName = operation.groupName;
  if (
    account.provider !== operation.provider ||
    !accountId ||
    (operation.provider === "youtube"
      ? !Schema.is(YoutubeModerationIdentitySchema)(operation.userId) ||
        !Schema.is(YoutubeModerationIdentitySchema)(accountId)
      : "userId" in operation
        ? !validProviderUserId(operation.provider, operation.userId)
        : !login) ||
    localUserGroupNameError(rawName)
  )
    throw new UserGroupError(
      "failure",
      operation.provider === "youtube"
        ? "Enter an exact YouTube channel ID up to 512 UTF-8 bytes without control characters and a group name of at most 100 characters."
        : "Enter a valid login for the selected provider and a group name of at most 100 characters.",
    );
  if (action !== "user-group-contains" && !prepare)
    throw new UserGroupError(
      "failure",
      "Run user group changes as an automation.",
    );
  if (
    operation.provider === "kick" &&
    "userLogin" in operation &&
    (!account.scopes.includes("channel:read") ||
      (action === "user-group-contains" &&
        !account.scopes.includes("user:read")))
  )
    throw new UserGroupError(
      "failure",
      "Reconnect Kick in Connections to grant channel:read for login lookup and user:read for membership details.",
    );
  const name = rawName.trim();
  check();
  const group = await repo.find(name);
  check();
  const current = () => {
    check();
    return true;
  };
  if (operation.provider === "youtube") {
    const selection = {
      group_id: group.id,
      group_revision: group.revision,
      group_name: group.name,
      user_id: operation.userId,
      platform: "youtube" as const,
    };
    if (action === "user-group-contains") {
      const inGroup = await repo.contains(selection, current);
      check();
      return {
        user_id: selection.user_id,
        platform: "youtube",
        in_group: inGroup,
      };
    }
    const plan = Object.freeze(
      Schema.decodeUnknownSync(UserGroupPlanSchema)({
        kind: "youtube-user-group",
        action: action === "user-group-add" ? "add" : "remove",
        account_id: accountId,
        ...selection,
      }),
    );
    await prepare!({ ...plan });
    check();
    committing();
    const membershipChange = await repo.mutate(
      { ...plan, platform: "youtube", originChain },
      current,
    );
    return {
      user_id: plan.user_id,
      platform: "youtube",
      in_group: plan.action === "add",
      membershipChange,
    };
  }
  if ("userId" in operation) {
    const plan = Schema.decodeUnknownSync(UserGroupPlanSchema)({
      kind:
        operation.provider === "kick"
          ? "kick-id-user-group"
          : "twitch-id-user-group",
      action: operation.type === "user-group-add" ? "add" : "remove",
      account_id: accountId,
      group_id: group.id,
      group_revision: group.revision,
      group_name: group.name,
      user_id: operation.userId,
    });
    await prepare!(structuredClone(plan));
    check();
    committing();
    const membershipChange = await repo.mutate(
      { ...plan, platform: operation.provider, originChain },
      current,
    );
    return plan.action === "add"
      ? { addResult: true, membershipChange }
      : { removeResult: true, membershipChange };
  }
  // The provider-specific boundary above already rejected an absent legacy login.
  const legacyLogin = login!;
  const payload = await request(
    operation.provider === "kick"
      ? `https://api.kick.com/public/v1/channels?${new URLSearchParams({ slug: legacyLogin })}`
      : `https://api.twitch.tv/helix/users?${new URLSearchParams({ login: legacyLogin })}`,
  );
  check();
  const target =
    operation.provider === "kick"
      ? decodeKickChannelTarget(payload, { type: "login", login: legacyLogin })
      : decodeTwitchLoginTarget(payload, legacyLogin);
  const selection = {
    group_id: group.id,
    group_revision: group.revision,
    group_name: group.name,
    user_id: target.id,
  };
  if (action === "user-group-contains") {
    let displayName: string;
    if (operation.provider === "kick") {
      const payload = await request(
        `https://api.kick.com/public/v1/users?${new URLSearchParams({ id: target.id })}`,
      );
      check();
      displayName = decodeKickUserTarget(payload, target.id).name;
    } else {
      const { data } = Schema.decodeUnknownSync(
        Schema.Struct({
          data: Schema.Array(
            Schema.Struct({
              display_name: Schema.String.check(
                Schema.isMinLength(1),
                Schema.isMaxLength(200),
              ),
            }),
          ).check(Schema.isBetweenLength(1, 1)),
        }),
      )(payload);
      displayName = data[0]!.display_name;
    }
    const inGroup = await repo.contains(
      { ...selection, platform: operation.provider },
      current,
    );
    check();
    return {
      foundUser: displayName,
      foundUserId: target.id,
      foundUserName: target.login,
      foundUserType: operation.provider,
      inGroup,
    };
  }
  const plan: UserGroupPlan = {
    kind:
      operation.provider === "kick" ? "kick-user-group" : "twitch-user-group",
    action: action === "user-group-add" ? "add" : "remove",
    account_id: accountId,
    ...selection,
    user_login: target.login,
  };
  await prepare!(structuredClone(plan));
  check();
  committing();
  const membershipChange = await repo.mutate(
    { ...plan, platform: operation.provider, originChain },
    current,
  );
  return plan.action === "add"
    ? { addResult: true, membershipChange }
    : { removeResult: true, membershipChange };
}
