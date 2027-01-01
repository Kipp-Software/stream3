import * as Effect from "effect/Effect";
import {
  twitchCustomRewardTypes,
  withTwitchUserActivityFields,
  withTwitchUserGroupFields,
  type AutomationInput,
} from "@stream3/contracts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type { SourceAdmission } from "../automation/source-admission.ts";
import { readTwitchActivityHistory } from "../twitch-users.ts";
import {
  readUserGroupNames,
  UserGroupMembershipOverflowError,
} from "../user-groups.ts";
import { readTwitchRewardPolicy } from "./reward-counters.ts";

export const prepareTwitchRewardAdmission = Effect.fn(function* (
  orm: EffectSQLiteNodeDatabase,
  original: AutomationInput,
) {
  let input = original;
  if (
    input.type !== "event" ||
    input.event !== "reward" ||
    !twitchCustomRewardTypes.some(
      (type) => type === input.fields.providerType,
    ) ||
    typeof input.fields.channel_id !== "string"
  )
    return {
      type: "accepted",
      input,
      bypassQueue: false,
    } satisfies SourceAdmission;
  const channelId = input.fields.channel_id;
  if (input.userId) {
    const history = yield* readTwitchActivityHistory(
      orm,
      channelId,
      input.userId,
    );
    const groups = yield* readUserGroupNames(orm, "twitch", input.userId).pipe(
      Effect.catchIf(
        (error): error is UserGroupMembershipOverflowError =>
          error instanceof UserGroupMembershipOverflowError,
        () => Effect.succeed({ user_groups_status: "overflow" as const }),
      ),
    );
    input = withTwitchUserGroupFields(
      withTwitchUserActivityFields(input, { status: "available", ...history }),
      groups,
    );
  }
  const policy =
    typeof input.fields.rewardId === "string"
      ? yield* readTwitchRewardPolicy(orm, channelId, input.fields.rewardId)
      : undefined;
  if (
    policy?.subscriberOnly &&
    (input.fields.subscription_status !== "available" ||
      input.fields.isSubscribed !== true)
  )
    return {
      type: "rejected",
      input,
      reason:
        input.fields.subscription_status === "available"
          ? "reward-subscriber-only"
          : "reward-subscription-unavailable",
    } satisfies SourceAdmission;
  return {
    type: "accepted",
    input,
    bypassQueue: policy?.bypassQueue ?? false,
  } satisfies SourceAdmission;
});
