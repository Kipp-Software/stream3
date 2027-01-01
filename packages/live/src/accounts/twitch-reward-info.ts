import {
  TwitchRewardInfoResultSchema,
  type AccountConnection,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const integer = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
);
const identity = Schema.Struct({ id, broadcaster_id: id });
const reward = Schema.Struct({
  id,
  broadcaster_id: id,
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(45)),
  prompt: Schema.String.check(Schema.isMaxLength(200)),
  background_color: Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/)),
  cost: integer.check(Schema.isGreaterThanOrEqualTo(1)),
  is_enabled: Schema.Boolean,
  is_paused: Schema.Boolean,
  should_redemptions_skip_request_queue: Schema.Boolean,
  max_per_stream_setting: Schema.Struct({
    is_enabled: Schema.Boolean,
    max_per_stream: integer,
  }),
  max_per_user_per_stream_setting: Schema.Struct({
    is_enabled: Schema.Boolean,
    max_per_user_per_stream: integer,
  }),
  global_cooldown_setting: Schema.Struct({
    is_enabled: Schema.Boolean,
    global_cooldown_seconds: integer,
  }),
});
export class TwitchRewardInfoError extends RequestError {
  readonly outcome = "failure" as const;
  constructor(_outcome: "failure" | "unknown", message: string) {
    super(message);
  }
}
export function rewardInfoFailure(error: unknown): never {
  if (error instanceof TwitchRewardInfoError) throw error;
  throw new TwitchRewardInfoError(
    "failure",
    "Could not read Twitch reward information. Check the reward, connection, and redemption permissions before trying again.",
  );
}
export function decodeManageableRewardIds(
  payload: unknown,
  accountId: string,
): ReadonlySet<string> {
  const { data } = Schema.decodeUnknownSync(
    Schema.Struct({
      data: Schema.Array(identity).check(Schema.isMaxLength(50)),
    }),
  )(payload);
  const ids = new Set<string>();
  for (const row of data) {
    if (row.broadcaster_id !== accountId || ids.has(row.id))
      throw new TwitchRewardInfoError(
        "failure",
        "Twitch returned invalid reward ownership information.",
      );
    ids.add(row.id);
  }
  return ids;
}
export function projectTwitchRewardInfo(
  payload: unknown,
  accountId: string,
  rewardId: string,
  manageable: ReadonlySet<string>,
): AutomationPlatformResult {
  const { data } = Schema.decodeUnknownSync(
    Schema.Struct({
      data: Schema.Array(reward).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(1),
      ),
    }),
  )(payload);
  const row = data[0]!;
  if (row.broadcaster_id !== accountId || row.id !== rewardId)
    throw new TwitchRewardInfoError(
      "failure",
      "Twitch returned a different reward or channel.",
    );
  const effective = (enabled: boolean, value: number) => {
    if (enabled && value < 1)
      throw new TwitchRewardInfoError(
        "failure",
        "Twitch returned an invalid enabled reward limit.",
      );
    return enabled ? value : 0;
  };
  return Schema.decodeUnknownSync(TwitchRewardInfoResultSchema)({
    rewardBackgroundColor: row.background_color,
    rewardCost: row.cost,
    rewardEnabled: row.is_enabled,
    rewardGlobalCooldown: effective(
      row.global_cooldown_setting.is_enabled,
      row.global_cooldown_setting.global_cooldown_seconds,
    ),
    rewardId: row.id,
    rewardIsOurs: manageable.has(row.id),
    rewardMaxPerStream: effective(
      row.max_per_stream_setting.is_enabled,
      row.max_per_stream_setting.max_per_stream,
    ),
    rewardMaxPerUserPerStream: effective(
      row.max_per_user_per_stream_setting.is_enabled,
      row.max_per_user_per_stream_setting.max_per_user_per_stream,
    ),
    rewardPaused: row.is_paused,
    rewardPrompt: row.prompt,
    rewardSkipRequestQueue: row.should_redemptions_skip_request_queue,
    rewardTitle: row.title,
  });
}
export async function executeTwitchRewardInfo(
  account: AccountConnection,
  rewardId: string,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<AutomationPlatformResult> {
  Schema.decodeUnknownSync(id)(rewardId);
  if (!account.accountId)
    throw new TwitchRewardInfoError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  if (
    !account.scopes.some(
      (scope) =>
        scope === "channel:read:redemptions" ||
        scope === "channel:manage:redemptions",
    )
  )
    throw new TwitchRewardInfoError(
      "failure",
      "Reconnect Twitch in Connections to grant redemption read or management access.",
    );
  check();
  const endpoint = (query: Record<string, string>) =>
    `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: account.accountId!, ...query })}`;
  const manageable = decodeManageableRewardIds(
    await request(endpoint({ only_manageable_rewards: "true" })),
    account.accountId,
  );
  check();
  const result = await request(endpoint({ id: rewardId }));
  check();
  return projectTwitchRewardInfo(
    result,
    account.accountId,
    rewardId,
    manageable,
  );
}
