import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
export const commands = sqliteTable("commands", {
  owner: text({ enum: ["host", "broadcast"] })
    .notNull()
    .default("host"),
  id: text().primaryKey(),
  fingerprint: text().notNull(),
  status: text({
    enum: ["pending", "complete", "failed", "interrupted"],
  }).notNull(),
  result: text({ mode: "json" }).$type<unknown>().notNull(),
  created: integer().notNull(),
});
