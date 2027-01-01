import { OperationError, RequestError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  TwitchRewardBaselineSettingsSchema,
  type AccountConnection,
  type TwitchRewardBaselineSettings,
} from "@stream3/contracts";

const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const fields = TwitchRewardBaselineSettingsSchema.fields;
const payload = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id,
      broadcaster_id: id,
      title: fields.title,
      prompt: fields.prompt,
      cost: fields.cost,
      background_color: fields.background_color,
      is_enabled: fields.is_enabled,
      is_user_input_required: fields.is_user_input_required,
      is_paused: fields.is_paused,
      should_redemptions_skip_request_queue:
        fields.should_redemptions_skip_request_queue,
      max_per_stream_setting: Schema.Struct({
        is_enabled: Schema.Boolean,
        max_per_stream: fields.max_per_stream,
      }),
      max_per_user_per_stream_setting: Schema.Struct({
        is_enabled: Schema.Boolean,
        max_per_user_per_stream: fields.max_per_user_per_stream,
      }),
      global_cooldown_setting: Schema.Struct({
        is_enabled: Schema.Boolean,
        global_cooldown_seconds: fields.global_cooldown_seconds,
      }),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});
export class TwitchRewardBaselineError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function rewardBaselineFailure(error: unknown): never {
  if (error instanceof RequestError) throw error;
  throw new TwitchRewardBaselineError(
    "failure",
    "Could not capture the reward baseline. Refresh baselines to check the outcome before trying again.",
  );
}
export function projectTwitchRewardBaseline(
  value: unknown,
  accountId: string,
  rewardId: string,
): TwitchRewardBaselineSettings {
  const row = Schema.decodeUnknownSync(payload)(value).data[0]!;
  if (row.id !== rewardId || row.broadcaster_id !== accountId)
    throw new TwitchRewardBaselineError(
      "failure",
      "Twitch returned a different reward or channel.",
    );
  return Schema.decodeUnknownSync(TwitchRewardBaselineSettingsSchema)({
    title: row.title,
    prompt: row.prompt,
    cost: row.cost,
    background_color: row.background_color,
    is_enabled: row.is_enabled,
    is_user_input_required: row.is_user_input_required,
    is_paused: row.is_paused,
    should_redemptions_skip_request_queue:
      row.should_redemptions_skip_request_queue,
    is_max_per_stream_enabled: row.max_per_stream_setting.is_enabled,
    max_per_stream: row.max_per_stream_setting.max_per_stream,
    is_max_per_user_per_stream_enabled:
      row.max_per_user_per_stream_setting.is_enabled,
    max_per_user_per_stream:
      row.max_per_user_per_stream_setting.max_per_user_per_stream,
    is_global_cooldown_enabled: row.global_cooldown_setting.is_enabled,
    global_cooldown_seconds:
      row.global_cooldown_setting.global_cooldown_seconds,
  });
}
export async function readTwitchRewardBaseline(
  account: AccountConnection,
  rewardId: string,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<TwitchRewardBaselineSettings> {
  if (
    !account.accountId ||
    !account.scopes.some(
      (scope) =>
        scope === "channel:read:redemptions" ||
        scope === "channel:manage:redemptions",
    )
  )
    throw new TwitchRewardBaselineError(
      "failure",
      "Reconnect Twitch in Connections to grant redemption read or management access.",
    );
  Schema.decodeUnknownSync(id)(rewardId);
  check();
  const value = await request(
    `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: account.accountId, id: rewardId, only_manageable_rewards: "true" })}`,
  );
  check();
  return projectTwitchRewardBaseline(value, account.accountId, rewardId);
}
