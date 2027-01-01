import * as Schema from "effect/Schema";
export const kickViewerCountEvent = "stream3.kick.viewer_count.updated";
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const KickViewerCountRangeSchema = Schema.Struct({
  min: Schema.optional(count),
  max: Schema.optional(count),
}).check(
  Schema.makeFilter(
    (range) =>
      range.min === undefined ||
      range.max === undefined ||
      range.min <= range.max,
    { message: "Minimum viewers must not exceed maximum viewers." },
  ),
);
export type KickViewerCountRange = typeof KickViewerCountRangeSchema.Type;
/** Streamer.bot's max-only filter means exact count, rather than an upper bound. */
export function matchesKickViewerCount(
  range: KickViewerCountRange,
  value: unknown,
): boolean {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    return false;
  if (range.min === undefined)
    return range.max === undefined || value === range.max;
  return value >= range.min && (range.max === undefined || value <= range.max);
}
export const kickViewerCountExample = {
  account_id: "123",
  broadcaster_user_id: "123",
  viewer_count: 42,
  previous_viewer_count: 40,
  observed_at: "2026-10-23T12:00:00Z",
  observation_kind: "poll",
};
export const kickViewerCountFieldLabels: Record<
  keyof typeof kickViewerCountExample,
  string
> = {
  account_id: "Account ID",
  broadcaster_user_id: "Broadcaster ID",
  viewer_count: "Viewers",
  previous_viewer_count: "Previous viewers",
  observed_at: "Observed at",
  observation_kind: "Observation kind",
};
