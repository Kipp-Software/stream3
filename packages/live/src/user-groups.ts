import { stageAutomationInputs } from "./automation/event-intake.ts";
import { createHash, randomUUID } from "node:crypto";
import { and, asc, count, eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  LocalUserGroupSchema,
  LocalUserGroupListSchema,
  type LocalUserGroup,
  type LocalUserGroupList,
  type LocalUserGroupSave,
  type AccountProvider,
  type UserGroupMutationOutcome,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  userGroups as groups,
  userGroupMembers as members,
} from "./user-groups-schema.ts";
export type UserGroupSelection = {
  group_id: string;
  group_revision: number;
  group_name: string;
  user_id: string;
  platform: AccountProvider;
};
export interface UserGroupHooks {
  list(): Promise<LocalUserGroupList>;
  groupsForUser(platform: AccountProvider, userId: string): Promise<string[]>;
  find(name: string): Promise<LocalUserGroup>;
  save(
    input: LocalUserGroupSave,
    current: () => boolean,
  ): Promise<LocalUserGroup>;
  delete(
    id: string,
    revision: number,
    current: () => boolean,
  ): Promise<{ deleted: true }>;
  contains(
    selection: UserGroupSelection,
    current: () => boolean,
  ): Promise<boolean>;
  mutate(
    plan: UserGroupSelection & {
      action: "add" | "remove";
      originChain?: readonly string[];
    },
    current: () => boolean,
  ): Promise<UserGroupMutationOutcome>;
}
const fence = (current: () => boolean) => {
  if (!current())
    throw new RequestError("User group request changed or was canceled.", 409);
};
export class UserGroupMembershipOverflowError extends RequestError {
  constructor() {
    super("Local user group membership exceeds its bound.", 503);
  }
}
/** Complete ordered local memberships; callable inside an owning receipt transaction. */
export const readUserGroupNames = (
  orm: EffectSQLiteNodeDatabase,
  platform: AccountProvider,
  userId: string,
) =>
  workflow(
    Effect.gen(function* () {
      const rows = yield* orm
        .select({ name: groups.name })
        .from(members)
        .innerJoin(groups, eq(members.groupId, groups.id))
        .where(and(eq(members.platform, platform), eq(members.userId, userId)))
        .orderBy(asc(groups.name))
        .limit(257);
      if (rows.length > 256) throw new UserGroupMembershipOverflowError();
      return rows.map((row) => row.name);
    }),
  );
export function makeUserGroups(orm: EffectSQLiteNodeDatabase) {
  const stage = (
    event: string,
    group: { id: string; name: string },
    affected: number,
    userId = "",
    platform = "",
    originChain: readonly string[] = [],
  ) =>
    stageAutomationInputs(orm, [
      {
        id: randomUUID(),
        type: "event",
        source: "automation",
        event,
        userId,
        valueTriggerChain: [...originChain],
        fields: {
          group_id: group.id,
          group_name: group.name,
          affected,
          user_id: userId,
          platform,
        },
      },
    ]);
  const projection = {
    id: groups.id,
    revision: groups.revision,
    name: groups.name,
    memberCount:
      sql<number>`(select count(*) from user_group_members where group_id = ${groups.id})`.mapWith(
        Number,
      ),
  };
  const read = (db: EffectSQLiteNodeDatabase, id: string) =>
    Effect.gen(function* () {
      const row = yield* db
        .select(projection)
        .from(groups)
        .where(eq(groups.id, id))
        .get();
      if (!row) throw new RequestError("User group no longer exists.", 404);
      return Schema.decodeUnknownSync(LocalUserGroupSchema)(row);
    });
  const selected = (db: EffectSQLiteNodeDatabase, value: UserGroupSelection) =>
    Effect.gen(function* () {
      const row = yield* read(db, value.group_id);
      if (
        row.revision !== value.group_revision ||
        row.name !== value.group_name
      )
        throw new RequestError(
          "User group changed. Run again with the current group name.",
          409,
        );
    });
  const memberWhere = (value: UserGroupSelection) =>
    and(
      eq(members.groupId, value.group_id),
      eq(members.platform, value.platform),
      eq(members.userId, value.user_id),
    );
  return {
    membership: ({
      platform,
      userId,
      groupName,
    }: {
      platform: AccountProvider;
      userId: string;
      groupName: string;
    }) =>
      workflow(
        Effect.gen(function* () {
          if (
            !userId.trim() ||
            userId.trim() !== userId ||
            groupName.trim() !== groupName
          )
            throw new RequestError(
              "Supply an exact viewer ID and an optional group name.",
              422,
            );
          const identity = and(
            eq(members.platform, platform),
            eq(members.userId, userId),
          );
          if (!groupName) {
            const row = yield* orm
              .select({ id: members.groupId })
              .from(members)
              .where(identity)
              .limit(1)
              .get();
            return { member: !!row };
          }
          const row = yield* orm
            .select({ id: members.userId })
            .from(groups)
            .leftJoin(members, and(eq(groups.id, members.groupId), identity))
            .where(eq(groups.name, groupName))
            .get();
          if (!row) throw new RequestError("User group no longer exists.", 404);
          return { member: row.id !== null };
        }),
      ),
    membersSnapshot: (name: string, cursor = "") =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            if (!name.trim() || name.length > 100)
              throw new RequestError(
                "Enter a group name up to 100 characters.",
                422,
              );
            const group = yield* db
              .select(projection)
              .from(groups)
              .where(eq(groups.name, name.trim()))
              .get();
            if (!group)
              throw new RequestError("User group no longer exists.", 404);
            const epoch = yield* db.get<{ version: number }>(
              sql`SELECT version FROM user_group_epochs WHERE group_id = ${group.id}`,
            );
            // Definition revisions stay stable across membership changes. Fence
            // both independently, including a remove/add with no count change.
            const prefix =
              createHash("sha256")
                .update(
                  JSON.stringify([
                    group.id,
                    group.revision,
                    epoch?.version ?? 0,
                  ]),
                )
                .digest("hex") + ".";
            const offset = cursor ? Number(cursor.slice(prefix.length)) : 0;
            if (
              cursor &&
              (cursor !== prefix + offset ||
                !Number.isSafeInteger(offset) ||
                offset < 40 ||
                offset >= 10000 ||
                offset % 40 !== 0)
            )
              throw new RequestError(
                "Group changed or cursor expired. Restart the member query.",
                409,
              );
            const rows = yield* db
              .select({ platform: members.platform, user_id: members.userId })
              .from(members)
              .where(eq(members.groupId, group.id))
              .orderBy(asc(members.platform), asc(members.userId))
              .limit(41)
              .offset(offset);
            return {
              group_id: group.id,
              group_name: group.name,
              count: Math.min(rows.length, 40),
              members: rows.slice(0, 40),
              ...(rows.length > 40
                ? { nextCursor: prefix + (offset + 40) }
                : {}),
            };
          }),
        ),
      ),

    groupsForUser: (platform: AccountProvider, userId: string) =>
      readUserGroupNames(orm, platform, userId),
    list: () =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            const records = yield* db
              .select(projection)
              .from(groups)
              .orderBy(asc(groups.name))
              .limit(257);
            const total = yield* db
              .select({ value: count() })
              .from(members)
              .get();
            return Schema.decodeUnknownSync(LocalUserGroupListSchema)({
              records,
              memberCount: total?.value ?? 0,
              limit: 256,
              memberLimit: 10000,
            });
          }),
        ),
      ),
    find: (name: string) =>
      workflow(
        Effect.gen(function* () {
          const row = yield* orm
            .select(projection)
            .from(groups)
            .where(eq(groups.name, name))
            .get();
          if (!row)
            throw new RequestError(
              "Create this exact user group before running the action.",
              404,
            );
          return Schema.decodeUnknownSync(LocalUserGroupSchema)(row);
        }),
      ),
    save: (input: LocalUserGroupSave, current: () => boolean) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            fence(current);
            const prior = input.expected
              ? yield* read(db, input.expected.groupId)
              : undefined;
            if (prior && prior.revision !== input.expected?.revision)
              throw new RequestError(
                "User group changed. Refresh before saving.",
                409,
              );
            if (!prior) {
              const total = yield* db
                .select({ value: count() })
                .from(groups)
                .get();
              if ((total?.value ?? 0) >= 256)
                throw new RequestError(
                  "User group limit reached. Delete an unused group first.",
                  409,
                );
            }
            const row = Schema.decodeUnknownSync(LocalUserGroupSchema)({
              id: prior?.id ?? randomUUID(),
              revision: (prior?.revision ?? 0) + 1,
              name: input.name,
              memberCount: prior?.memberCount ?? 0,
            });
            const named = yield* db
              .select({ id: groups.id })
              .from(groups)
              .where(eq(groups.name, row.name))
              .get();
            if (named && named.id !== row.id)
              throw new RequestError(
                "A user group already uses this exact name.",
                409,
              );
            const stored = {
              id: row.id,
              revision: row.revision,
              name: row.name,
            };
            if (prior)
              yield* db.update(groups).set(stored).where(eq(groups.id, row.id));
            else yield* db.insert(groups).values(stored);
            if (!prior) yield* stage("group.added", row, 0);
            fence(current);
            return row;
          }),
        ),
      ),
    delete: (id: string, revision: number, current: () => boolean) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            fence(current);
            const row = yield* read(db, id);
            if (row.revision !== revision)
              throw new RequestError(
                "User group changed. Refresh before deleting.",
                409,
              );
            yield* db.delete(members).where(eq(members.groupId, id));
            yield* db.delete(groups).where(eq(groups.id, id));
            yield* stage("group.removed", row, row.memberCount);
            fence(current);
            return { deleted: true as const };
          }),
        ),
      ),
    contains: (value: UserGroupSelection, current: () => boolean) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            fence(current);
            yield* selected(db, value);
            const member = yield* db
              .select({ id: members.userId })
              .from(members)
              .where(memberWhere(value))
              .get();
            fence(current);
            return !!member;
          }),
        ),
      ),
    mutate: (
      plan: UserGroupSelection & {
        action: "add" | "remove";
        originChain?: readonly string[];
      },
      current: () => boolean,
    ) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            fence(current);
            if (
              plan.originChain &&
              (plan.originChain.length > 64 ||
                plan.originChain.some((id) => !id || id.length > 100))
            )
              throw new RequestError(
                "Automation event chain exceeds its bounds.",
                409,
              );
            yield* selected(db, plan);
            const member = yield* db
              .select({ id: members.userId })
              .from(members)
              .where(memberWhere(plan))
              .get();
            if (plan.action === "add" && !member) {
              const total = yield* db
                .select({ value: count() })
                .from(members)
                .get();
              if ((total?.value ?? 0) >= 10000)
                throw new RequestError(
                  "User membership limit reached. Remove memberships or delete an unused group first.",
                  409,
                );
              yield* db.insert(members).values({
                groupId: plan.group_id,
                platform: plan.platform,
                userId: plan.user_id,
              });
            }
            if (plan.action === "remove" && member)
              yield* db.delete(members).where(memberWhere(plan));
            if (
              (plan.action === "add" && !member) ||
              (plan.action === "remove" && member)
            )
              yield* stage(
                plan.action === "add"
                  ? "group.users-added"
                  : "group.users-removed",
                { id: plan.group_id, name: plan.group_name },
                1,
                plan.user_id,
                plan.platform,
                plan.originChain,
              );
            fence(current);
            return (
              plan.action === "add"
                ? member
                  ? "already-present"
                  : "added"
                : member
                  ? "removed"
                  : "already-absent"
            ) satisfies UserGroupMutationOutcome;
          }),
        ),
      ),
    clear: (
      name: string,
      current: () => boolean,
      originChain: readonly string[] = [],
    ) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            fence(current);
            if (
              originChain.length > 64 ||
              originChain.some((id) => !id || id.length > 100)
            )
              throw new RequestError(
                "Automation event chain exceeds its bounds.",
                409,
              );
            const selected = yield* db
              .select({ id: groups.id })
              .from(groups)
              .where(eq(groups.name, name.trim()))
              .get();
            if (!selected)
              throw new RequestError("User group no longer exists.", 404);
            const row = yield* read(db, selected.id);
            yield* db.delete(members).where(eq(members.groupId, row.id));
            if (row.memberCount)
              yield* stage(
                "group.cleared",
                row,
                row.memberCount,
                "",
                "",
                originChain,
              );
            fence(current);
            return {
              group_id: row.id,
              group_name: row.name,
              affected: row.memberCount,
            };
          }),
        ),
      ),
  };
}
