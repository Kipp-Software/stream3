import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import type { PluginRelayQueue, PluginWebhook } from "@stream3/contracts";
import { Button } from "../ui/Button";
import { CheckboxField } from "../ui/Checkbox";
import {
  ConfirmDialog,
  Dialog,
  DialogFooter,
  dialogLayout,
} from "../ui/Dialog";
import { focusStyles } from "../ui/focus.styles";
import { Text } from "../ui/Text";
import { Section } from "../ui/Section";
import { colors, space, type } from "../ui/tokens.stylex";

export function PluginWebhookQueue({
  client,
  webhook,
  sourceName,
  disabled,
  onClose,
}: {
  client: Stream3Client;
  webhook: PluginWebhook;
  sourceName: string;
  disabled: boolean;
  onClose: () => void;
}) {
  const [queue, setQueue] = useState<PluginRelayQueue | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const finalFocus = useRef<HTMLElement>(null);
  const status = useRef<HTMLOutputElement>(null);
  const generation = useRef(0);
  if (confirm && disabled && !busy) setConfirm(false);
  const [previous, setPrevious] = useState({
    client,
    id: webhook.id,
    revision: webhook.revision,
    refresh,
  });
  const changed =
    previous.client !== client ||
    previous.id !== webhook.id ||
    previous.revision !== webhook.revision;
  if (changed || previous.refresh !== refresh) {
    if (changed) setNotice("");
    setPrevious({
      client,
      id: webhook.id,
      revision: webhook.revision,
      refresh,
    });
    setBusy(true);
    setQueue(null);
    setSelected([]);
    setConfirm(false);
    setError("");
  }
  useEffect(() => {
    const current = ++generation.current;
    const controller = new AbortController();

    void client
      .request(
        "/api/plugins/webhooks/inbox",
        {
          id: webhook.id,
          expectedRevision: webhook.revision,
        },
        { signal: controller.signal },
      )
      .then((result) => {
        if (!controller.signal.aborted && generation.current === current)
          setQueue(result);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load queued events.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => {
      generation.current = generation.current + 1;
      controller.abort();
    };
  }, [client, webhook.id, webhook.revision, refresh]);
  async function discard() {
    if (!confirm || disabled || busy || !selected.length) return;
    const current = generation.current;
    setBusy(true);
    setError("");
    try {
      const result = await client.request("/api/plugins/webhooks/discard", {
        id: webhook.id,
        expectedRevision: webhook.revision,
        ids: selected,
      });
      if (generation.current !== current) return;
      finalFocus.current = status.current;
      setNotice(
        `${result.discarded} ${result.discarded === 1 ? "event" : "events"} discarded. Provider retries will remain deduplicated.`,
      );
      setRefresh((value) => value + 1);
    } catch (cause) {
      if (generation.current !== current) return;
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not discard events. Refresh before trying again.",
      );
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }
  function exportEvents() {
    if (!queue?.events.length) return;
    const file = new Blob(
      [
        JSON.stringify(
          {
            sourceId: webhook.id,
            exportedAt: new Date().toISOString(),
            ...queue,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = `stream3-${webhook.sourceId}-queued-events.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <Dialog
      title="Queued webhook events"
      onClose={onClose}
      busy={busy}
      xstyle={[dialogLayout.column, dialogLayout.wide]}
    >
      <div {...stylex.props(dialogLayout.scroll)}>
        <Text size="small" tone="muted">
          Events stay here until the host commits them. Events from older
          configurations or outside the replay window are held. Export a copy
          before discarding anything you still need. Only held events can be
          discarded; this does not reverse alerts already delivered.
        </Text>
        {busy && !confirm && (
          <Text as="output" size="small">
            Loading…
          </Text>
        )}
        {queue && (
          <Text size="small">
            Showing {queue.events.length} of {queue.pending} queued events,
            oldest first.
          </Text>
        )}
        {queue?.events.map((event) => (
          <div key={event.id} {...stylex.props(styles.event)}>
            <CheckboxField
              label={`${event.id} · configuration ${event.revision}`}
              checked={selected.includes(event.id)}
              disabled={disabled || busy || !event.discardable}
              onCheckedChange={(checked) => {
                setSelected((current) =>
                  checked
                    ? [...current, event.id]
                    : current.filter((id) => id !== event.id),
                );
                setConfirm(false);
              }}
            />
            <Text size="small" tone="muted">
              Received {new Date(event.received).toLocaleString()} ·{" "}
              {event.discardable ? "Held" : "Awaiting delivery"}
            </Text>
            <Section title="View payload" open={false}>
              <pre {...stylex.props(styles.payload)}>
                {JSON.stringify(event.event, null, 2)}
              </pre>
            </Section>
          </div>
        ))}
      </div>
      <DialogFooter>
        <output
          ref={status}
          tabIndex={-1}
          {...stylex.props(styles.status, focusStyles.visible)}
        >
          {notice}
        </output>
        {(error || disabled) && !confirm && (
          <Text
            as="p"
            size="small"
            tone="danger"
            role="alert"
            xstyle={styles.feedback}
          >
            {error ||
              "Reconnect to the webhook queue before discarding events."}
          </Text>
        )}
        <div {...stylex.props(styles.actions)}>
          <Button
            size="small"
            disabled={disabled || busy}
            onClick={() => {
              setNotice("");
              setRefresh((value) => value + 1);
            }}
          >
            Refresh
          </Button>
          <Button
            size="small"
            disabled={busy || !queue?.events.length}
            onClick={exportEvents}
          >
            Export shown events
          </Button>
          <Button
            size="small"
            variant="danger"
            disabled={disabled || busy || !selected.length}
            onClick={(event) => {
              finalFocus.current = event.currentTarget;
              setNotice("");
              setError("");
              setConfirm(true);
            }}
          >
            Discard selected
          </Button>
        </div>
      </DialogFooter>
      {confirm && (
        <ConfirmDialog
          title={`Discard ${selected.length} selected ${selected.length === 1 ? "event" : "events"} from ${sourceName}?`}
          description="These held events will not appear as alerts. Provider retries will remain deduplicated, so they cannot restore discarded events."
          confirmLabel="Confirm discard"
          finalFocus={finalFocus}
          busy={busy}
          error={error}
          onClose={() => setConfirm(false)}
          onConfirm={() => void discard()}
        />
      )}
    </Dialog>
  );
}
const styles = stylex.create({
  feedback: { overflowWrap: "anywhere" },
  status: {
    display: "block",
    fontSize: type.label,
    lineHeight: 1.5,
    marginBottom: { default: space.md, ":empty": 0 },
  },
  event: {
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingTop: space.md,
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    overflowWrap: "anywhere",
  },
  payload: {
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    fontSize: type.caption,
  },
  actions: { display: "flex", flexWrap: "wrap", gap: space.md },
});
