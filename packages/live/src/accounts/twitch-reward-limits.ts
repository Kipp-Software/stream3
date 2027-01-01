import { OperationError } from "@stream3/workflows/errors";
import {
  resolveTwitchRewardRedeems,
  twitchRewardLimitSum,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchRewardLimitOperation,
  type TwitchRewardLimitPlan,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const integer = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
);
const stream = Schema.Struct({
  id,
  broadcaster_id: id,
  max_per_stream_setting: Schema.Struct({
    is_enabled: Schema.Boolean,
    max_per_stream: integer,
  }),
});
const user = Schema.Struct({
  id,
  broadcaster_id: id,
  max_per_user_per_stream_setting: Schema.Struct({
    is_enabled: Schema.Boolean,
    max_per_user_per_stream: integer,
  }),
});
export class TwitchRewardLimitError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function rewardLimitFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 200) return { acknowledged: true };
    if ([400, 401, 403, 404].includes(state.status))
      throw new TwitchRewardLimitError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize reward updates."
          : `Twitch rejected the reward limit update (HTTP ${state.status}). Check the reward and application ownership before trying again.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchRewardLimitError(
      "unknown",
      "Twitch did not confirm the reward limit update. Check the reward before trying again.",
    );
  if (error instanceof TwitchRewardLimitError) throw error;
  throw new TwitchRewardLimitError(
    "failure",
    "The reward limit update could not be prepared. Check the value, reward, connection, and management permissions.",
  );
}
export function projectTwitchRewardLimit(
  payload: unknown,
  accountId: string,
  rewardId: string,
  action: "stream" | "user",
): { enabled: boolean; value: number } {
  const { data } = Schema.decodeUnknownSync(
    Schema.Struct({
      data: Schema.Array(action === "stream" ? stream : user).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(1),
      ),
    }),
  )(payload);
  const row = data[0]!;
  if (row.id !== rewardId || row.broadcaster_id !== accountId)
    throw new TwitchRewardLimitError(
      "failure",
      "Twitch returned a different reward or channel.",
    );
  const initial =
    "max_per_stream_setting" in row
      ? {
          enabled: row.max_per_stream_setting.is_enabled,
          value: row.max_per_stream_setting.max_per_stream,
        }
      : {
          enabled: row.max_per_user_per_stream_setting.is_enabled,
          value: row.max_per_user_per_stream_setting.max_per_user_per_stream,
        };
  if (initial.enabled && initial.value < 1)
    throw new TwitchRewardLimitError(
      "failure",
      "Twitch returned an invalid enabled reward limit.",
    );
  return initial;
}
export async function executeTwitchRewardLimit(
  account: AccountConnection,
  operation: TwitchRewardLimitOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (plan: TwitchRewardLimitPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchRewardLimitError(
      "failure",
      "Run reward limit updates as an automation.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("channel:manage:redemptions")
  )
    throw new TwitchRewardLimitError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:redemptions.",
    );
  const accountId = account.accountId;
  const rewardId = Schema.decodeUnknownSync(id)(operation.rewardId);
  const value = resolveTwitchRewardRedeems(operation.redeems, operation.mode);
  const action = operation.type === "reward-max-per-stream" ? "stream" : "user";
  const endpoint = `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: accountId, id: rewardId })}`;
  const common = {
    kind: "twitch-reward-limit",
    action,
    account_id: accountId,
    reward_id: rewardId,
  } as const;
  let plan: TwitchRewardLimitPlan;
  switch (operation.mode) {
    case "set":
      plan = { ...common, mode: "set", desired: value };
      break;
    case "add": {
      check();
      const initial = projectTwitchRewardLimit(
        await request(`${endpoint}&only_manageable_rewards=true`),
        accountId,
        rewardId,
        action,
      );
      check();
      plan = {
        ...common,
        mode: "add",
        initial_enabled: initial.enabled,
        initial_value: initial.value,
        delta: value,
        desired: twitchRewardLimitSum(initial.value, value),
      };
      break;
    }
  }
  await prepare({ ...plan });
  check();
  const keys =
    action === "stream"
      ? { flag: "is_max_per_stream_enabled", value: "max_per_stream" }
      : {
          flag: "is_max_per_user_per_stream_enabled",
          value: "max_per_user_per_stream",
        };
  await request(endpoint, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      plan.desired === 0
        ? { [keys.flag]: false }
        : { [keys.flag]: true, [keys.value]: plan.desired },
    ),
  });
  return { acknowledged: true };
}
