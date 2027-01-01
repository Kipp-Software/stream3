import { useEffect, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { TwitchOperationalIntake as Intake } from "@stream3/contracts";
import { Text } from "../ui/Text";
import { Button } from "../ui/Button";

export function TwitchOperationalIntake({
  client,
  active,
}: {
  client: Stream3Client;
  active: boolean;
}) {
  const [state, setState] = useState<Intake | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        if (document.visibilityState === "visible") {
          const next = await client.request(
            "/api/accounts/twitch/operational-intake",
            {},
          );
          if (alive) {
            setState(next);
            setError("");
          }
        }
      } catch {
        if (alive)
          setError(
            "Twitch automation event status is unavailable. Retry when Live reconnects.",
          );
      }
      if (alive) timer = setTimeout(() => void poll(), 2000);
    };
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [client, active]);
  async function resume() {
    if (state?.status !== "paused") return;
    setBusy(true);
    setError("");
    try {
      setState(
        await client.request("/api/accounts/twitch/operational-intake/resume", {
          gapId: state.gap.id,
        }),
      );
    } catch {
      setError(
        "Could not resume. Wait for retained events to drain, then refresh this page and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {error && (
        <Text as="p" role="alert" tone="danger" size="small">
          {error}
        </Text>
      )}
      {!state && !error && (
        <Text as="output" tone="muted">
          Checking event delivery…
        </Text>
      )}
      {state?.status === "ready" && !error && (
        <Text as="output">
          Automation queue ready · {state.queued + Number(state.pending)}{" "}
          waiting
        </Text>
      )}
      {state?.status === "retrying" && (
        <Text as="output" paragraph size="small">
          Retrying Twitch event storage. {state.queued + Number(state.pending)}{" "}
          events are waiting in order.
        </Text>
      )}
      {state?.status === "paused" && (
        <>
          <Text as="p" role="alert" tone="danger" size="small">
            Twitch automation events are paused. This affects ad breaks, Shield
            Mode, outgoing shoutouts, AutoMod messages and term changes. Events
            during this gap are lost and cannot be replayed. Chat and account
            controls remain available.
          </Text>
          <Text as="p" size="small" tone="muted">
            {state.gap.accountId &&
              `Affected account: ${state.gap.accountId}. `}
            {state.gap.reason === "disconnected"
              ? "Delivery was interrupted. Some events may be missing."
              : state.gap.reason === "restart"
                ? "Live restarted before event saving finished."
                : state.gap.reason === "overload"
                  ? "The event buffer filled."
                  : state.gap.reason === "expired"
                    ? "An event expired before it could be saved."
                    : "An event could not be saved."}{" "}
            {state.drain.status === "idle"
              ? "Retained events have drained. Resume to collect new events."
              : `${state.queued + Number(state.pending)} retained events are ${state.drain.status === "retrying" ? "waiting to be saved" : "draining"}.`}
          </Text>
          <Button
            variant="secondary"
            loading={busy}
            disabled={busy || state.drain.status !== "idle"}
            onClick={() => void resume()}
          >
            Resume Twitch automation events
          </Button>
        </>
      )}
    </>
  );
}
