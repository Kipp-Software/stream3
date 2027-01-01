import { twitchParticipants } from "./twitch-participation.ts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  presencePageLimit,
  TwitchKnownUserSchema,
  TwitchKnownUsersStatusSchema,
  TwitchKnownUsersForgetSchema,
  TwitchUserSelectionPlanSchema,
  normalizeTwitchUserSelection,
  twitchUserSelectionError,
  twitchKnownAccountLimit,
  twitchKnownUserLimit,
  observedHistoryUserLimit,
  twitchPresenceUserLimit,
  type TwitchKnownUser,
  type TwitchKnownUsersStatus,
  type TwitchKnownUsersForget,
  type TwitchUserSelectionOperation,
  type TwitchUserSelectionPlan,
} from "@stream3/contracts";
import type {
  TwitchChattersSnapshot,
  TwitchDrawRoster,
} from "@stream3/providers/twitch-chatters";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  makeObservedUsers,
  readObservedHistoryEpoch,
  readObservedActivityHistory,
  readObservedPresenceBase,
  sampleObservedUsers,
  type ObservedActivityHistory,
} from "./observed-users.ts";

export const readTwitchActivityHistory = (
  orm: EffectSQLiteNodeDatabase,
  accountId: string,
  userId: string,
  current?: () => boolean,
) => readObservedActivityHistory(orm, "twitch", accountId, userId, current);

export const readTwitchHistoryEpoch = (
  orm: EffectSQLiteNodeDatabase,
  accountId: string,
) => readObservedHistoryEpoch(orm, "twitch", accountId);
export const readTwitchPresenceBase = (
  orm: EffectSQLiteNodeDatabase,
  accountId: string,
  observedAt: number,
  maxWithinMinutes: number,
) =>
  readObservedPresenceBase(
    orm,
    "twitch",
    accountId,
    observedAt,
    maxWithinMinutes,
    twitchPresenceUserLimit * presencePageLimit,
  );
export type TwitchPresenceBase = Effect.Success<
  ReturnType<typeof readTwitchPresenceBase>
>;
export function makeTwitchUsers(orm: EffectSQLiteNodeDatabase) {
  const history = makeObservedUsers(orm, "twitch", {
    users: twitchKnownUserLimit,
    history: observedHistoryUserLimit,
    accounts: twitchKnownAccountLimit,
  });
  return {
    observe: (accountId: string, user: TwitchKnownUser, observedAt: number) =>
      history.observe(
        accountId,
        Schema.decodeUnknownSync(TwitchKnownUserSchema)(user),
        observedAt,
      ),
    select: (
      accountId: string,
      input: TwitchUserSelectionOperation,
      selectedAt: number,
      current: () => boolean,
      live?: TwitchChattersSnapshot,
      draw?: (maximum: number) => number,
      roles?: TwitchDrawRoster,
    ) =>
      workflow(
        Effect.gen(function* () {
          const invalid = twitchUserSelectionError(input, true);
          if (invalid) throw new RequestError(invalid);
          const operation = normalizeTwitchUserSelection(
            structuredClone(input),
          );
          const present =
            operation.type === "present-user-get" || operation.presentOnly;
          const liveMode = present && operation.mode === "live";
          if (typeof operation.withinMinutes !== "number")
            throw new RequestError(
              "Resolve the activity threshold before selection.",
            );
          let liveUsers: TwitchKnownUser[] | undefined;
          if (liveMode) {
            if (
              !live ||
              live.accountId !== accountId ||
              !Number.isSafeInteger(live.observedAt) ||
              live.observedAt > selectedAt ||
              selectedAt - live.observedAt > 60000 ||
              live.users.length > twitchKnownUserLimit
            )
              throw new RequestError(
                "The captured live chat connection list is unavailable or changed. Try again.",
                409,
              );
            liveUsers = live.users.map((value) => {
              const user = Schema.decodeUnknownSync(TwitchKnownUserSchema)(
                value,
              );
              // Get Chatters does not establish any role or subscription fact.
              return {
                id: user.id,
                login: user.login,
                name: user.name,
                platform: "twitch",
              };
            });
          }
          const population = yield* history.population(
            accountId,
            selectedAt,
            current,
            {
              groups:
                operation.type === "random-users-get"
                  ? operation.groups
                  : { mode: "all" },
              ...(present && !liveMode
                ? { withinMinutes: operation.withinMinutes }
                : {}),
              ...(liveUsers === undefined ? {} : { liveUsers }),
            },
          );
          const excluded =
            operation.type === "random-users-get"
              ? operation.excludeRoles
              : undefined;
          const logins = new Set(
            operation.type === "random-users-get"
              ? operation.excludeLogins
              : [],
          );
          if (
            (roles && roles.accountId !== accountId) ||
            ((excluded?.includes("moderator") ||
              excluded?.includes("viewer")) &&
              !roles?.moderators) ||
            ((excluded?.includes("vip") || excluded?.includes("viewer")) &&
              !roles?.vips)
          )
            throw new RequestError(
              "The Twitch role lists needed for this draw are unavailable.",
              409,
            );
          const active =
            operation.type === "random-users-get" && operation.activeOnly
              ? yield* twitchParticipants(orm, accountId, selectedAt)
              : undefined;
          if (!current())
            throw new RequestError(
              "The Twitch account changed during selection.",
              409,
            );
          const login =
            operation.type === "present-user-get"
              ? operation.userLogin
              : undefined;
          const pool = population.users
            .filter((user) => {
              if (login !== undefined && user.login !== login) return false;
              if (active && !active.has(user.id)) return false;
              if (logins.has(user.login)) return false;
              if (!excluded?.length) return true;
              const role =
                user.id === accountId
                  ? "broadcaster"
                  : roles?.moderators?.has(user.id)
                    ? "moderator"
                    : roles?.vips?.has(user.id)
                      ? "vip"
                      : "viewer";
              return !excluded.includes(role);
            })
            .map((user) =>
              Schema.decodeUnknownSync(TwitchKnownUserSchema)({
                ...user,
                platform: "twitch",
              }),
            );
          if (login !== undefined && pool.length > 1)
            throw new RequestError(
              "More than one identity was observed for this login. Refresh the live chat roster.",
              409,
            );
          const common = {
            account_id: accountId,
            mode: operation.mode,
            within_minutes: operation.withinMinutes,
            selected_at: selectedAt,
            epoch: liveMode ? null : population.epoch,
            pool_size: pool.length,
          };
          const plan =
            operation.type === "present-user-get"
              ? {
                  kind: "twitch-present-user",
                  ...common,
                  index: operation.index,
                  ...(login === undefined ? {} : { user_login: login }),
                  users:
                    typeof operation.index === "number" && pool[operation.index]
                      ? [structuredClone(pool[operation.index]!)]
                      : [],
                }
              : {
                  kind: "twitch-random-users",
                  ...common,
                  requested_count: operation.count,
                  present_only: operation.presentOnly,
                  groups: structuredClone(operation.groups),
                  ...(operation.activeOnly ? { active_only: true } : {}),
                  population_size: population.populationSize,
                  ...(operation.excludeRoles
                    ? { exclude_roles: operation.excludeRoles }
                    : {}),
                  ...(operation.excludeLogins
                    ? { exclude_logins: operation.excludeLogins }
                    : {}),
                  users:
                    typeof operation.count === "number"
                      ? sampleObservedUsers(pool, operation.count, draw)
                      : [],
                };
          if (!current())
            throw new RequestError(
              "Twitch user selection changed or was canceled.",
              409,
            );
          return Schema.decodeUnknownSync(TwitchUserSelectionPlanSchema)(plan);
        }),
      ),
    status: () =>
      history
        .status()
        .pipe(
          Effect.map((value) =>
            Schema.decodeUnknownSync(TwitchKnownUsersStatusSchema)(value),
          ),
        ),
    forget: (input: TwitchKnownUsersForget, current: () => boolean) =>
      history.forget(
        Schema.decodeUnknownSync(TwitchKnownUsersForgetSchema)(input),
        current,
      ),
  };
}
export interface TwitchUserHooks {
  activityHistory?(
    accountId: string,
    userId: string,
    current: () => boolean,
  ): Promise<ObservedActivityHistory | undefined>;
  select(
    accountId: string,
    operation: TwitchUserSelectionOperation,
    selectedAt: number,
    current: () => boolean,
    live?: TwitchChattersSnapshot,
    roles?: TwitchDrawRoster,
  ): Promise<TwitchUserSelectionPlan>;
  status(): Promise<TwitchKnownUsersStatus>;
  forget(
    input: TwitchKnownUsersForget,
    current: () => boolean,
  ): Promise<{ forgotten: true }>;
}
