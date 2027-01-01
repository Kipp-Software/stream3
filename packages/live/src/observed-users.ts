import { randomInt, randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type {
  KickKnownUser,
  TwitchKnownUser,
  YoutubeKnownUser,
} from "@stream3/contracts";
import {
  observedUserAccounts as accounts,
  observedKnownUsers as users,
} from "./observed-users-schema.ts";
import {
  userGroups as groups,
  userGroupMembers as members,
} from "./user-groups-schema.ts";

type ObservedUserByPlatform = {
  kick: KickKnownUser;
  twitch: TwitchKnownUser;
  youtube: YoutubeKnownUser;
  joysticktv: {
    platform: "joysticktv";
    id: string;
    login?: string;
    name?: string;
    isSubscribed?: boolean;
  };
};
export type ObservedPlatform = keyof ObservedUserByPlatform;
export type ObservedUser<P extends ObservedPlatform = ObservedPlatform> =
  ObservedUserByPlatform[P];
export type ObservedGroups =
  | { readonly mode: "all" }
  | { readonly mode: "include" | "exclude"; readonly names: readonly string[] };
export class ObservedUserHistoryCapacityError extends RequestError {}
const fence = (current: () => boolean) => {
  if (!current())
    throw new RequestError("User selection changed or was canceled.", 409);
};
export function sampleObservedUsers<A>(
  pool: readonly A[],
  amount: number,
  draw: (maximum: number) => number = randomInt,
): A[] {
  const candidates = [...pool];
  for (let index = 0; index < Math.min(amount, candidates.length); index++) {
    const offset = draw(candidates.length - index);
    if (
      !Number.isInteger(offset) ||
      offset < 0 ||
      offset >= candidates.length - index
    )
      throw new RequestError("Invalid random user draw.");
    const selected = index + offset;
    [candidates[index], candidates[selected]] = [
      candidates[selected]!,
      candidates[index]!,
    ];
  }
  return structuredClone(candidates.slice(0, amount));
}
function hasPlatform<P extends ObservedPlatform>(
  platform: P,
  user: ObservedUser,
): user is ObservedUser<P> {
  return user.platform === platform;
}
function project<P extends ObservedPlatform>(
  platform: P,
  row: typeof users.$inferSelect,
): ObservedUser<P> {
  const common = {
    id: row.userId,
    ...(row.role === null ? {} : { role: row.role }),
  };
  let selected: ObservedUser;
  if (row.platform === "joysticktv") {
    selected = {
      platform: "joysticktv",
      id: row.userId,
      ...(row.login === null ? {} : { login: row.login }),
      ...(row.name === null ? {} : { name: row.name }),
      ...(row.isSubscribed === null ? {} : { isSubscribed: row.isSubscribed }),
    };
  } else if (row.platform === "youtube") {
    if (row.role === 2)
      throw new RequestError("Stored YouTube user role is invalid.");
    selected = {
      platform: "youtube",
      id: row.userId,
      ...(row.name === null ? {} : { name: row.name }),
      ...(row.role === null ? {} : { role: row.role }),
      ...(row.isSubscribed === null ? {} : { isSponsor: row.isSubscribed }),
    };
  } else {
    if (row.login === null || row.name === null)
      throw new RequestError("Stored chat user identity is incomplete.");
    selected =
      row.platform === "kick"
        ? {
            platform: "kick",
            ...common,
            login: row.login,
            name: row.name,
            ...(row.isSubscribed === null
              ? {}
              : { isSubscribed: row.isSubscribed }),
          }
        : {
            platform: "twitch",
            ...common,
            login: row.login,
            name: row.name,
            ...(row.isSubscribed === null
              ? {}
              : { isSubscribed: row.isSubscribed }),
          };
  }
  if (!hasPlatform(platform, selected))
    throw new RequestError(
      "Stored chat user platform does not match its history.",
    );
  return selected;
}
export const readObservedHistoryEpoch = (
  orm: EffectSQLiteNodeDatabase,
  platform: ObservedPlatform,
  accountId: string,
) =>
  workflow(
    orm
      .select({ epoch: accounts.epoch })
      .from(accounts)
      .where(
        and(eq(accounts.platform, platform), eq(accounts.accountId, accountId)),
      )
      .get()
      .pipe(Effect.map((row) => row?.epoch ?? null)),
  );
export type ObservedActivityHistory = Readonly<{
  lastActiveAt: number;
  previousActiveAt?: number;
}>;
function activityHistory(row: {
  lastActiveAt: number;
  previousActiveAt: number | null;
}): ObservedActivityHistory {
  return Object.freeze({
    lastActiveAt: row.lastActiveAt,
    ...(row.previousActiveAt === null
      ? {}
      : { previousActiveAt: row.previousActiveAt }),
  });
}
export const readObservedActivityHistory = (
  orm: EffectSQLiteNodeDatabase,
  platform: ObservedPlatform,
  accountId: string,
  userId: string,
  current: () => boolean = () => true,
) =>
  workflow(
    Effect.gen(function* () {
      fence(current);
      const row = yield* orm
        .select({
          lastActiveAt: users.lastActiveAt,
          previousActiveAt: users.previousActiveAt,
        })
        .from(users)
        .where(
          and(
            eq(users.platform, platform),
            eq(users.accountId, accountId),
            eq(users.userId, userId),
          ),
        )
        .get();
      fence(current);
      return row ? activityHistory(row) : undefined;
    }),
  );
export const readObservedPresenceBase = <P extends ObservedPlatform>(
  orm: EffectSQLiteNodeDatabase,
  platform: P,
  accountId: string,
  observedAt: number,
  maxWithinMinutes: number,
  userLimit: number,
) =>
  workflow(
    Effect.gen(function* () {
      const historyEpoch = yield* readObservedHistoryEpoch(
        orm,
        platform,
        accountId,
      );
      const rows = yield* orm
        .select()
        .from(users)
        .where(
          and(
            eq(users.platform, platform),
            eq(users.accountId, accountId),
            gt(users.lastActiveAt, observedAt - maxWithinMinutes * 60000),
            lte(users.lastActiveAt, observedAt),
          ),
        )
        .orderBy(desc(users.lastActiveAt), asc(users.userId))
        .limit(userLimit + 1);
      return {
        accountId,
        historyEpoch,
        observedAt,
        candidates: rows.map((row) => {
          const { platform: _platform, ...identity } = project(platform, row);
          return Object.freeze({ ...identity, lastActiveAt: row.lastActiveAt });
        }),
      };
    }),
  );

/** One transactional history owner; each platform keeps independent capacity and epochs. */
export function makeObservedUsers<P extends ObservedPlatform>(
  orm: EffectSQLiteNodeDatabase,
  platform: P,
  limits: { users: number; accounts: number; history?: number },
) {
  const historyLimit = limits.history ?? limits.users;
  const label = {
    joysticktv: "JoystickTV",
    kick: "Kick",
    twitch: "Twitch",
    youtube: "YouTube",
  }[platform];
  return {
    observe: (
      accountId: string,
      selected: ObservedUser<P>,
      observedAt: number,
    ) =>
      workflow(
        Effect.gen(function* () {
          if (selected.platform !== platform)
            throw new RequestError(
              "Observed user platform does not match its history.",
            );
          const existing = yield* orm
            .select()
            .from(users)
            .where(
              and(
                eq(users.platform, platform),
                eq(users.accountId, accountId),
                eq(users.userId, selected.id),
              ),
            )
            .get();
          if (existing && existing.lastActiveAt >= observedAt)
            return activityHistory(existing);
          const account = yield* orm
            .select()
            .from(accounts)
            .where(
              and(
                eq(accounts.platform, platform),
                eq(accounts.accountId, accountId),
              ),
            )
            .get();
          if (!account) {
            if (
              ((yield* orm
                .select({ n: count() })
                .from(accounts)
                .where(eq(accounts.platform, platform))
                .get())?.n ?? 0) >= limits.accounts
            )
              throw new ObservedUserHistoryCapacityError(
                `${label} user history reached ${limits.accounts} accounts. Clear unused ${label} user history in Connections.`,
                409,
              );
            yield* orm
              .insert(accounts)
              .values({ platform, accountId, epoch: randomUUID() });
          }
          if (
            !existing &&
            ((yield* orm.get<{ n: number }>(
              sql`select n from observed_user_totals where platform=${platform}`,
            ))?.n ?? 0) >= historyLimit
          )
            throw new ObservedUserHistoryCapacityError(
              `${label} user history reached ${historyLimit} users. Clear ${label} user history in Connections ${platform === "kick" ? "before retrying this held chat delivery" : "before new chat participants can be admitted"}.`,
              409,
            );
          const row = {
            platform,
            accountId,
            userId: selected.id,
            login:
              selected.platform === "youtube"
                ? null
                : selected.platform === "joysticktv"
                  ? (selected.login ?? existing?.login ?? null)
                  : selected.login,
            name:
              selected.name ??
              (selected.platform === "joysticktv"
                ? existing?.name
                : undefined) ??
              null,
            lastActiveAt: observedAt,
            previousActiveAt: existing?.lastActiveAt ?? null,
            role: "role" in selected ? (selected.role ?? null) : null,
            isSubscribed:
              selected.platform === "youtube"
                ? (selected.isSponsor ?? null)
                : (selected.isSubscribed ??
                  (selected.platform === "joysticktv"
                    ? existing?.isSubscribed
                    : undefined) ??
                  null),
          };
          yield* orm
            .insert(users)
            .values(row)
            .onConflictDoUpdate({
              target: [users.platform, users.accountId, users.userId],
              set: row,
            });
          return activityHistory(row);
        }),
      ),
    population: (
      accountId: string,
      selectedAt: number,
      current: () => boolean,
      options: {
        withinMinutes?: number;
        groups: ObservedGroups;
        liveUsers?: readonly ObservedUser<P>[];
      },
    ) =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            fence(current);
            const filter = options.groups;
            let selectedGroups: Set<string> | undefined;
            if (filter.mode !== "all") {
              const found = yield* orm
                .select({ id: groups.id })
                .from(groups)
                .where(inArray(groups.name, [...filter.names]));
              if (found.length !== filter.names.length)
                throw new RequestError(
                  "A selected local user group no longer exists. Refresh the group selection.",
                  409,
                );
              const membership = yield* orm
                .select({ id: members.userId })
                .from(members)
                .where(
                  and(
                    eq(members.platform, platform),
                    inArray(
                      members.groupId,
                      found.map((group) => group.id),
                    ),
                  ),
                );
              selectedGroups = new Set(membership.map((member) => member.id));
            }
            const rows =
              options.liveUsers === undefined
                ? yield* orm
                    .select()
                    .from(users)
                    .where(
                      and(
                        eq(users.platform, platform),
                        eq(users.accountId, accountId),
                        options.withinMinutes === undefined
                          ? undefined
                          : gt(
                              users.lastActiveAt,
                              selectedAt - options.withinMinutes * 60000,
                            ),
                        options.withinMinutes === undefined
                          ? undefined
                          : lte(users.lastActiveAt, selectedAt),
                      ),
                    )
                    .orderBy(asc(users.userId))
                    .limit(limits.users + 1)
                : undefined;
            const population = rows
              ? rows.map((row) => project(platform, row))
              : structuredClone([...options.liveUsers!]);
            if (
              population.length > limits.users ||
              new Set(population.map((user) => user.id)).size !==
                population.length
            )
              throw new RequestError(
                `${label} user history exceeds its supported complete population bound.`,
              );
            const eligible = population
              .filter(
                (user) =>
                  filter.mode === "all" ||
                  (filter.mode === "include"
                    ? selectedGroups!.has(user.id)
                    : !selectedGroups!.has(user.id)),
              )
              .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
            const epoch = yield* readObservedHistoryEpoch(
              orm,
              platform,
              accountId,
            );
            fence(current);
            return {
              epoch,
              users: eligible,
              populationSize: population.length,
            };
          }),
        ),
      ),
    status: () =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            const rows = yield* orm
              .select({
                accountId: accounts.accountId,
                epoch: accounts.epoch,
                userCount: sql<number>`count(${users.userId})`.mapWith(Number),
                lastActiveAt:
                  sql<number>`coalesce(max(${users.lastActiveAt}),0)`.mapWith(
                    Number,
                  ),
              })
              .from(accounts)
              .leftJoin(
                users,
                and(
                  eq(accounts.platform, users.platform),
                  eq(accounts.accountId, users.accountId),
                ),
              )
              .where(eq(accounts.platform, platform))
              .groupBy(accounts.platform, accounts.accountId)
              .orderBy(asc(accounts.accountId))
              .limit(limits.accounts + 1);
            return {
              accounts: rows,
              userCount: rows.reduce((n, row) => n + row.userCount, 0),
              userLimit: historyLimit,
              accountLimit: limits.accounts,
            };
          }),
        ),
      ),
    forget: (
      input: { accountId: string; expectedEpoch: string },
      current: () => boolean,
    ) =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            fence(current);
            const epoch = yield* readObservedHistoryEpoch(
              orm,
              platform,
              input.accountId,
            );
            if (!epoch || epoch !== input.expectedEpoch)
              throw new RequestError(
                `${label} user history changed. Refresh before clearing it.`,
                409,
              );
            if (platform === "twitch")
              yield* orm.run(
                sql`delete from twitch_participation where account_id=${input.accountId}`,
              );
            yield* orm
              .delete(accounts)
              .where(
                and(
                  eq(accounts.platform, platform),
                  eq(accounts.accountId, input.accountId),
                ),
              );
            fence(current);
            return { forgotten: true as const };
          }),
        ),
      ),
  };
}
