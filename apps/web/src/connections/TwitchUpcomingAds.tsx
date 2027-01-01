import { useEffect, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { TwitchUpcomingAdsStatus } from "@stream3/contracts";
import { Text } from "../ui/Text";

export function TwitchUpcomingAds({
  client,
  active,
}: {
  client: Stream3Client;
  active: boolean;
}) {
  const [state, setState] = useState<TwitchUpcomingAdsStatus | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        if (document.visibilityState === "visible") {
          const next = await client.request(
            "/api/accounts/twitch/upcoming-ads",
            {},
          );
          if (alive) {
            setState(next);
            setError(false);
          }
        }
      } catch {
        if (alive) setError(true);
      }
      if (alive) timer = setTimeout(() => void poll(), 2000);
    };
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [client, active]);
  if (error)
    return (
      <Text as="p" role="alert" tone="warning" size="small">
        Upcoming-ad status is unavailable. Reconnect Live to check schedule
        warnings.
      </Text>
    );
  if (!state)
    return (
      <Text as="output" tone="muted">
        Checking the ad schedule…
      </Text>
    );
  const idle = {
    "no-demand": "Enable an Upcoming ad trigger to monitor the schedule.",
    disconnected: "Connect Twitch to monitor upcoming ads.",
    "missing-scope": "Reconnect Twitch to grant ad-read access.",
    offline: "Waiting for the channel to go live.",
  };
  return (
    <>
      <Text
        as="output"
        paragraph
        size="small"
        tone={state.status === "unavailable" ? "warning" : "muted"}
      >
        {state.status === "idle"
          ? idle[state.reason]
          : state.status === "unavailable"
            ? state.message
            : state.nextMinute
              ? `Ready for the ${state.nextMinute}-minute warning.`
              : "Waiting for the next ad schedule."}
      </Text>
      {state.status !== "idle" && (
        <Text as="p" size="small" tone="muted">
          Warnings follow the reported schedule from five to one minute before
          an ad. If fresh channel and schedule reads take more than ten seconds,
          the warning is skipped. Accepted actions can execute later in their
          queue.
        </Text>
      )}
      {state.pending && (
        <Text as="p" size="small" tone="muted">
          A schedule warning is waiting to be accepted.
        </Text>
      )}
      {state.lastMissed && (
        <Text as="p" role="alert" size="small" tone="warning">
          A {state.lastMissed.minutes}-minute warning was missed:{" "}
          {state.lastMissed.reason} Missed warnings are not replayed.
        </Text>
      )}
    </>
  );
}
