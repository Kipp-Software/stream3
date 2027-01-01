import { randomUUID } from "node:crypto";
import { and, asc, count, eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  TwitchRewardBaselineSchema,
  TwitchRewardBaselineSummarySchema,
  type TwitchRewardBaselineSummary,
  type TwitchRewardBaseline,
  type TwitchRewardBaselineSettings,
  type TwitchRewardBaselineCapture,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { rewardBaselines as rows } from "./reward-baselines-schema.ts";
import {
  snapshotTwitchRewardCounters,
  restoreTwitchRewardCounters,
} from "./reward-counters.ts";
import {
  snapshotTwitchRewardGroups,
  restoreTwitchRewardGroups,
} from "./reward-groups.ts";
export type RewardBaselineLocalRestore = {
  accountId: string;
  clientId: string;
  rewardId: string;
  local: NonNullable<TwitchRewardBaselineSettings["local"]>;
};
export type RewardBaselineCapture = {
  accountId: string;
  clientId: string;
  rewardId: string;
  settings: TwitchRewardBaselineSettings;
  expected: TwitchRewardBaselineCapture["expected"];
};
export interface RewardBaselineHooks {
  list(): Promise<TwitchRewardBaselineSummary[]>;
  get(id: string, revision: number): Promise<TwitchRewardBaseline>;
  capture(
    input: RewardBaselineCapture,
    isCurrent: () => boolean,
  ): Promise<TwitchRewardBaseline>;
  forget(id: string, revision: number): Promise<{ forgotten: true }>;
  restoreLocal?(
    input: RewardBaselineLocalRestore,
    isCurrent: () => boolean,
  ): Promise<{ restored: true }>;
}
const decode = Schema.decodeUnknownSync(TwitchRewardBaselineSchema);
function fence(current: () => boolean) {
  if (!current())
    throw new RequestError(
      "The Twitch account or capture request changed. Refresh before capturing a baseline.",
      409,
    );
}
export function makeRewardBaselines(
  orm: EffectSQLiteNodeDatabase,
  now: () => number = Date.now,
) {
  const read = (db: EffectSQLiteNodeDatabase, id: string, revision: number) =>
    Effect.gen(function* () {
      const row = yield* db.select().from(rows).where(eq(rows.id, id)).get();
      if (!row)
        throw new RequestError(
          "Reward baseline no longer exists. Select or capture a baseline.",
          404,
        );
      const baseline = decode(row);
      if (baseline.revision !== revision)
        throw new RequestError(
          "Reward baseline changed. Select its current revision before continuing.",
          409,
        );
      return baseline;
    });
  return {
    list: () =>
      workflow(
        Effect.gen(function* () {
          const values = yield* orm
            .select({
              id: rows.id,
              revision: rows.revision,
              schemaVersion: rows.schemaVersion,
              provenance: rows.provenance,
              capturedAt: rows.capturedAt,
              accountId: rows.accountId,
              clientId: rows.clientId,
              rewardId: rows.rewardId,
              title: sql<string>`json_extract(${rows.settings}, '$.title')`,
            })
            .from(rows)
            .orderBy(asc(rows.capturedAt), asc(rows.id))
            .limit(257);
          if (values.length > 256)
            throw new RequestError(
              "Reward baseline storage exceeds its limit.",
              409,
            );
          return values.map((value) =>
            Schema.decodeUnknownSync(TwitchRewardBaselineSummarySchema)(value),
          );
        }),
      ),
    get: (id: string, revision: number) => workflow(read(orm, id, revision)),
    capture: (input: RewardBaselineCapture, isCurrent: () => boolean) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            fence(isCurrent);
            const at = now();
            if (!Number.isSafeInteger(at) || at < 0)
              throw new RequestError("System clock is invalid.", 409);
            let prior: TwitchRewardBaseline | undefined;
            if (input.expected) {
              prior = yield* read(
                db,
                input.expected.baselineId,
                input.expected.revision,
              );
              if (
                prior.accountId !== input.accountId ||
                prior.clientId !== input.clientId ||
                prior.rewardId !== input.rewardId
              )
                throw new RequestError(
                  "Reward baseline belongs to a different account, application, or reward.",
                  409,
                );
            } else {
              const existing = yield* db
                .select({ id: rows.id })
                .from(rows)
                .where(
                  and(
                    eq(rows.accountId, input.accountId),
                    eq(rows.clientId, input.clientId),
                    eq(rows.rewardId, input.rewardId),
                  ),
                )
                .get();
              if (existing)
                throw new RequestError(
                  "This reward already has a baseline. Replace its current revision explicitly.",
                  409,
                );
              const total = yield* db
                .select({ value: count() })
                .from(rows)
                .get();
              if ((total?.value ?? 0) >= 256)
                throw new RequestError(
                  "Reward baseline storage is full. Forget an unused baseline before capturing another.",
                  409,
                );
            }
            const value = decode({
              id: prior?.id ?? randomUUID(),
              revision: (prior?.revision ?? 0) + 1,
              schemaVersion: 1,
              provenance: "explicit-provider-capture",
              capturedAt: at,
              accountId: input.accountId,
              clientId: input.clientId,
              rewardId: input.rewardId,
              settings: {
                ...input.settings,
                local: {
                  ...(yield* snapshotTwitchRewardCounters(
                    db,
                    input.accountId,
                    input.rewardId,
                  )),
                  groups: yield* snapshotTwitchRewardGroups(
                    db,
                    input.accountId,
                    input.clientId,
                    input.rewardId,
                  ),
                },
              },
            });
            if (prior) {
              const changed = yield* db
                .update(rows)
                .set(value)
                .where(
                  and(eq(rows.id, prior.id), eq(rows.revision, prior.revision)),
                )
                .returning({ id: rows.id });
              if (changed.length !== 1)
                throw new RequestError(
                  "Reward baseline changed. Refresh before replacing it.",
                  409,
                );
            } else yield* db.insert(rows).values(value);
            fence(isCurrent);
            return value;
          }),
        ),
      ),
    restoreLocal: (
      input: RewardBaselineLocalRestore,
      isCurrent: () => boolean,
    ) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            fence(isCurrent);
            yield* restoreTwitchRewardGroups(
              db,
              input.accountId,
              input.clientId,
              input.rewardId,
              input.local.groups,
            );
            yield* restoreTwitchRewardCounters(
              db,
              input.accountId,
              input.rewardId,
              input.local,
            );
            fence(isCurrent);
            return { restored: true as const };
          }),
        ),
      ),
    forget: (id: string, revision: number) =>
      workflow(
        orm.transaction((db) =>
          Effect.gen(function* () {
            yield* read(db, id, revision);
            const removed = yield* db
              .delete(rows)
              .where(and(eq(rows.id, id), eq(rows.revision, revision)))
              .returning({ id: rows.id });
            if (removed.length !== 1)
              throw new RequestError(
                "Reward baseline changed. Refresh before forgetting it.",
                409,
              );
            return { forgotten: true as const };
          }),
        ),
      ),
  };
}
