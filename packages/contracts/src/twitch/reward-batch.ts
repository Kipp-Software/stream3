import * as Schema from "effect/Schema";
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: 50 }),
);
/** Successful bounded reward batches report request acknowledgement, not read-back state. */
export const RewardBatchResultSchema = Schema.Struct({
  acknowledged: Schema.Literal(true),
  selected_count: count,
  acknowledged_count: count,
}).check(
  Schema.makeFilter(
    (value) =>
      value.selected_count === value.acknowledged_count ||
      "Success must acknowledge every selected reward.",
  ),
);
export type RewardBatchResult = typeof RewardBatchResultSchema.Type;
export const rewardBatchResultCapacity = {
  acknowledged: false,
  selected_count: 50,
  acknowledged_count: 50,
};
export const rewardBatchExample = {
  acknowledged: true,
  selected_count: 2,
  acknowledged_count: 2,
} as const;
