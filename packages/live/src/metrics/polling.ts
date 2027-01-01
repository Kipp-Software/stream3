import * as Queue from "effect/Queue";
import {
  kickViewerCountEvent,
  twitchViewerCountEvent,
  type AutomationInput,
  type PlatformEvent,
  type SourceConfig,
} from "@stream3/contracts";

import type { MetricBatch } from "./repository.ts";
export type ViewerBaseline =
  | { type: "unobserved" }
  | { type: "live"; count: number };
export type ViewerObservation = {
  batchId: string;
  requestRevision: number;
  continuity: number;
};
export function resetViewerContinuity(control: PollingControl) {
  if (!control.viewers) return;
  control.viewers.continuity++;
  control.viewers.baseline = { type: "unobserved" };
}
export function viewerSample(
  source: SourceConfig,
  batch: MetricBatch,
  baseline: ViewerBaseline,
) {
  const count = batch.updates.find(
    (update) => update.key === `${source.id}.viewers`,
  )?.value;
  const live = batch.updates.find(
    (update) => update.key === `${source.id}.is_live`,
  )?.value;
  if (
    typeof live !== "boolean" ||
    typeof count !== "number" ||
    !Number.isSafeInteger(count) ||
    count < 0
  )
    throw new Error(
      "Viewer observation requires a valid live state and viewer count",
    );
  if (source.kind !== "kick" && source.kind !== "twitch")
    throw new Error(
      "Viewer observations require a managed Twitch or Kick source",
    );
  const input: AutomationInput | undefined =
    live && baseline.type === "live" && baseline.count !== count
      ? {
          id: JSON.stringify([
            `${source.kind}-viewers`,
            source.accountId,
            batch.id,
          ]),
          type: "event",
          source: source.kind,
          event:
            source.kind === "kick"
              ? kickViewerCountEvent
              : twitchViewerCountEvent,
          userId: "",
          fields: {
            account_id: source.accountId,
            broadcaster_user_id: source.accountId,
            viewer_count: count,
            ...(source.kind === "twitch" ? { viewerCount: count } : {}),
            previous_viewer_count: baseline.count,
            observed_at: new Date(batch.observedAt).toISOString(),
            observation_kind: "poll",
          },
        }
      : undefined;
  return {
    input,
    baseline: live
      ? { type: "live" as const, count }
      : { type: "unobserved" as const },
    deadline: batch.observedAt + source.intervalMs * 3,
  };
}
/** Owned by one metric worker; wakeups coalesce, durable events do not. */
export type PollingControl = {
  state: "unknown" | "live" | "offline";
  healthy: boolean;
  revision: number;
  observedAt: number;
  totalsDirty: boolean;
  totalsRevision: number;
  wake: Queue.Queue<void>;
  viewers?: { continuity: number; baseline: ViewerBaseline };
};
export function pollingEvent(
  control: PollingControl,
  source: SourceConfig,
  event: PlatformEvent,
) {
  const payload = event.payload as Record<string, unknown>;
  const broadcaster = payload.broadcaster as
    | { user_id?: string | number }
    | undefined;
  const accountId =
    source.kind === "twitch"
      ? payload.broadcaster_user_id
      : broadcaster?.user_id;
  if (
    String(accountId) !== source.accountId ||
    event.observedAt < control.observedAt
  )
    return;
  let state: PollingControl["state"] | undefined;
  if (event.type === "stream.online") state = "live";
  if (event.type === "stream.offline") state = "offline";
  if (
    event.type === "livestream.status.updated" &&
    typeof payload.is_live === "boolean"
  )
    state = payload.is_live ? "live" : "offline";
  if (["channel.update", "livestream.metadata.updated"].includes(event.type)) {
    // Invalidate older in-flight reads without starting another metadata request.
    control.revision++;
  }
  if (state) {
    if (state === "offline") resetViewerContinuity(control);
    control.observedAt = event.observedAt;
    control.state = state;
    control.revision++;
    Queue.offerUnsafe(control.wake, undefined);
  }
  if (
    [
      "channel.follow",
      "channel.subscribe",
      "channel.subscription.end",
      "channel.subscription.gift",
    ].includes(event.type)
  ) {
    control.totalsDirty = true;
    control.totalsRevision++;
    Queue.offerUnsafe(control.wake, undefined);
  }
}
