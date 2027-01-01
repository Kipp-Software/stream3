const optionalTwitchConditions: Readonly<Record<string, readonly string[]>> = {
  "channel.raid": ["from_broadcaster_user_id", "to_broadcaster_user_id"],
  "channel.custom_power_up_redemption.add": ["reward_id"],
  "channel.channel_points_custom_reward.update": ["reward_id"],
  "channel.channel_points_custom_reward.remove": ["reward_id"],
  "channel.channel_points_custom_reward_redemption.add": ["reward_id"],
  "channel.channel_points_custom_reward_redemption.update": ["reward_id"],
};
/** Preserves subscription identity while omitting empty optional filters */
export function twitchSubscriptionKey(value: unknown): string {
  if (
    !value ||
    typeof value !== "object" ||
    !("type" in value) ||
    !("version" in value) ||
    !("condition" in value) ||
    typeof value.type !== "string" ||
    !value.type ||
    value.type.length > 200 ||
    typeof value.version !== "string" ||
    !value.version ||
    value.version.length > 20 ||
    !value.condition ||
    typeof value.condition !== "object" ||
    Array.isArray(value.condition)
  )
    throw Error("Invalid Twitch subscription tuple.");
  const optional = optionalTwitchConditions[value.type];
  const entries = Object.entries(value.condition).filter(
    ([key, item]) =>
      !(
        (item === "" || (key === "reward_id" && item === null)) &&
        optional?.includes(key)
      ),
  );
  if (
    !entries.length ||
    entries.length > 10 ||
    entries.some(
      ([key, item]) =>
        key.length > 100 ||
        typeof item !== "string" ||
        !item ||
        item.length > 512,
    )
  )
    throw Error("Invalid Twitch subscription condition.");
  return JSON.stringify([
    value.type,
    value.version,
    entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  ]);
}
