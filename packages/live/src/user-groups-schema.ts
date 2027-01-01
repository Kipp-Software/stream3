import {
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";
export const userGroups = sqliteTable(
  "user_groups",
  {
    id: text().primaryKey(),
    revision: integer().notNull(),
    name: text().notNull(),
  },
  (table) => [uniqueIndex("user_groups_name").on(table.name)],
);
export const userGroupMembers = sqliteTable(
  "user_group_members",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => userGroups.id, { onDelete: "cascade" }),
    platform: text().notNull(),
    userId: text("user_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.groupId, table.platform, table.userId] }),
    index("user_group_members_platform_user").on(
      table.platform,
      table.userId,
      table.groupId,
    ),
  ],
);
