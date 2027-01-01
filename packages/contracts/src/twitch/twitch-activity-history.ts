import * as Schema from "effect/Schema";

const instant = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: 8640000000000000 }),
);
export const TwitchActivityHistorySnapshotSchema = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("available"),
    lastActiveAt: Schema.optional(instant),
    previousActiveAt: Schema.optional(instant),
  }).check(
    Schema.makeFilter(
      (value) =>
        value.previousActiveAt === undefined ||
        (value.lastActiveAt !== undefined &&
          value.previousActiveAt < value.lastActiveAt),
    ),
  ),
  Schema.Struct({
    status: Schema.Literal("unavailable"),
    lastActiveAt: Schema.optional(Schema.Never),
    previousActiveAt: Schema.optional(Schema.Never),
  }),
]);
export type TwitchActivityHistorySnapshot =
  typeof TwitchActivityHistorySnapshotSchema.Type;
export const TwitchActivityHistoryTimeSchema = Schema.String.check(
  Schema.isMaxLength(27),
  Schema.makeFilter((value) => {
    const instant = Date.parse(value);
    return (
      Number.isSafeInteger(instant) &&
      instant >= 0 &&
      new Date(instant).toISOString() === value
    );
  }),
);
export const TwitchActivityHistoryStatusSchema = Schema.Literals([
  "available",
  "unavailable",
]);
/** Older stored results may omit status; newly projected snapshots always supply it. */
export function twitchActivityHistoryFieldsMatch(
  status: "available" | "unavailable" | undefined,
  last: string | undefined,
  previous: string | undefined,
): boolean {
  return (
    (status === "available" ||
      (last === undefined && previous === undefined)) &&
    (previous === undefined ||
      (last !== undefined && Date.parse(previous) < Date.parse(last)))
  );
}
export function twitchActivityHistoryFields(
  snapshot: TwitchActivityHistorySnapshot,
  prefix: "user" | "target",
): {
  activity_history_status: "available" | "unavailable";
  userLastActive?: string;
  userPreviousActive?: string;
  targetLastActive?: string;
  targetPreviousActive?: string;
} {
  const value = Schema.decodeUnknownSync(TwitchActivityHistorySnapshotSchema)(
    snapshot,
  );
  return Object.freeze({
    activity_history_status: value.status,
    ...(value.status !== "available" || value.lastActiveAt === undefined
      ? {}
      : {
          [`${prefix}LastActive`]: new Date(value.lastActiveAt).toISOString(),
        }),
    ...(value.status !== "available" || value.previousActiveAt === undefined
      ? {}
      : {
          [`${prefix}PreviousActive`]: new Date(
            value.previousActiveAt,
          ).toISOString(),
        }),
  });
}
