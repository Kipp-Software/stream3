import { makePresenceTicker } from "./presence.ts";
import { presenceContext } from "./presence-context.ts";
import type * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  KickPresenceFieldsSchema,
  isAutomationValue,
  KickPresenceUserSchema,
  kickPresenceEvent,
  kickPresenceMinutes,
  kickPresenceUserLimit,
  type MetricsSnapshot,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import type { EventResources } from "../event-resources.ts";
import {
  readKickPresenceBase,
  readKickHistoryEpoch,
  type KickPresenceBase,
} from "../kick-users.ts";

type Ready = {
  status: "ready";
  accountId: string;
  /** True only when end-to-end intake continuity is attested; false keeps observed-history ticks partial. */
  healthy: boolean;
  isCurrent(): boolean;
};
export type KickPresenceIdentity =
  | { status: "unavailable"; reason: string }
  | Ready;
export interface KickPresenceHooks {
  identity(): KickPresenceIdentity;
  readMetrics: Effect.Effect<MetricsSnapshot, unknown>;
  now?: () => number;
  monotonic?: () => number;
}
const interval = 60000;
class PresenceError extends RequestError {}

/** Complete public projection; the internal 101st row proves overflow instead of truncating success. */
export function projectKickPresence(
  base: KickPresenceBase,
  withinMinutes: number,
  tickId: string,
  continuousSince: number,
  snapshot?: MetricsSnapshot,
) {
  const selected = base.candidates.filter(
    (user) =>
      user.lastActiveAt > base.observedAt - withinMinutes * interval &&
      user.lastActiveAt <= base.observedAt,
  );
  if (selected.length > kickPresenceUserLimit)
    throw new PresenceError(
      `Kick presence skipped: more than 100 observed chat participants are active within ${withinMinutes} minutes. Use a shorter threshold or wait for activity to expire; the next minute checks again.`,
      422,
    );
  const basicUsers = selected
    .map((user) =>
      Schema.decodeUnknownSync(KickPresenceUserSchema)({
        id: user.id,
        userName: user.login,
        display: user.name,
      }),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  const enriched = selected
    .map((user) => ({
      id: user.id,
      userName: user.login,
      display: user.name,
      ...(user.role === undefined ? {} : { role: user.role }),
      ...(user.isSubscribed === undefined
        ? {}
        : { isSubscribed: user.isSubscribed }),
      ...(user.role === undefined && user.isSubscribed === undefined
        ? {}
        : {
            attributes_observed_at: new Date(user.lastActiveAt).toISOString(),
          }),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const hasAttributes = enriched.some(
    (user) => user.attributes_observed_at !== undefined,
  );
  const attributesStatus = !hasAttributes
    ? "unavailable"
    : enriched.every(
          (user) => user.role !== undefined && user.isSubscribed !== undefined,
        )
      ? "available"
      : "partial";
  const fields = {
    account_id: base.accountId,
    broadcaster_user_id: base.accountId,
    broadcastUserId: base.accountId,
    tick_id: tickId,
    observed_at: new Date(base.observedAt).toISOString(),
    within_minutes: withinMinutes,
    history_epoch: base.historyEpoch,
    continuity_status:
      base.observedAt - continuousSince >= withinMinutes * interval
        ? "continuous"
        : "partial",
    users: enriched,
    active_chat_count: enriched.length,
    isTest: false,
    user_attributes_status: attributesStatus,
    ...presenceContext("kick", base.accountId, base.observedAt, snapshot),
  };
  const fits = isAutomationValue(fields as unknown);
  return Schema.decodeUnknownSync(KickPresenceFieldsSchema)(
    fits
      ? fields
      : {
          ...fields,
          users: basicUsers,
          user_attributes_status: "overflow",
        },
  );
}

export const makeKickPresenceTicker = (
  store: EventResources,
  hooks: KickPresenceHooks,
) =>
  makePresenceTicker<Ready, KickPresenceBase>(store, hooks, {
    source: "kick",
    pageSize: kickPresenceUserLimit,
    event: kickPresenceEvent,
    label: "Kick",
    criteria: (trigger) => {
      const minutes = kickPresenceMinutes(trigger.kickPresence);
      return minutes === undefined
        ? undefined
        : { mode: "recent", withinMinutes: minutes };
    },
    key: (criteria) =>
      String(
        criteria.mode === "recent"
          ? criteria.withinMinutes
          : criteria.intervalMinutes,
      ),
    compare: (a, b) =>
      (a.mode === "recent" ? a.withinMinutes : a.intervalMinutes) -
      (b.mode === "recent" ? b.withinMinutes : b.intervalMinutes),
    diagnosticFields: (criteria) => ({
      within_minutes:
        criteria.mode === "recent"
          ? criteria.withinMinutes
          : criteria.intervalMinutes,
    }),
    permission: () => undefined,
    sameIdentity: () => true,
    readRecent: (accountId, wall, minutes) =>
      readKickPresenceBase(store.orm, accountId, wall, minutes),
    readEpoch: (accountId) => readKickHistoryEpoch(store.orm, accountId),
    project: (base, criteria, id, continuity, metrics) => {
      if (criteria.mode !== "recent")
        throw new Error("Unsupported presence policy");
      return projectKickPresence(
        base,
        criteria.withinMinutes,
        id,
        continuity,
        metrics,
      );
    },
  });
