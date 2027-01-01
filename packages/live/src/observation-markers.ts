import { eq } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  ObsAutomationGapSchema,
  TwitchOperationalGapSchema,
} from "@stream3/contracts";
import { workflow, type DatabaseConnection } from "@stream3/workflows";

type Database = DatabaseConnection["Service"];
type Marker<G> = { active: boolean; gap: G | null };

/** Each feed has its own crash marker. No payloads or credentials are persisted. */
function markers<G>(name: string, gap: Schema.Decoder<G>) {
  const table = sqliteTable(name, {
    id: integer().primaryKey(),
    marker: text({ mode: "json" }).$type<Marker<G>>().notNull(),
  });
  return {
    table,
    decode: Schema.decodeUnknownSync(gap),
    read: (db: Database) =>
      workflow(
        db
          .select()
          .from(table)
          .where(eq(table.id, 1))
          .get()
          .pipe(Effect.map((row) => row?.marker)),
      ),
    save: (db: Database, marker: Marker<G>) =>
      workflow(
        db
          .insert(table)
          .values({ id: 1, marker })
          .onConflictDoUpdate({
            target: table.id,
            set: { marker },
          })
          .run(),
      ),
  };
}
export type ObservationMarkers<G> = ReturnType<typeof markers<G>>;
export const obsMarkers = markers(
  "obs_automation_intake",
  ObsAutomationGapSchema,
);
export const twitchMarkers = markers(
  "twitch_operational_intake",
  TwitchOperationalGapSchema,
);
