import { useEffect, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { ObsAutomationIntake as Intake } from "@stream3/contracts";
import { Text } from "../ui/Text";
import { Button } from "../ui/Button";

export function ObsAutomationIntake({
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
          const next = await client.request("/api/obs/automation-intake", {});
          if (alive) {
            setState(next);
            setError("");
          }
        }
      } catch {
        if (alive)
          setError(
            "Production event status is unavailable. Retry when Live reconnects.",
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
        await client.request("/api/obs/automation-intake/resume", {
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
          Retrying production event storage.{" "}
          {state.queued + Number(state.pending)} events are waiting in order.
        </Text>
      )}
      {state?.status === "paused" && (
        <>
          <Text as="p" role="alert" tone="danger" size="small">
            Production events are paused. Events during this gap are lost and
            cannot be replayed. Show controls and meters remain available.
          </Text>
          <Text as="p" size="small" tone="muted">
            {state.gap.reason === "restart"
              ? "Live restarted before intake closed cleanly."
              : state.gap.reason === "overload"
                ? "The observation buffer filled."
                : state.gap.reason === "expired"
                  ? "An observation expired before admission."
                  : "An observation could not be admitted."}{" "}
            {state.drain.status === "idle"
              ? "Retained events have drained. Resume to collect new events."
              : `${state.queued + Number(state.pending)} retained events are ${state.drain.status === "retrying" ? "waiting for admission to recover" : "draining"}.`}
          </Text>
          <Button
            variant="secondary"
            loading={busy}
            disabled={busy || state.drain.status !== "idle"}
            onClick={() => void resume()}
          >
            Resume production events
          </Button>
        </>
      )}
    </>
  );
}
