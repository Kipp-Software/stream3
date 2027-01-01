import { makePresenceTicker } from "./presence.ts";
import type * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  YoutubePresenceFieldsSchema,
  youtubePresenceEvent,
  youtubePresenceCriteria,
  youtubePresenceAttributesStatus,
  youtubePresenceUserLimit,
  type MetricsSnapshot,
} from "@stream3/contracts";
import { projectYoutubePresenceUsers } from "@stream3/providers/youtube-presence";
import { RequestError } from "@stream3/workflows/errors";
import type { EventResources } from "../event-resources.ts";
import {
  readYoutubePresenceBase,
  readYoutubeHistoryEpoch,
  type YoutubePresenceBase,
} from "../youtube-users.ts";

type Ready = {
  status: "ready";
  accountId: string;
  broadcastId?: string;
  /** True only when end-to-end intake continuity is attested; false keeps observed-history ticks partial. */
  healthy: boolean;
  isCurrent(): boolean;
};
export type YoutubePresenceIdentity =
  | { status: "unavailable"; reason: string }
  | Ready;
export interface YoutubePresenceHooks {
  identity(): YoutubePresenceIdentity;
  readMetrics: Effect.Effect<MetricsSnapshot, unknown>;
  now?: () => number;
  monotonic?: () => number;
}
const interval = 60000;
class PresenceError extends RequestError {}

/** A complete bounded observation of committed chat history, never a truncated viewer list. */
export function projectYoutubePresence(
  base: YoutubePresenceBase,
  withinMinutes: number,
  tickId: string,
  continuousSince: number,
  snapshot?: MetricsSnapshot,
  broadcastId?: string,
) {
  const selected = base.candidates.filter(
    (user) =>
      user.lastActiveAt > base.observedAt - withinMinutes * interval &&
      user.lastActiveAt <= base.observedAt,
  );
  if (selected.length > youtubePresenceUserLimit)
    throw new PresenceError(
      `YouTube presence skipped: more than ${youtubePresenceUserLimit} observed chat participants are active within ${withinMinutes} minutes. Use a shorter threshold or wait for activity to expire; the next minute checks again.`,
      422,
    );
  const users = projectYoutubePresenceUsers(selected).sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  return Schema.decodeUnknownSync(YoutubePresenceFieldsSchema)({
    account_id: base.accountId,
    broadcaster_user_id: base.accountId,
    broadcastUserId: base.accountId,
    ...(broadcastId === undefined
      ? {}
      : { broadcastId, "broadcast.id": broadcastId }),
    tick_id: tickId,
    observed_at: new Date(base.observedAt).toISOString(),
    within_minutes: withinMinutes,
    interval_minutes: 1,
    history_epoch: base.historyEpoch,
    continuity_status:
      base.observedAt - continuousSince >= withinMinutes * interval
        ? "continuous"
        : "partial",
    users,
    active_chat_count: users.length,
    isTest: false,
    user_attributes_status: youtubePresenceAttributesStatus(users),
    ...liveFact(base.accountId, broadcastId, base.observedAt, snapshot),
  });
}

function liveFact(
  accountId: string,
  broadcastId: string | undefined,
  observedAt: number,
  snapshot?: MetricsSnapshot,
) {
  const source =
    broadcastId &&
    snapshot?.sources.find(
      (value) =>
        value.id === "youtube" &&
        value.kind === "youtube" &&
        value.accountId === accountId &&
        value.resourceId === broadcastId &&
        value.enabled &&
        value.status === "connected",
    );
  const reading = source && snapshot?.metrics["youtube.is_live"];
  if (
    !reading ||
    reading.sourceId !== "youtube" ||
    reading.status !== "fresh" ||
    reading.origin === "manual" ||
    typeof reading.value !== "boolean" ||
    !Number.isSafeInteger(reading.receivedAt) ||
    !Number.isSafeInteger(reading.observedAt) ||
    reading.receivedAt > observedAt ||
    reading.observedAt > observedAt ||
    observedAt - reading.receivedAt > reading.staleAfterMs
  )
    return { live_status: "unavailable" } as const;
  return {
    isLive: reading.value,
    live_status: "available",
    live_observed_at: new Date(reading.observedAt).toISOString(),
  } as const;
}

export const makeYoutubePresenceTicker = (
  store: EventResources,
  hooks: YoutubePresenceHooks,
) =>
  makePresenceTicker<Ready, YoutubePresenceBase>(store, hooks, {
    source: "youtube",
    pageSize: youtubePresenceUserLimit,
    event: youtubePresenceEvent,
    label: "YouTube",
    criteria: (trigger) => {
      const criteria = youtubePresenceCriteria(trigger.youtubePresence);
      return criteria
        ? { mode: "recent", withinMinutes: criteria.withinMinutes }
        : undefined;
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
    sameIdentity: (captured, latest) =>
      captured.broadcastId === latest.broadcastId,
    readRecent: (accountId, wall, minutes) =>
      readYoutubePresenceBase(store.orm, accountId, wall, minutes),
    readEpoch: (accountId) => readYoutubeHistoryEpoch(store.orm, accountId),
    project: (base, criteria, id, continuity, metrics, ready) => {
      if (criteria.mode !== "recent")
        throw new Error("Unsupported presence policy");
      return projectYoutubePresence(
        base,
        criteria.withinMinutes,
        id,
        continuity,
        metrics,
        ready.broadcastId,
      );
    },
  });
