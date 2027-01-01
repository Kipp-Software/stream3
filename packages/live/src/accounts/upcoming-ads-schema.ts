import { isProviderTimestamp } from "@stream3/providers/provider-time";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import * as Schema from "effect/Schema";
import { AutomationInputSchema } from "@stream3/contracts";
const minutes = Schema.Literals([1, 2, 3, 4, 5]);
const time = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
);
const timestamp = Schema.String.check(
  Schema.isMaxLength(64),
  Schema.makeFilter(isProviderTimestamp),
);
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
export const UpcomingCheckpointSchema = Schema.Struct({
  revision: time,
  schedule: Schema.NullOr(
    Schema.Struct({
      accountId: id,
      streamId: id,
      nextAdAt: timestamp,
      consumed: Schema.Array(minutes).check(
        Schema.isMaxLength(5),
        Schema.makeFilter((values) => new Set(values).size === values.length),
      ),
    }),
  ),
  pending: Schema.NullOr(
    Schema.Struct({
      input: AutomationInputSchema,
      observedAt: time,
      deadline: time,
      accountId: id,
      streamId: id,
      nextAdAt: timestamp,
      minutes,
    }).check(Schema.makeFilter((value) => value.deadline >= value.observedAt)),
  ),
  lastMissed: Schema.NullOr(
    Schema.Struct({
      at: time,
      minutes,
      reason: Schema.String.check(Schema.isMaxLength(2000)),
    }),
  ),
});
export type UpcomingCheckpoint = Schema.Schema.Type<
  typeof UpcomingCheckpointSchema
>;
export const twitchUpcomingAds = sqliteTable("twitch_upcoming_ads", {
  id: integer().primaryKey(),
  checkpoint: text({ mode: "json" }).$type<UpcomingCheckpoint>().notNull(),
});
