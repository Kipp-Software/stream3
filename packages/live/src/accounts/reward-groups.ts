import { randomUUID } from "node:crypto";
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  RewardGroupSchema,
  RewardGroupSummarySchema,
  type RewardGroup,
  type RewardGroupSummary,
  type RewardGroupSave as GroupSaveInput,
  type RewardCounterProvider,
  type TwitchRewardBaselineSettings,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  rewardGroups as groups,
  rewardGroupMembers as members,
} from "./reward-groups-schema.ts";
type LocalSettings = NonNullable<TwitchRewardBaselineSettings["local"]>;
export function snapshotTwitchRewardGroups(
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  clientId: string,
  rewardId: string,
) {
  return Effect.gen(function* () {
    const rows = yield* db
      .select({ id: groups.id, revision: groups.revision })
      .from(members)
      .innerJoin(groups, eq(groups.id, members.groupId))
      .where(
        and(
          eq(members.provider, "twitch"),
          eq(members.accountId, accountId),
          eq(members.clientId, clientId),
          eq(members.rewardId, rewardId),
        ),
      )
      .limit(2);
    if (rows.length > 1)
      throw new RequestError(
        "Reward belongs to more than one local group.",
        409,
      );
    return rows;
  });
}
export function restoreTwitchRewardGroups(
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  clientId: string,
  rewardId: string,
  selected: LocalSettings["groups"],
) {
  return Effect.gen(function* () {
    if (selected.length > 1)
      throw new RequestError(
        "A reward can belong to at most one group per application.",
        409,
      );
    const current = yield* snapshotTwitchRewardGroups(
      db,
      accountId,
      clientId,
      rewardId,
    );
    for (const target of selected) {
      const row = yield* db
        .select()
        .from(groups)
        .where(eq(groups.id, target.id))
        .get();
      if (
        !row ||
        row.provider !== "twitch" ||
        row.accountId !== accountId ||
        row.clientId !== clientId ||
        row.revision !== target.revision
      )
        throw new RequestError(
          "Captured reward group changed or was removed. Capture a new baseline before resetting local settings.",
          409,
        );
      if (current[0]?.id !== target.id) {
        const size = yield* db
          .select({ value: count() })
          .from(members)
          .where(eq(members.groupId, target.id))
          .get();
        if ((size?.value ?? 0) >= 50)
          throw new RequestError(
            "Captured reward group is full (50 rewards).",
            409,
          );
      }
    }
    if (current[0]?.id === selected[0]?.id) return;
    yield* db
      .delete(members)
      .where(
        and(
          eq(members.provider, "twitch"),
          eq(members.accountId, accountId),
          eq(members.clientId, clientId),
          eq(members.rewardId, rewardId),
        ),
      )
      .run();
    const changed = new Set([
      ...current.map((row) => row.id),
      ...selected.map((row) => row.id),
    ]);
    for (const target of selected) {
      const row = yield* db
        .select({
          position:
            sql<number>`coalesce(max(${members.position}),-1) + 1`.mapWith(
              Number,
            ),
        })
        .from(members)
        .where(eq(members.groupId, target.id))
        .get();
      const position = row?.position ?? 0;
      if (!Number.isSafeInteger(position) || position < 0)
        throw new RequestError("Reward group ordering range exhausted.", 409);
      yield* db
        .insert(members)
        .values({
          provider: "twitch",
          groupId: target.id,
          accountId,
          clientId,
          rewardId,
          position,
        })
        .run();
    }
    for (const id of changed) {
      const row = yield* db
        .select({ revision: groups.revision })
        .from(groups)
        .where(eq(groups.id, id))
        .get();
      if (!row || row.revision === Number.MAX_SAFE_INTEGER)
        throw new RequestError("Reward group revision range exhausted.", 409);
      yield* db
        .update(groups)
        .set({ revision: row.revision + 1 })
        .where(eq(groups.id, id))
        .run();
    }
  });
}
export type RewardGroupSave = Omit<GroupSaveInput, "expectedIdentity"> & {
  provider: RewardCounterProvider;
  accountId: string;
  clientId: string;
};
export interface RewardGroupHooks {
  list(): Promise<RewardGroupSummary[]>;
  get(id: string): Promise<RewardGroup>;
  find(
    accountId: string,
    clientId: string,
    name: string,
    provider: RewardCounterProvider,
  ): Promise<RewardGroup>;
  save(input: RewardGroupSave, isCurrent: () => boolean): Promise<RewardGroup>;
  forget(id: string, revision: number): Promise<{ forgotten: true }>;
}
function fence(current: () => boolean) {
  if (!current())
    throw new RequestError(
      "The account or group save request changed. Refresh before saving.",
      409,
    );
}
export function makeRewardGroups(orm: EffectSQLiteNodeDatabase) {
  const read = (db: EffectSQLiteNodeDatabase, id: string) =>
    Effect.gen(function* () {
      const row = yield* db
        .select()
        .from(groups)
        .where(eq(groups.id, id))
        .get();
      if (!row)
        throw new RequestError(
          "Reward group no longer exists. Refresh groups.",
          404,
        );
      const values = yield* db
        .select({ id: members.rewardId })
        .from(members)
        .where(eq(members.groupId, id))
        .orderBy(asc(members.position))
        .limit(51);
      return Schema.decodeUnknownSync(RewardGroupSchema)({
        ...row,
        rewardIds: values.map((value) => value.id),
      });
    });
  return {
    list: () =>
      workflow(
        Effect.gen(function* () {
          const rows = yield* orm
            .select({
              provider: groups.provider,
              id: groups.id,
              revision: groups.revision,
              accountId: groups.accountId,
              clientId: groups.clientId,
              name: groups.name,
              memberCount:
                sql<number>`(select count(*) from twitch_reward_group_members where group_id = ${groups.id})`.mapWith(
                  Number,
                ),
            })
            .from(groups)
            .orderBy(
              asc(groups.accountId),
              asc(groups.clientId),
              asc(groups.name),
            )
            .limit(257);
          if (rows.length > 256)
            throw new RequestError(
              "Reward group storage exceeds its limit.",
              409,
            );
          return rows.map((row) =>
            Schema.decodeUnknownSync(RewardGroupSummarySchema)(row),
          );
        }),
      ),
    get: (id: string) => workflow(orm.transaction((db) => read(db, id))),
    find: (
      accountId: string,
      clientId: string,
      name: string,
      provider: RewardCounterProvider,
    ) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            const row = yield* db
              .select({ id: groups.id })
              .from(groups)
              .where(
                and(
                  eq(groups.provider, provider),
                  eq(groups.accountId, accountId),
                  eq(groups.clientId, clientId),
                  eq(groups.name, name),
                ),
              )
              .get();
            if (!row)
              throw new RequestError(
                "No reward group matches this exact name for the current account and application.",
                404,
              );
            return yield* read(db, row.id);
          }),
        ),
      ),
    save: (input: RewardGroupSave, isCurrent: () => boolean) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            fence(isCurrent);
            let prior: RewardGroup | undefined;
            if (input.expected) {
              prior = yield* read(db, input.expected.groupId);
              if (prior.revision !== input.expected.revision)
                throw new RequestError(
                  "Reward group changed. Refresh before saving.",
                  409,
                );
              if (
                prior.provider !== input.provider ||
                prior.accountId !== input.accountId ||
                prior.clientId !== input.clientId
              )
                throw new RequestError(
                  "Reward group belongs to another account or application.",
                  409,
                );
            } else {
              const total = yield* db
                .select({ value: count() })
                .from(groups)
                .get();
              if ((total?.value ?? 0) >= 256)
                throw new RequestError(
                  "Reward group storage is full. Forget an unused group first.",
                  409,
                );
            }
            const value = Schema.decodeUnknownSync(RewardGroupSchema)({
              id: prior?.id ?? randomUUID(),
              revision: (prior?.revision ?? 0) + 1,
              provider: input.provider,
              accountId: input.accountId,
              clientId: input.clientId,
              name: input.name,
              rewardIds: input.rewardIds
                .map((id) =>
                  input.provider === "kick" ? id.toUpperCase() : id,
                )
                .sort(),
            });
            const named = yield* db
              .select({ id: groups.id })
              .from(groups)
              .where(
                and(
                  eq(groups.provider, value.provider),
                  eq(groups.accountId, value.accountId),
                  eq(groups.clientId, value.clientId),
                  eq(groups.name, value.name),
                ),
              )
              .get();
            if (named && named.id !== value.id)
              throw new RequestError(
                "A reward group already uses this exact name.",
                409,
              );
            if (value.rewardIds.length) {
              const conflicts = yield* db
                .select({ groupId: members.groupId, name: groups.name })
                .from(members)
                .innerJoin(groups, eq(groups.id, members.groupId))
                .where(
                  and(
                    eq(members.provider, value.provider),
                    eq(members.accountId, value.accountId),
                    eq(members.clientId, value.clientId),
                    inArray(members.rewardId, [...value.rewardIds]),
                  ),
                );
              const conflict = conflicts.find(
                (row) => row.groupId !== value.id,
              );
              if (conflict)
                throw new RequestError(
                  `A selected reward belongs to group '${conflict.name}'. Remove it there and save before adding it here.`,
                  409,
                );
            }
            const row = {
              provider: value.provider,
              id: value.id,
              revision: value.revision,
              accountId: value.accountId,
              clientId: value.clientId,
              name: value.name,
            };
            if (prior) {
              const updated = yield* db
                .update(groups)
                .set(row)
                .where(
                  and(
                    eq(groups.id, prior.id),
                    eq(groups.revision, prior.revision),
                  ),
                )
                .returning({ id: groups.id });
              if (updated.length !== 1)
                throw new RequestError(
                  "Reward group changed. Refresh before saving.",
                  409,
                );
              yield* db.delete(members).where(eq(members.groupId, value.id));
            } else yield* db.insert(groups).values(row);
            if (value.rewardIds.length)
              yield* db.insert(members).values(
                value.rewardIds.map((rewardId, position) => ({
                  provider: value.provider,
                  groupId: value.id,
                  accountId: value.accountId,
                  clientId: value.clientId,
                  rewardId,
                  position,
                })),
              );
            fence(isCurrent);
            return value;
          }),
        ),
      ),
    forget: (id: string, revision: number) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            const row = yield* read(db, id);
            if (row.revision !== revision)
              throw new RequestError(
                "Reward group changed. Refresh before forgetting.",
                409,
              );
            yield* db.delete(members).where(eq(members.groupId, id));
            const removed = yield* db
              .delete(groups)
              .where(and(eq(groups.id, id), eq(groups.revision, revision)))
              .returning({ id: groups.id });
            if (removed.length !== 1)
              throw new RequestError(
                "Reward group changed. Refresh before forgetting.",
                409,
              );
            return { forgotten: true as const };
          }),
        ),
      ),
  };
}
