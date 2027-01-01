import { OperationError } from "@stream3/workflows/errors";
import {
  resolveTwitchRewardCooldown,
  twitchRewardCooldownSum,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchRewardCooldownOperation,
  type TwitchRewardCooldownPlan,
  type TwitchRewardCooldownRead,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const integer = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
);
const reward = Schema.Struct({
  id,
  broadcaster_id: id,
  global_cooldown_setting: Schema.Struct({
    is_enabled: Schema.Boolean,
    global_cooldown_seconds: integer,
  }),
});
export class TwitchRewardCooldownError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function rewardCooldownFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 200) return { acknowledged: true };
    if ([400, 401, 403, 404].includes(state.status))
      throw new TwitchRewardCooldownError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize reward updates."
          : `Twitch rejected the reward cooldown update (HTTP ${state.status}). Check the reward and application ownership before trying again.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchRewardCooldownError(
      "unknown",
      "Twitch did not confirm the reward cooldown update. Check the reward before trying again.",
    );
  if (error instanceof TwitchRewardCooldownError) throw error;
  throw new TwitchRewardCooldownError(
    "failure",
    "The reward cooldown update could not be prepared. Check the value, reward, connection, and management permissions.",
  );
}
export function projectTwitchRewardCooldown(
  payload: unknown,
  accountId: string,
  rewardId: string,
): TwitchRewardCooldownRead {
  const { data } = Schema.decodeUnknownSync(
    Schema.Struct({
      data: Schema.Array(reward).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(1),
      ),
    }),
  )(payload);
  const row = data[0]!;
  if (row.id !== rewardId || row.broadcaster_id !== accountId)
    throw new TwitchRewardCooldownError(
      "failure",
      "Twitch returned a different reward or channel.",
    );
  const { is_enabled: enabled, global_cooldown_seconds: configuredSeconds } =
    row.global_cooldown_setting;
  if (enabled && configuredSeconds < 1)
    throw new TwitchRewardCooldownError(
      "failure",
      "Twitch returned an invalid enabled reward cooldown.",
    );
  return {
    accountId,
    rewardId,
    enabled,
    configuredSeconds,
    effectiveSeconds: enabled ? configuredSeconds : 0,
  };
}
export function rewardCooldownReadFailure(error: unknown): never {
  if (error instanceof TwitchRewardCooldownError && error.outcome === "failure")
    throw error;
  throw new TwitchRewardCooldownError(
    "failure",
    "Could not read the reward cooldown. Check the reward, connection, and redemption permissions.",
  );
}
export async function readTwitchRewardCooldown(
  account: AccountConnection,
  rewardId: string,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<TwitchRewardCooldownRead> {
  if (
    !account.accountId ||
    !account.scopes.some(
      (scope) =>
        scope === "channel:read:redemptions" ||
        scope === "channel:manage:redemptions",
    )
  )
    throw new TwitchRewardCooldownError(
      "failure",
      "Reconnect Twitch in Connections to grant redemption read or management access.",
    );
  Schema.decodeUnknownSync(id)(rewardId);
  check();
  const payload = await request(
    `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: account.accountId, id: rewardId, only_manageable_rewards: "true" })}`,
  );
  check();
  return projectTwitchRewardCooldown(payload, account.accountId, rewardId);
}
export async function executeTwitchRewardCooldown(
  account: AccountConnection,
  operation: TwitchRewardCooldownOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (plan: TwitchRewardCooldownPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchRewardCooldownError(
      "failure",
      "Run reward cooldown updates as an automation.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("channel:manage:redemptions")
  )
    throw new TwitchRewardCooldownError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:redemptions.",
    );
  const accountId = account.accountId;
  const rewardId = Schema.decodeUnknownSync(id)(operation.rewardId);
  const value = resolveTwitchRewardCooldown(operation.seconds, operation.mode);
  const endpoint = `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: accountId, id: rewardId })}`;
  const common = {
    kind: "twitch-reward-cooldown",
    account_id: accountId,
    reward_id: rewardId,
  } as const;
  let plan: TwitchRewardCooldownPlan;
  switch (operation.mode) {
    case "set":
      plan = { ...common, mode: "set", desired: value };
      break;
    case "add": {
      check();
      const initial = projectTwitchRewardCooldown(
        await request(`${endpoint}&only_manageable_rewards=true`),
        accountId,
        rewardId,
      );
      check();
      plan = {
        ...common,
        mode: "add",
        initial_enabled: initial.enabled,
        initial_value: initial.configuredSeconds,
        delta: value,
        desired: twitchRewardCooldownSum(initial.configuredSeconds, value),
      };
      break;
    }
  }
  await prepare({ ...plan });
  check();
  await request(endpoint, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      plan.desired === 0
        ? { is_global_cooldown_enabled: false }
        : {
            is_global_cooldown_enabled: true,
            global_cooldown_seconds: plan.desired,
          },
    ),
  });
  return { acknowledged: true };
}
