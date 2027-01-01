import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  presencePageLimit,
  KickKnownUserSchema,
  kickRandomUserIdentity,
  KickKnownUsersStatusSchema,
  KickKnownUsersForgetSchema,
  kickKnownUserLimit,
  observedHistoryUserLimit,
  kickPresenceUserLimit,
  kickKnownAccountLimit,
  type KickKnownUser,
  type KickKnownUsersStatus,
  type KickKnownUsersForget,
  type KickRandomUsersOperation,
  type KickRandomUsersPlan,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  makeObservedUsers,
  sampleObservedUsers,
  readObservedHistoryEpoch,
  readObservedPresenceBase,
} from "./observed-users.ts";

export const sampleKickUsers = (
  pool: readonly KickKnownUser[],
  amount: number,
  draw?: (maximum: number) => number,
) => sampleObservedUsers(pool, amount, draw);
export const readKickHistoryEpoch = (
  orm: EffectSQLiteNodeDatabase,
  accountId: string,
) => readObservedHistoryEpoch(orm, "kick", accountId);
export const readKickPresenceBase = (
  orm: EffectSQLiteNodeDatabase,
  accountId: string,
  observedAt: number,
  maxWithinMinutes: number,
) =>
  readObservedPresenceBase(
    orm,
    "kick",
    accountId,
    observedAt,
    maxWithinMinutes,
    kickPresenceUserLimit * presencePageLimit,
  );
export type KickPresenceBase = Effect.Success<
  ReturnType<typeof readKickPresenceBase>
>;
/** Kick keeps its typed public contract while sharing history capacity and lifetime invariants. */
export function makeKickUsers(orm: EffectSQLiteNodeDatabase) {
  const history = makeObservedUsers(orm, "kick", {
    users: kickKnownUserLimit,
    history: observedHistoryUserLimit,
    accounts: kickKnownAccountLimit,
  });
  return {
    observe: (accountId: string, user: KickKnownUser, observedAt: number) =>
      history.observe(
        accountId,
        Schema.decodeUnknownSync(KickKnownUserSchema)(user),
        observedAt,
      ),
    select: (
      accountId: string,
      operation: KickRandomUsersOperation,
      selectedAt: number,
      current: () => boolean,
      draw?: (maximum: number) => number,
    ) =>
      workflow(
        Effect.gen(function* () {
          if (typeof operation.count !== "number")
            throw new RequestError(
              "Resolve the random user count before selection.",
            );
          const population = yield* history.population(
            accountId,
            selectedAt,
            current,
            {
              groups: operation.groups,
              ...(operation.presentOnly
                ? { withinMinutes: operation.withinMinutes }
                : {}),
            },
          );
          const pool = population.users.map((user) =>
            Schema.decodeUnknownSync(KickKnownUserSchema)({
              ...user,
              platform: "kick",
            }),
          );
          const selected = sampleKickUsers(pool, operation.count, draw).map(
            kickRandomUserIdentity,
          );
          if (!current())
            throw new RequestError(
              "Kick user selection changed or was canceled.",
              409,
            );
          return {
            kind: "kick-random-users",
            account_id: accountId,
            requested_count: operation.count,
            present_only: operation.presentOnly,
            within_minutes: operation.withinMinutes,
            groups: structuredClone(operation.groups),
            selected_at: selectedAt,
            epoch: population.epoch,
            pool_size: pool.length,
            users: selected,
          } satisfies KickRandomUsersPlan;
        }),
      ),
    status: () =>
      history
        .status()
        .pipe(
          Effect.map((value) =>
            Schema.decodeUnknownSync(KickKnownUsersStatusSchema)(value),
          ),
        ),
    forget: (input: KickKnownUsersForget, current: () => boolean) =>
      history.forget(
        Schema.decodeUnknownSync(KickKnownUsersForgetSchema)(input),
        current,
      ),
  };
}
export type KickUsers = ReturnType<typeof makeKickUsers>;
export interface KickUserHooks {
  select(
    accountId: string,
    operation: KickRandomUsersOperation,
    selectedAt: number,
    current: () => boolean,
  ): Promise<KickRandomUsersPlan>;
  status(): Promise<KickKnownUsersStatus>;
  forget(
    input: KickKnownUsersForget,
    current: () => boolean,
  ): Promise<{ forgotten: true }>;
}
