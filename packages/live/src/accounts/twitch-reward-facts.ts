import * as Schema from "effect/Schema";
import {
  TwitchRewardRedemptionFactsSchema,
  type AccountConnection,
  type TwitchRewardRedemptionFacts,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const facts = TwitchRewardRedemptionFactsSchema.fields;
const payload = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id,
      broadcaster_id: id,
      background_color: facts.backgroundColor,
      is_user_input_required: facts.requiresUserInput,
      should_redemptions_skip_request_queue: facts.skipsQueue,
      max_per_stream_setting: Schema.Struct({
        is_enabled: Schema.Boolean,
        max_per_stream: facts.maxPerStream,
      }),
      max_per_user_per_stream_setting: Schema.Struct({
        is_enabled: Schema.Boolean,
        max_per_user_per_stream: facts.maxPerUserPerStream,
      }),
      global_cooldown_setting: Schema.Struct({
        is_enabled: Schema.Boolean,
        global_cooldown_seconds: facts.globalCooldown,
      }),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});

export function projectTwitchRewardRedemptionFacts(
  value: unknown,
  accountId: string,
  rewardId: string,
): TwitchRewardRedemptionFacts {
  const row = Schema.decodeUnknownSync(payload)(value).data[0]!;
  if (row.broadcaster_id !== accountId || row.id !== rewardId)
    throw new RequestError(
      "Twitch returned a different reward or channel.",
      409,
    );
  const effective = (enabled: boolean, value: number) => {
    if (enabled && value === 0)
      throw new RequestError(
        "Twitch returned an invalid enabled reward limit.",
        409,
      );
    return enabled ? value : 0;
  };
  return Schema.decodeUnknownSync(TwitchRewardRedemptionFactsSchema)({
    backgroundColor: row.background_color,
    requiresUserInput: row.is_user_input_required,
    skipsQueue: row.should_redemptions_skip_request_queue,
    maxPerStream: effective(
      row.max_per_stream_setting.is_enabled,
      row.max_per_stream_setting.max_per_stream,
    ),
    maxPerUserPerStream: effective(
      row.max_per_user_per_stream_setting.is_enabled,
      row.max_per_user_per_stream_setting.max_per_user_per_stream,
    ),
    globalCooldown: effective(
      row.global_cooldown_setting.is_enabled,
      row.global_cooldown_setting.global_cooldown_seconds,
    ),
  });
}

/** The owning account read supplies scope fencing, sharing, deadline and cancellation. */
export async function readTwitchRewardRedemptionFacts(
  account: AccountConnection,
  rewardId: string,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<TwitchRewardRedemptionFacts> {
  if (
    account.provider !== "twitch" ||
    !account.accountId ||
    !account.scopes.some((scope) =>
      ["channel:read:redemptions", "channel:manage:redemptions"].includes(
        scope,
      ),
    )
  )
    throw new RequestError(
      "Reconnect Twitch to grant redemption read or management access.",
      409,
    );
  Schema.decodeUnknownSync(id)(rewardId);
  check();
  const result = await request(
    `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: account.accountId, id: rewardId })}`,
  );
  check();
  return projectTwitchRewardRedemptionFacts(
    result,
    account.accountId,
    rewardId,
  );
}
