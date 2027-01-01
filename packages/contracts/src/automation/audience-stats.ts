import * as Schema from "effect/Schema";

export const observedHistoryUserLimit = 5_000_000;
export const audienceRosterLimit = 100_000;
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const date = Schema.NullOr(count);
const participation = {
  watchMinutes: count,
  messages: count,
  firstSeenAt: date,
  lastSeenAt: date,
  firstChatAt: date,
  lastChatAt: date,
};
export const StreamAttendanceSchema = Schema.Struct({
  streamId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
  ...participation,
});
export const AudienceStatsSchema = Schema.Struct({
  lifetime: Schema.Struct({ ...participation, streamsAttended: count }),
  currentStream: Schema.NullOr(StreamAttendanceSchema),
});
export const AudienceHistorySchema = Schema.Struct({
  entries: Schema.Array(StreamAttendanceSchema).check(Schema.isMaxLength(50)),
  nextCursor: Schema.NullOr(count),
});
export type AudienceStats = typeof AudienceStatsSchema.Type;
export type AudienceHistory = typeof AudienceHistorySchema.Type;
export type StreamAttendance = typeof StreamAttendanceSchema.Type;
