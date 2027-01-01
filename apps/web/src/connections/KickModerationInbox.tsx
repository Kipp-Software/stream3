import { SectionActions } from "../ui/SectionActions";
import { RefreshCw as SectionRefreshIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { KickModerationInbox as Inbox } from "@stream3/contracts";
import { Text } from "../ui/Text";
import { Button } from "../ui/Button";

const reasons = {
  "invalid-payload":
    "This notification contains unsupported or invalid fields.",
  capacity:
    "Local Kick event storage is full. Review reward counters, First Words and Kick user history in Connections, free capacity, then retry this event.",
  expired:
    "This notification is outside the retained receipt window. It may have been processed before.",
  "identity-conflict":
    "This notification conflicts with an earlier event identity.",
  "account-mismatch":
    "Reconnect the original Kick account to check this notification safely.",
};

export function KickModerationInbox({
  client,
  active,
}: {
  client: Stream3Client;
  active: boolean;
}) {
  const [state, setState] = useState<Inbox | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!active) return;
    let alive = true;
    void client.request("/api/accounts/kick/moderation-inbox", {}).then(
      (value) => {
        if (alive) {
          setState(value);
          setError("");
        }
      },
      () => {
        if (alive)
          setError(
            "Kick event delivery status is unavailable. Connect the gateway, then refresh.",
          );
      },
    );
    return () => {
      alive = false;
    };
  }, [client, active]);
  async function refresh() {
    setBusy(true);
    try {
      setState(await client.request("/api/accounts/kick/moderation-inbox", {}));
      setError("");
    } catch {
      setError(
        "Could not refresh Kick delivery. The selected event is unchanged.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function retry() {
    const selected = state?.head;
    if (!selected?.reason) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await client.request(
        "/api/accounts/kick/moderation-inbox/retry",
        selected,
      );
      setState(result.status);
      setError("");
      setNotice("The selected event was accepted. Delivery can resume.");
    } catch {
      setError(
        "The selected event could not be accepted. Free counter space, reconnect the original account if needed, then refresh and retry. The queued event is retained.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function discard() {
    const selected = state?.head;
    if (!selected?.reason) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await client.request(
        "/api/accounts/kick/moderation-inbox/discard",
        selected,
      );
      setState(result.status);
      setError("");
      setNotice(
        result.outcome === "discarded"
          ? "The selected event was discarded. Delivery can resume."
          : result.outcome === "accepted"
            ? "The selected event was already accepted. Delivery can resume."
            : "The selected event is no longer pending. No other event was discarded.",
      );
    } catch {
      setError(
        "The discard outcome could not be confirmed. Refresh before retrying; only the selected event can be discarded.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Text as="p" size="small">
        Kick event delivery{state ? ` · ${state.pending} waiting` : ""}
      </Text>
      {error && (
        <Text as="p" size="small" tone="danger" role="alert">
          {error}
        </Text>
      )}
      {notice && (
        <Text as="output" paragraph size="small">
          {notice}
        </Text>
      )}
      {state?.head?.reason && (
        <>
          <Text as="p" size="small" tone="danger" role="alert">
            Delivery is blocked. {reasons[state.head.reason]}
          </Text>
          <Text as="p" size="small" tone="muted">
            Account: {state.head.accountId || "unknown"}. Event: {state.head.id}
            . Event time: {state.head.observedAt}.
          </Text>
          <Text as="p" size="small" tone="muted">
            Discarding removes only this notification and cannot undo actions
            already accepted. Later notifications remain queued. Gift
            notifications support at most 100 unique recipients; larger or
            invalid lists are held in full, alongside invalid subscription and
            moderation events.
          </Text>
          {state.head.reason === "capacity" && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void retry()}
            >
              Retry blocked event
            </Button>
          )}
          <Button
            variant="secondary"
            disabled={busy}
            loading={busy}
            onClick={() => void discard()}
          >
            Discard blocked event and resume
          </Button>
        </>
      )}
      <SectionActions>
        <Button
          size="small"
          aria-label="Refresh Kick delivery"
          title="Refresh Kick delivery"
          variant="secondary"
          disabled={busy}
          onClick={() => void refresh()}
        >
          <SectionRefreshIcon size={13} aria-hidden="true" /> Refresh
        </Button>
      </SectionActions>
    </>
  );
}
