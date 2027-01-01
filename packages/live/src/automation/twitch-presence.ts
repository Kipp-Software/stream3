import {
  audienceCapture,
  recordPresence,
  reportAudienceError,
} from "../audience.ts";
import { makePresenceTicker } from "./presence.ts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  TwitchPresenceFieldsSchema,
  TwitchPresenceUserSchema,
  twitchPresenceEvent,
  twitchPresenceCriteria,
  twitchPresenceAttributesStatus,
  twitchPresenceUserLimit,
  type MetricsSnapshot,
  type TwitchPresenceCriteria,
} from "@stream3/contracts";
import type { TwitchChattersSnapshot } from "@stream3/providers/twitch-chatters";
import { RequestError } from "@stream3/workflows/errors";
import type { EventResources } from "../event-resources.ts";
import {
  readTwitchPresenceBase,
  readTwitchHistoryEpoch,
  type TwitchPresenceBase,
} from "../twitch-users.ts";
import { presenceContext } from "./presence-context.ts";

type Ready = {
  status: "ready";
  accountId: string;
  scopes: readonly string[];
  healthy: boolean;
  isCurrent(): boolean;
};
export type TwitchPresenceIdentity =
  | Ready
  | { status: "unavailable"; reason: string };
export interface TwitchPresenceHooks {
  identity(): TwitchPresenceIdentity;
  readMetrics: Effect.Effect<MetricsSnapshot, unknown>;
  readLive(
    accountId: string,
    current: () => boolean,
    signal: AbortSignal,
  ): Promise<TwitchChattersSnapshot>;
  now?: () => number;
  monotonic?: () => number;
}
const minute = 60000;
const interval = (criteria: TwitchPresenceCriteria) =>
  (criteria.mode === "recent" ? 1 : criteria.intervalMinutes) * minute;
const policyKey = (criteria: TwitchPresenceCriteria) =>
  criteria.mode === "recent"
    ? `recent:${criteria.withinMinutes}`
    : `live:${criteria.intervalMinutes}`;
const requiredScope = (criteria: TwitchPresenceCriteria) =>
  criteria.mode === "recent" ? "user:read:chat" : "moderator:read:chatters";
class PresenceError extends RequestError {}

/** The complete selected observation is projected, never a silent prefix of a larger channel. */
export function projectTwitchPresence(
  base: TwitchPresenceBase | TwitchChattersSnapshot,
  criteria: TwitchPresenceCriteria,
  tickId: string,
  continuousSince: number,
  snapshot?: MetricsSnapshot,
) {
  const recent = criteria.mode === "recent" && "candidates" in base;
  if ((criteria.mode === "recent") !== recent)
    throw new PresenceError(
      "Twitch presence capture does not match the selected mode.",
      409,
    );
  const selected = recent
    ? base.candidates.filter(
        (user) =>
          user.lastActiveAt >
            base.observedAt - criteria.withinMinutes * minute &&
          user.lastActiveAt <= base.observedAt,
      )
    : "users" in base
      ? base.users
      : [];
  if (selected.length > twitchPresenceUserLimit)
    throw new PresenceError(
      `Twitch presence skipped: more than ${twitchPresenceUserLimit} participants match this mode. Use a shorter recent-activity window or wait for a smaller complete list.`,
      422,
    );
  const users = selected
    .map((user) =>
      Schema.decodeUnknownSync(TwitchPresenceUserSchema)({
        id: user.id,
        userName: user.login,
        display: user.name,
        ...(recent
          ? {
              ...(user.role === undefined ? {} : { role: user.role }),
              ...(user.isSubscribed === undefined
                ? {}
                : { isSubscribed: user.isSubscribed }),
            }
          : {}),
      }),
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return Schema.decodeUnknownSync(TwitchPresenceFieldsSchema)({
    account_id: base.accountId,
    broadcaster_user_id: base.accountId,
    broadcastUserId: base.accountId,
    tick_id: tickId,
    observed_at: new Date(base.observedAt).toISOString(),
    mode: criteria.mode,
    ...(criteria.mode === "recent"
      ? { within_minutes: criteria.withinMinutes }
      : {}),
    interval_minutes: interval(criteria) / minute,
    history_epoch: recent ? base.historyEpoch : null,
    continuity_status:
      recent &&
      base.observedAt - continuousSince >= criteria.withinMinutes * minute
        ? "continuous"
        : "partial",
    users,
    active_chat_count: users.length,
    isTest: false,
    user_attributes_status: twitchPresenceAttributesStatus(users),
    ...presenceContext("twitch", base.accountId, base.observedAt, snapshot),
  });
}

export const makeTwitchPresenceTicker = (
  store: EventResources,
  hooks: TwitchPresenceHooks,
) =>
  makePresenceTicker<Ready, TwitchPresenceBase | TwitchChattersSnapshot>(
    store,
    hooks,
    {
      source: "twitch",
      pageSize: twitchPresenceUserLimit,
      event: twitchPresenceEvent,
      label: "Twitch",
      criteria: (trigger) => twitchPresenceCriteria(trigger.twitchPresence),
      key: policyKey,
      compare: (a, b) =>
        policyKey(a) < policyKey(b) ? -1 : policyKey(a) > policyKey(b) ? 1 : 0,
      diagnosticFields: (criteria) => ({ mode: criteria.mode }),
      permission: (ready, criteria) =>
        ready.scopes.includes(requiredScope(criteria))
          ? undefined
          : `Twitch ${criteria.mode === "recent" ? "recent activity" : "live chat connections"} requires ${requiredScope(criteria)}. Reconnect Twitch in Connections.`,
      sameIdentity: () => true,
      readRecent: (accountId, wall, minutes) =>
        readTwitchPresenceBase(store.orm, accountId, wall, minutes),
      readEpoch: (accountId) => readTwitchHistoryEpoch(store.orm, accountId),
      readLive: (accountId, current, signal) =>
        hooks.readLive(accountId, current, signal),
      tracking: (ready, wall) =>
        Effect.gen(function* () {
          const channel = {
            platform: "twitch" as const,
            accountId: ready.accountId,
          };
          const capture = yield* audienceCapture(store.orm, channel, wall);
          if (!capture) return;
          const failed = (message: string) =>
            reportAudienceError(
              store.orm,
              channel,
              capture.generation,
              message,
            );
          if (!ready.scopes.includes("moderator:read:chatters")) {
            yield* failed("Reconnect Twitch with permission to read chatters.");
            return;
          }
          return {
            accept: (
              base: TwitchChattersSnapshot | TwitchPresenceBase,
              current: () => boolean,
            ) => {
              if (!("users" in base))
                return failed("No complete Twitch roster.");
              return recordPresence(store.orm, {
                ...channel,
                ...capture,
                observedAt: base.observedAt,
                userIds: base.users.map((u) => u.id),
                isCurrent: () => {
                  const latest = hooks.identity();
                  return (
                    current() &&
                    latest.status === "ready" &&
                    latest.scopes.includes("moderator:read:chatters")
                  );
                },
              });
            },
            failed,
          };
        }),
      project: projectTwitchPresence,
    },
  );
