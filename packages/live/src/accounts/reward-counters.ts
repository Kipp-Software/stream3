import { randomUUID } from "node:crypto";
import { and, asc, count, eq, gt, lt, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  RewardCounterSchema,
  RewardCounterReadSchema,
  RewardViewerPageSchema,
  RewardViewerResetPlanSchema,
  rewardViewerPageSize,
  type AutomationPlatformOperation,
  type RewardViewerResetPlan,
  TwitchRewardPolicySchema,
  rewardCounterPlanProvider,
  type RewardCounterProvider,
  RewardCounterResetPlanSchema,
  type RewardCounterResetPlan,
  type RewardCounter,
  type RewardCounterSave as CounterSaveInput,
  type TwitchRewardBaselineSettings,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { AutomationInputAdmissionError } from "../activity-journal.ts";
import {
  rewardCounters as counters,
  rewardCounterObservations as observations,
  rewardCounterUsers as users,
  twitchRewardPolicies as policies,
} from "./reward-counters-schema.ts";
type LocalSettings = NonNullable<TwitchRewardBaselineSettings["local"]>;
export function readTwitchRewardPolicy(
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  rewardId: string,
) {
  return Effect.gen(function* () {
    const row = yield* db
      .select({ policy: policies.policy })
      .from(policies)
      .where(
        and(eq(policies.accountId, accountId), eq(policies.rewardId, rewardId)),
      )
      .get();
    return row
      ? Schema.decodeUnknownSync(TwitchRewardPolicySchema)(row.policy)
      : { subscriberOnly: false, bypassQueue: false };
  });
}
export function snapshotTwitchRewardCounters(
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  rewardId: string,
) {
  return Effect.gen(function* () {
    const row = yield* db
      .select({
        persistTotal: counters.persistTotal,
        persistUsers: counters.persistUsers,
      })
      .from(counters)
      .where(
        and(
          eq(counters.provider, "twitch"),
          eq(counters.accountId, accountId),
          eq(counters.rewardId, rewardId),
        ),
      )
      .get();
    return {
      persistTotal: row?.persistTotal ?? false,
      persistUsers: row?.persistUsers ?? false,
      ...(yield* readTwitchRewardPolicy(db, accountId, rewardId)),
    };
  });
}
export function restoreTwitchRewardCounters(
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  rewardId: string,
  local: LocalSettings,
) {
  return Effect.gen(function* () {
    const row = yield* db
      .select()
      .from(counters)
      .where(
        and(
          eq(counters.provider, "twitch"),
          eq(counters.accountId, accountId),
          eq(counters.rewardId, rewardId),
        ),
      )
      .get();
    if (row)
      yield* db
        .update(counters)
        .set({
          persistTotal: local.persistTotal,
          persistUsers: local.persistUsers,
          revision: next(row.revision),
        })
        .where(eq(counters.id, row.id))
        .run();
    else {
      yield* capacity(db);
      yield* db
        .insert(counters)
        .values({
          id: randomUUID(),
          revision: 1,
          provider: "twitch",
          accountId,
          rewardId,
          persistTotal: local.persistTotal,
          persistUsers: local.persistUsers,
          totalEpoch: 1,
          userEpoch: 1,
          total: 0,
        })
        .run();
    }
    yield* db
      .insert(policies)
      .values({
        accountId,
        rewardId,
        policy: {
          subscriberOnly: local.subscriberOnly,
          bypassQueue: local.bypassQueue,
        },
      })
      .onConflictDoUpdate({
        target: [policies.accountId, policies.rewardId],
        set: {
          policy: {
            subscriberOnly: local.subscriberOnly,
            bypassQueue: local.bypassQueue,
          },
        },
      })
      .run();
  });
}
export type RewardCounterSave = Omit<CounterSaveInput, "expectedIdentity"> & {
  provider: RewardCounterProvider;
  accountId: string;
};
type ViewerRead = Extract<
  AutomationPlatformOperation,
  { type: "reward-viewers-list" | "reward-counter-get" }
>;
type ViewerReset = Extract<
  AutomationPlatformOperation,
  { type: "reward-viewer-reset" }
>;
export interface RewardCounterHooks {
  readViewer(
    operation: ViewerRead,
  ): Promise<
    typeof RewardCounterReadSchema.Type | typeof RewardViewerPageSchema.Type
  >;
  prepareViewerReset(operation: ViewerReset): Promise<RewardViewerResetPlan>;
  resetViewer(
    plan: RewardViewerResetPlan,
    isCurrent: () => boolean,
  ): Promise<{ reset: true; userId: string; cleared: number }>;
  prepareReset(
    accountId: string,
    rewardId: string,
    dimension: "total" | "users",
    provider: RewardCounterProvider,
  ): Promise<RewardCounterResetPlan>;
  reset(
    plan: RewardCounterResetPlan,
    isCurrent: () => boolean,
  ): Promise<{ reset: true }>;

  list(): Promise<RewardCounter[]>;
  save(
    input: RewardCounterSave,
    isCurrent: () => boolean,
  ): Promise<RewardCounter>;
  forget(
    id: string,
    revision: number,
    isCurrent: () => boolean,
  ): Promise<{ forgotten: true }>;
}
const decode = Schema.decodeUnknownSync(RewardCounterSchema);
const fields = {
  userCount:
    sql<number>`(select count(*) from twitch_reward_counter_users where counter_id = ${counters.id})`.mapWith(
      Number,
    ),
};
function next(value: number) {
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value === Number.MAX_SAFE_INTEGER
  )
    throw new RequestError("Reward counter range exhausted.", 409);
  return value + 1;
}
function fence(current: () => boolean) {
  if (!current())
    throw new RequestError(
      "Counter request or account changed. Refresh before saving.",
      409,
    );
}
function read(db: EffectSQLiteNodeDatabase, id: string) {
  return Effect.gen(function* () {
    const row = yield* db
      .select({
        id: counters.id,
        revision: counters.revision,
        provider: counters.provider,
        accountId: counters.accountId,
        rewardId: counters.rewardId,
        persistTotal: counters.persistTotal,
        persistUsers: counters.persistUsers,
        totalEpoch: counters.totalEpoch,
        userEpoch: counters.userEpoch,
        total: counters.total,
        userCount: fields.userCount,
      })
      .from(counters)
      .where(eq(counters.id, id))
      .get();
    if (!row) throw new RequestError("Reward counter no longer exists.", 404);
    return decode({
      ...row,
      ...(row.provider === "twitch"
        ? {
            twitchPolicy: yield* readTwitchRewardPolicy(
              db,
              row.accountId,
              row.rewardId,
            ),
          }
        : {}),
    });
  });
}
function capacity(db: EffectSQLiteNodeDatabase) {
  return Effect.gen(function* () {
    const row = yield* db.select({ value: count() }).from(counters).get();
    if ((row?.value ?? 0) >= 256)
      throw new AutomationInputAdmissionError(
        "capacity",
        "Reward counter limit reached (256). Forget an unused counter before retrying.",
      );
  });
}
/** Called only inside the owning canonical event transaction, after receipt checks. */
export function observeRewardRedemption(
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  rewardId: string,
  userId: string,
  observation:
    | { provider: "twitch" }
    | { provider: "kick" | "twitch-power-up"; redemptionId: string },
) {
  const provider = observation.provider;
  rewardId = provider === "kick" ? rewardId.toUpperCase() : rewardId;
  return workflow(
    Effect.gen(function* () {
      const received = Date.now();
      const redemptionId =
        observation.provider === "twitch"
          ? undefined
          : observation.provider === "kick"
            ? observation.redemptionId.toUpperCase()
            : observation.redemptionId;
      if (redemptionId !== undefined) {
        yield* db
          .delete(observations)
          .where(lt(observations.received, received - 30 * 86400000))
          .run();
        const prior = yield* db
          .select()
          .from(observations)
          .where(
            and(
              eq(observations.provider, provider),
              eq(observations.accountId, accountId),
              eq(observations.redemptionId, redemptionId),
            ),
          )
          .get();
        if (prior) {
          if (prior.rewardId !== rewardId || prior.userId !== userId)
            throw new AutomationInputAdmissionError(
              "invalid",
              "The provider changed the identity of an already observed redemption.",
            );
          if (provider === "twitch-power-up") return null;
          return Schema.decodeUnknownSync(
            Schema.Struct({
              counter: RewardCounterSchema.fields.total,
              userCounter: RewardCounterSchema.fields.total,
            }),
          )({ counter: prior.counter, userCounter: prior.userCounter });
        }
        const size = yield* db
          .select({ value: count() })
          .from(observations)
          .get();
        if ((size?.value ?? 0) >= 100000)
          throw new AutomationInputAdmissionError(
            "capacity",
            "Redemption observation history is full (100,000). Intake is held until older observations expire after 30 days; forgetting counters does not clear this protection.",
          );
      }
      let row = yield* db
        .select()
        .from(counters)
        .where(
          and(
            eq(counters.provider, provider),
            eq(counters.accountId, accountId),
            eq(counters.rewardId, rewardId),
          ),
        )
        .get();
      if (!row) {
        yield* capacity(db);
        row = {
          id: randomUUID(),
          revision: 1,
          provider,
          accountId,
          rewardId,
          persistTotal: false,
          persistUsers: false,
          totalEpoch: 1,
          userEpoch: 1,
          total: 0,
        };
        yield* db.insert(counters).values(row).run();
      }
      const checked = decode({ ...row, userCount: 0 });
      const prior = yield* db
        .select({ count: users.count })
        .from(users)
        .where(
          and(
            eq(users.counterId, row.id),
            eq(users.epoch, row.userEpoch),
            eq(users.userId, userId),
          ),
        )
        .get();
      if (!prior) {
        const size = yield* db.select({ value: count() }).from(users).get();
        if ((size?.value ?? 0) >= 10000)
          throw new AutomationInputAdmissionError(
            "capacity",
            "Reward user counter limit reached (10,000). Forget unused counters to free space; check the reported delivery gap for missed events.",
          );
      }
      const total = next(checked.total),
        userCounter = next(prior?.count ?? 0);
      yield* db
        .update(counters)
        .set({ total })
        .where(eq(counters.id, row.id))
        .run();
      if (prior)
        yield* db
          .update(users)
          .set({ count: userCounter })
          .where(
            and(
              eq(users.counterId, row.id),
              eq(users.epoch, row.userEpoch),
              eq(users.userId, userId),
            ),
          )
          .run();
      else
        yield* db
          .insert(users)
          .values({
            counterId: row.id,
            epoch: row.userEpoch,
            userId,
            count: userCounter,
          })
          .run();
      if (redemptionId !== undefined)
        yield* db
          .insert(observations)
          .values({
            provider,
            accountId,
            redemptionId,
            rewardId,
            userId,
            counter: total,
            userCounter,
            received,
          })
          .run();
      return { counter: total, userCounter };
    }),
  ).pipe(
    Effect.mapError((error) =>
      error instanceof AutomationInputAdmissionError
        ? error
        : error instanceof RequestError
          ? new AutomationInputAdmissionError("invalid", error.message)
          : error,
    ),
  );
}
/** Read a single account and reward at one database snapshot. Cursors bind
 * the reward instance and reset generation, never an offset into changing rows. */
function readViewerCounter(
  db: EffectSQLiteNodeDatabase,
  operation: ViewerRead,
) {
  return Effect.gen(function* () {
    const { accountId, rewardId } = operation;
    const counter = yield* db
      .select({
        id: counters.id,
        epoch: counters.userEpoch,
        persistUsers: counters.persistUsers,
        persistTotal: counters.persistTotal,
        total: counters.total,
      })
      .from(counters)
      .where(
        and(
          eq(counters.provider, "twitch"),
          eq(counters.accountId, accountId),
          eq(counters.rewardId, rewardId),
        ),
      )
      .get();
    if (!counter)
      throw new RequestError(
        "No local reward counter exists. Preconfigure the reward or capture a redemption first.",
        404,
      );
    if (operation.storage && operation.storage !== "both") {
      const persisted =
        operation.type === "reward-counter-get" &&
        operation.userId === undefined
          ? counter.persistTotal
          : counter.persistUsers;
      if (persisted !== (operation.storage === "saved"))
        throw new RequestError(
          "Reward counter storage does not match the selection.",
          409,
        );
    }
    const base = { accountId, rewardId, counter: counter.total };
    const identity = and(
      eq(users.counterId, counter.id),
      eq(users.epoch, counter.epoch),
    );
    if (operation.type === "reward-counter-get") {
      const userId = operation.userId;
      if (userId === undefined)
        return Schema.decodeUnknownSync(RewardCounterReadSchema)(base);
      const row = yield* db
        .select({ count: users.count })
        .from(users)
        .where(and(identity, eq(users.userId, userId)))
        .get();
      return Schema.decodeUnknownSync(RewardCounterReadSchema)({
        ...base,
        userId,
        userCounter: row?.count ?? 0,
      });
    }
    const prefix = `${counter.id}:${counter.epoch}:`;
    const after = operation.cursor?.slice(prefix.length);
    if (
      operation.cursor &&
      (!operation.cursor.startsWith(prefix) ||
        !after ||
        !Schema.is(RewardCounterSchema.fields.accountId)(after))
    )
      throw new RequestError(
        "Reward viewer cursor changed or expired. Restart the list.",
        409,
      );
    const page = yield* db
      .select({ userId: users.userId, userCounter: users.count })
      .from(users)
      .where(and(identity, after ? gt(users.userId, after) : undefined))
      .orderBy(asc(users.userId))
      .limit(rewardViewerPageSize + 1);
    const viewers = page.slice(0, rewardViewerPageSize);
    return Schema.decodeUnknownSync(RewardViewerPageSchema)({
      ...base,
      viewers,
      nextCursor:
        page.length > viewers.length ? prefix + viewers.at(-1)!.userId : null,
    });
  });
}

function viewerTargets(
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  userId: string,
  rewardId?: string,
  storage?: ViewerReset["storage"],
) {
  return db
    .select({
      counterId: counters.id,
      epoch: counters.userEpoch,
      count: users.count,
    })
    .from(counters)
    .leftJoin(
      users,
      and(
        eq(users.counterId, counters.id),
        eq(users.epoch, counters.userEpoch),
        eq(users.userId, userId),
      ),
    )
    .where(
      and(
        eq(counters.provider, "twitch"),
        eq(counters.accountId, accountId),
        rewardId === undefined ? undefined : eq(counters.rewardId, rewardId),
        storage && storage !== "both"
          ? eq(counters.persistUsers, storage === "saved")
          : undefined,
      ),
    )
    .orderBy(asc(counters.id))
    .limit(257);
}

export function makeRewardCounters(orm: EffectSQLiteNodeDatabase) {
  return {
    readViewer: (operation: ViewerRead) =>
      workflow(orm.transaction((db) => readViewerCounter(db, operation))),
    prepareViewerReset: (operation: ViewerReset) =>
      workflow(
        Effect.gen(function* () {
          const rows = yield* viewerTargets(
            orm,
            operation.accountId,
            operation.userId,
            operation.rewardId,
            operation.storage,
          );
          if (!rows.length)
            throw new RequestError(
              "No local reward counter exists. Preconfigure the reward or capture a redemption first.",
              404,
            );
          return Schema.decodeUnknownSync(RewardViewerResetPlanSchema)({
            kind: "twitch-reward-viewer-reset",
            scope: operation.scope,
            ...(operation.storage ? { storage: operation.storage } : {}),
            account_id: operation.accountId,
            user_id: operation.userId,
            ...(operation.scope === "reward"
              ? { reward_id: operation.rewardId }
              : {}),
            targets: rows.map((row) => ({ ...row, count: row.count ?? 0 })),
          });
        }),
      ),
    resetViewer: (plan: RewardViewerResetPlan, isCurrent: () => boolean) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            fence(isCurrent);
            const rows = yield* viewerTargets(
              db,
              plan.account_id,
              plan.user_id,
              plan.reward_id,
              plan.storage,
            );
            if (
              rows.length !== plan.targets.length ||
              rows.some((row, index) => {
                const target = plan.targets[index]!;
                return (
                  row.counterId !== target.counterId ||
                  row.epoch !== target.epoch ||
                  (row.count ?? 0) !== target.count
                );
              })
            )
              throw new RequestError(
                "Reward counts changed during preparation. Inspect current counts and submit a new reset.",
                409,
              );
            let cleared = 0;
            for (const row of rows) {
              if (row.count === null) continue;
              const identity = and(
                eq(users.counterId, row.counterId),
                eq(users.epoch, row.epoch),
              );
              yield* db
                .delete(users)
                .where(and(identity, eq(users.userId, plan.user_id)))
                .run();
              // Move survivors to the next reset generation so stale prepared resets
              // cannot clear a subsequently recreated count with the same value.
              const epoch = next(row.epoch);
              yield* db.update(users).set({ epoch }).where(identity).run();
              yield* db
                .update(counters)
                .set({ userEpoch: epoch })
                .where(eq(counters.id, row.counterId))
                .run();
              cleared++;
            }
            fence(isCurrent);
            return { reset: true as const, userId: plan.user_id, cleared };
          }),
        ),
      ),

    list: () =>
      workflow(
        Effect.gen(function* () {
          const rows = yield* orm
            .select({
              id: counters.id,
              revision: counters.revision,
              provider: counters.provider,
              accountId: counters.accountId,
              rewardId: counters.rewardId,
              persistTotal: counters.persistTotal,
              persistUsers: counters.persistUsers,
              totalEpoch: counters.totalEpoch,
              userEpoch: counters.userEpoch,
              total: counters.total,
              userCount: fields.userCount,
            })
            .from(counters)
            .orderBy(asc(counters.accountId), asc(counters.rewardId))
            .limit(257);
          if (rows.length > 256)
            throw new RequestError(
              "Reward counter storage exceeds its limit.",
              409,
            );
          const policyRows = yield* orm.select().from(policies).limit(257);
          if (policyRows.length > 256)
            throw new RequestError(
              "Reward policy storage exceeds its limit.",
              409,
            );
          const byIdentity = new Map(
            policyRows.map((row) => [
              JSON.stringify([row.accountId, row.rewardId]),
              Schema.decodeUnknownSync(TwitchRewardPolicySchema)(row.policy),
            ]),
          );
          return rows.map((row) =>
            decode({
              ...row,
              ...(row.provider === "twitch"
                ? {
                    twitchPolicy: byIdentity.get(
                      JSON.stringify([row.accountId, row.rewardId]),
                    ) ?? { subscriberOnly: false, bypassQueue: false },
                  }
                : {}),
            }),
          );
        }),
      ),
    save: (input: RewardCounterSave, isCurrent: () => boolean) => {
      input = {
        ...input,
        rewardId:
          input.provider === "kick"
            ? input.rewardId.toUpperCase()
            : input.rewardId,
      };
      return workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            fence(isCurrent);
            const prior = input.expected
              ? yield* read(db, input.expected.counterId)
              : undefined;
            if (
              prior &&
              (prior.revision !== input.expected!.revision ||
                prior.provider !== input.provider ||
                prior.accountId !== input.accountId ||
                prior.rewardId !== input.rewardId)
            )
              throw new RequestError(
                "Reward counter changed or belongs to another account/reward. Refresh before saving.",
                409,
              );
            if (!prior) {
              yield* capacity(db);
              const existing = yield* db
                .select({ id: counters.id })
                .from(counters)
                .where(
                  and(
                    eq(counters.provider, input.provider),
                    eq(counters.accountId, input.accountId),
                    eq(counters.rewardId, input.rewardId),
                  ),
                )
                .get();
              if (existing)
                throw new RequestError(
                  "Reward counter already exists. Refresh before editing.",
                  409,
                );
            }
            const row = decode({
              id: prior?.id ?? randomUUID(),
              revision: prior ? next(prior.revision) : 1,
              provider: input.provider,
              accountId: input.accountId,
              rewardId: input.rewardId,
              persistTotal: input.persistTotal,
              persistUsers: input.persistUsers,
              totalEpoch: prior?.totalEpoch ?? 1,
              userEpoch: prior?.userEpoch ?? 1,
              total: prior?.total ?? 0,
              userCount: prior?.userCount ?? 0,
              ...(input.provider === "twitch"
                ? {
                    twitchPolicy: input.twitchPolicy ?? {
                      subscriberOnly:
                        prior?.twitchPolicy?.subscriberOnly ?? false,
                      bypassQueue: prior?.twitchPolicy?.bypassQueue ?? false,
                    },
                  }
                : {}),
            });
            const { userCount: _count, twitchPolicy, ...stored } = row;
            if (prior)
              yield* db
                .update(counters)
                .set(stored)
                .where(
                  and(
                    eq(counters.id, prior.id),
                    eq(counters.revision, prior.revision),
                  ),
                )
                .run();
            else yield* db.insert(counters).values(stored).run();
            if (input.provider === "twitch" && twitchPolicy)
              yield* db
                .insert(policies)
                .values({
                  accountId: input.accountId,
                  rewardId: input.rewardId,
                  policy: twitchPolicy,
                })
                .onConflictDoUpdate({
                  target: [policies.accountId, policies.rewardId],
                  set: { policy: twitchPolicy },
                })
                .run();
            fence(isCurrent);
            return row;
          }),
        ),
      );
    },
    forget: (id: string, revision: number, isCurrent: () => boolean) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            fence(isCurrent);
            const row = yield* read(db, id);
            if (row.revision !== revision)
              throw new RequestError(
                "Reward counter changed. Refresh before forgetting.",
                409,
              );
            yield* db.delete(users).where(eq(users.counterId, id)).run();
            yield* db.delete(counters).where(eq(counters.id, id)).run();
            if (row.provider === "twitch")
              yield* db
                .delete(policies)
                .where(
                  and(
                    eq(policies.accountId, row.accountId),
                    eq(policies.rewardId, row.rewardId),
                  ),
                )
                .run();
            fence(isCurrent);
            return { forgotten: true as const };
          }),
        ),
      ),
    prepareReset: (
      accountId: string,
      rewardId: string,
      dimension: "total" | "users",
      provider: RewardCounterProvider,
    ) => {
      rewardId = provider === "kick" ? rewardId.toUpperCase() : rewardId;
      return workflow(
        Effect.gen(function* () {
          const row = yield* orm
            .select({
              id: counters.id,
              provider: counters.provider,
              accountId: counters.accountId,
              rewardId: counters.rewardId,
              totalEpoch: counters.totalEpoch,
              userEpoch: counters.userEpoch,
            })
            .from(counters)
            .where(
              and(
                eq(counters.provider, provider),
                eq(counters.accountId, accountId),
                eq(counters.rewardId, rewardId),
              ),
            )
            .get();
          if (!row)
            throw new RequestError(
              "No local reward counter exists. Preconfigure the reward or capture a redemption first.",
              404,
            );
          return Schema.decodeUnknownSync(RewardCounterResetPlanSchema)({
            kind:
              provider === "twitch-power-up"
                ? "twitch-power-up-counter-reset"
                : `${provider}-reward-counter-reset`,
            account_id: row.accountId,
            reward_id: row.rewardId,
            counter_id: row.id,
            dimension,
            epoch: dimension === "total" ? row.totalEpoch : row.userEpoch,
          });
        }),
      );
    },
    reset: (plan: RewardCounterResetPlan, isCurrent: () => boolean) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            fence(isCurrent);
            const epochColumn =
              plan.dimension === "total"
                ? counters.totalEpoch
                : counters.userEpoch;
            const row = yield* db
              .select({ id: counters.id, epoch: epochColumn })
              .from(counters)
              .where(
                and(
                  eq(counters.id, plan.counter_id),
                  eq(counters.provider, rewardCounterPlanProvider(plan)),
                  eq(counters.accountId, plan.account_id),
                  eq(counters.rewardId, plan.reward_id),
                  eq(epochColumn, plan.epoch),
                ),
              )
              .get();
            if (!row)
              throw new RequestError(
                "Reward counter epoch or identity changed. Run a new reset after inspecting current counters.",
                409,
              );
            const epoch = next(row.epoch);
            if (plan.dimension === "users")
              yield* db.delete(users).where(eq(users.counterId, row.id)).run();
            yield* db
              .update(counters)
              .set(
                plan.dimension === "total"
                  ? { total: 0, totalEpoch: epoch }
                  : { userEpoch: epoch },
              )
              .where(and(eq(counters.id, row.id), eq(epochColumn, row.epoch)))
              .run();
            fence(isCurrent);
            return { reset: true as const };
          }),
        ),
      ),
    startup: () =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            const rows = yield* db.select().from(counters).limit(257);
            if (rows.length > 256)
              throw new RequestError(
                "Reward counter storage exceeds its limit.",
              );
            for (const row of rows) {
              decode({ ...row, userCount: 0 });
              if (!row.persistUsers)
                yield* db
                  .delete(users)
                  .where(eq(users.counterId, row.id))
                  .run();
              if (!row.persistTotal || !row.persistUsers)
                yield* db
                  .update(counters)
                  .set({
                    ...(!row.persistTotal
                      ? { total: 0, totalEpoch: next(row.totalEpoch) }
                      : {}),
                    ...(!row.persistUsers
                      ? { userEpoch: next(row.userEpoch) }
                      : {}),
                  })
                  .where(eq(counters.id, row.id))
                  .run();
            }
          }),
        ),
      ),
  };
}
