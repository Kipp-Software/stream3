import * as Effect from "effect/Effect";
import type { PlatformEvent } from "@stream3/contracts";
import { admitKickModeration } from "@stream3/live/accounts/kick-moderation";
import type { Accounts } from "@stream3/live/accounts/service";
import {
  AutomationInputAdmissionError,
  type ActivityJournal,
} from "@stream3/live/activity-journal";
import { normalizeEvent } from "@stream3/live/metrics/events";
import type { Metrics } from "@stream3/live/metrics/service";
import { external } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { metricAdmissionError } from "./provider-intake.ts";

export type KickRelayOptions = Pick<Accounts, "kickEventGuard" | "relayEvent">;

export function kickRelayIntake({
  events,
  metrics,
  accountId,
  kickEventGuard,
  relayEvent,
  maintenance,
  display,
}: KickRelayOptions & {
  events: ActivityJournal;
  metrics: Pick<typeof Metrics.Service, "guardedMetadata" | "guardedEvent">;
  accountId: (provider: "kick") => string | undefined;
  maintenance: () => boolean;
  display: (event: PlatformEvent) => void;
}) {
  const guard = (accountId: string) => {
    const current = kickEventGuard(accountId);
    return () => !maintenance() && current();
  };

  return Effect.fn(function* (event: PlatformEvent, reconcileOnly = false) {
    if (event.sourceId === "kick") {
      switch (event.type) {
        case "livestream.metadata.updated": {
          const id = accountId("kick") ?? "";
          return yield* metrics
            .guardedMetadata(event, {
              accountId: id,
              reconcileOnly,
              isCurrent: guard(id),
            })
            .pipe(Effect.mapError(metricAdmissionError));
        }
        case "moderation.banned": {
          let cleanupCurrent = () => false;
          const accepted = yield* admitKickModeration(
            events,
            event,
            (id) => (cleanupCurrent = guard(id)),
            reconcileOnly,
          );
          if (accepted && cleanupCurrent()) display(event);
          return accepted;
        }
        case "livestream.status.updated":
        case "channel.followed":
        case "channel.subscription.gifts":
        case "channel.subscription.new":
        case "channel.subscription.renewal":
        case "kicks.gifted":
        case "channel.reward.redemption.updated": {
          const statusOrFollow =
            event.type === "livestream.status.updated" ||
            event.type === "channel.followed";
          const captured = statusOrFollow ? structuredClone(event) : event;
          const activity = yield* Effect.try({
            try: () => normalizeEvent(captured, "kick"),
            catch: () =>
              new AutomationInputAdmissionError(
                "invalid",
                statusOrFollow
                  ? "Kick stream status or follow has invalid or unsupported public identity, state or timestamps."
                  : "Kick returned an invalid native reward or supporter event.",
              ),
          });
          if (!activity?.channelId)
            return yield* Effect.fail(
              new AutomationInputAdmissionError(
                "invalid",
                statusOrFollow
                  ? "Kick stream status or follow is missing its broadcaster identity."
                  : "Kick omitted the native event channel identity.",
              ),
            );
          if (!statusOrFollow && maintenance())
            return yield* Effect.fail(
              new RequestError("Live maintenance is in progress", 503),
            );
          return yield* metrics
            .guardedEvent(captured, {
              activity,
              kind:
                captured.type === "channel.followed"
                  ? "nativeFollow"
                  : captured.type === "channel.reward.redemption.updated"
                    ? "nativeReward"
                    : "activity",
              accountId: activity.channelId,
              reconcileOnly,
              isCurrent: guard(activity.channelId),
            })
            .pipe(Effect.mapError(metricAdmissionError));
        }
      }
    }

    // Only Accounts can bind ordinary relay chat to an authenticated session.
    if (reconcileOnly) return false;
    return yield* external(() => relayEvent(event));
  });
}
