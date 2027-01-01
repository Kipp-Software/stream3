import { SectionActions } from "../ui/SectionActions";
import { RefreshCw as SectionRefreshIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import {
  youtubeBroadcastLimit,
  type AccountConnection,
  type YoutubeBroadcastMonitoringChange,
  type YoutubeBroadcastMonitoringStatus,
} from "@stream3/contracts";
import { Inspector } from "../ui/Inspector";
import { ContentSection } from "../ui/ContentSection";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import { CheckboxField } from "../ui/Checkbox";
import { Text } from "../ui/Text";
import { colors, space, type } from "../ui/tokens.stylex";

export function YoutubeBroadcastMonitoring({
  client,
  active,
  accounts,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
}) {
  const account = accounts.find((value) => value.provider === "youtube");
  const accountKey = JSON.stringify([
    account?.accountId,
    account?.status,
    account?.connectedAt,
    account?.scopes,
  ]);
  const expanded = active;
  const [state, setState] = useState<YoutubeBroadcastMonitoringStatus | null>(
    null,
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [autoDraft, setAutoDraft] = useState<boolean | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current,
      controller = new AbortController();
    setState(null);
    setError("");
    setBusy(false);
    if (active && expanded)
      void client
        .request(
          "/api/accounts/youtube/broadcasts/status",
          {},
          { signal: controller.signal },
        )
        .then(
          (value) => {
            if (generation.current === current) setState(value);
          },
          () => {
            if (generation.current === current)
              setError(
                "Broadcast monitoring status is unavailable. Refresh to try again.",
              );
          },
        );
    return () => {
      generation.current = generation.current + 1;
      controller.abort();
    };
  }, [client, active, expanded, refresh, accountKey]);
  useEffect(() => setAutoDraft(null), [account?.accountId]);
  async function change(change: YoutubeBroadcastMonitoringChange) {
    if (!state?.accountId || busy) return;
    const current = generation.current;
    setBusy(true);
    setError("");
    try {
      const value = await client.request(
        "/api/accounts/youtube/broadcasts/change",
        {
          id: crypto.randomUUID(),
          issuedAt: Date.now(),
          accountId: state.accountId,
          change,
        },
      );
      if (generation.current === current) {
        setState(value);
        if (change.type === "auto") setAutoDraft(null);
      }
    } catch {
      if (generation.current === current)
        setError(
          "The monitoring change could not be confirmed. Refresh status to check the latest revision. Your setting remains in this form.",
        );
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }
  async function inventory() {
    if (!state?.accountId || busy) return;
    const current = generation.current;
    setBusy(true);
    setError("");
    try {
      const value = await client.request(
        "/api/accounts/youtube/broadcasts/refresh",
        { accountId: state.accountId },
      );
      if (generation.current === current) setState(value);
    } catch {
      if (generation.current === current)
        setError(
          "Inventory refresh failed. The last observation remains below; failure does not prove a broadcast was removed or ended.",
        );
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }
  const rows = state
    ? [
        ...state.inventory,
        ...state.monitored.filter(
          (row) => !state.inventory.some((item) => item.id === row.id),
        ),
      ]
    : [];
  return (
    <ContentSection>
      {error && (
        <Text as="p" role="alert" size="small" tone="danger">
          {error}
        </Text>
      )}
      {expanded && !state && !error && (
        <Text as="p" size="small" tone="muted">
          Loading broadcast monitoring…
        </Text>
      )}
      {state && (
        <>
          <Text
            as="p"
            size="small"
            tone={
              state.health === "degraded" || state.health === "unavailable"
                ? "warning"
                : "muted"
            }
          >
            Monitoring health: {state.health} ·{" "}
            {state.connected
              ? "Account connected"
              : "Monitoring access unavailable"}
            . Configured monitors: {state.monitored.length} /{" "}
            {youtubeBroadcastLimit}.
          </Text>
          {state.error && (
            <Text as="p" role="alert" size="small" tone="warning">
              {state.error}
            </Text>
          )}
          <Text as="p" size="small" tone="muted">
            The inventory contains up to {youtubeBroadcastLimit} recent
            broadcasts; the independent monitor set allows{" "}
            {youtubeBroadcastLimit}. Monitors outside the inventory stay listed.
            Completed broadcasts cannot start monitoring. Non-live monitoring
            expires after 10 minutes; you may explicitly monitor again.
          </Text>
          <CheckboxField
            label="Auto monitor live broadcasts"
            checked={autoDraft ?? state.autoMonitorLive}
            disabled={busy || !state.accountId}
            onCheckedChange={(value) => setAutoDraft(value)}
          />
          {autoDraft !== null && autoDraft !== state.autoMonitorLive && (
            <Button
              disabled={busy || !state.accountId}
              loading={busy}
              onClick={() =>
                void change({
                  revision: state.revision,
                  type: "auto",
                  enabled: autoDraft,
                })
              }
            >
              Save monitoring setting
            </Button>
          )}
          {!rows.length && (
            <Text as="p" size="small" tone="muted">
              No broadcasts in the current inventory or monitor set.
            </Text>
          )}
          <div {...stylex.props(styles.rows)}>
            {rows.map((row) => (
              <div key={row.id} {...stylex.props(styles.row)}>
                <div {...stylex.props(styles.details)}>
                  <div
                    title={row.title ?? row.id}
                    {...stylex.props(styles.title)}
                  >
                    {row.title ?? "Title unavailable"}
                  </div>
                  <Text
                    as="p"
                    size="small"
                    tone="muted"
                    xstyle={styles.identity}
                  >
                    {row.id}
                  </Text>
                  <Text as="p" size="small" tone="muted">
                    {row.status ?? "Lifecycle unavailable"}
                    {row.privacy ? ` · ${row.privacy}` : ""} ·{" "}
                    {row.monitoring ? "Monitoring configured" : "Not monitored"}
                    {!state.inventory.some((item) => item.id === row.id)
                      ? " · Outside recent inventory"
                      : ""}
                  </Text>
                  {row.nonLiveDeadline !== undefined && (
                    <Text as="p" size="small" tone="muted">
                      Non-live stop scheduled:{" "}
                      {new Date(row.nonLiveDeadline).toLocaleString()}
                    </Text>
                  )}
                </div>
                <Button
                  disabled={
                    busy ||
                    !state.accountId ||
                    (!row.monitoring &&
                      (row.status === "complete" ||
                        state.monitored.length >= youtubeBroadcastLimit))
                  }
                  title={
                    row.status === "complete" && !row.monitoring
                      ? "Completed broadcasts cannot start monitoring"
                      : undefined
                  }
                  onClick={() =>
                    void change({
                      revision: state.revision,
                      type: row.monitoring ? "unmonitor" : "monitor",
                      broadcastId: row.id,
                    })
                  }
                >
                  {row.monitoring ? "Unmonitor" : "Monitor"}
                </Button>
              </div>
            ))}
          </div>
          <Text as="p" size="small" tone="muted">
            Status observed:{" "}
            {state.updatedAt === null
              ? "Not yet"
              : new Date(state.updatedAt).toLocaleString()}
            . Inventory observed:{" "}
            {state.inventoryUpdatedAt === null
              ? "Not yet"
              : new Date(state.inventoryUpdatedAt).toLocaleString()}
            . Refresh to see subsequent background changes.
          </Text>
        </>
      )}
      <ActionGroup>
        <SectionActions>
          <Button
            variant="secondary"
            size="small"
            aria-label="Refresh monitoring status"
            title="Refresh monitoring status"
            disabled={busy}
            onClick={() => setRefresh((value) => value + 1)}
          >
            <SectionRefreshIcon size={13} aria-hidden="true" /> Refresh
          </Button>
        </SectionActions>
        <Button
          disabled={busy || !state?.accountId || !state.connected}
          loading={busy}
          onClick={() => void inventory()}
        >
          Refresh broadcast inventory
        </Button>
      </ActionGroup>
      <Inspector title="Broadcast monitoring details" label="Details">
        <Text as="p" size="small" tone="muted">
          Monitoring is a local stream3 choice. It does not edit YouTube
          broadcasts or select the broadcast used for chat and output.
        </Text>
      </Inspector>
    </ContentSection>
  );
}
const styles = stylex.create({
  rows: { display: "flex", flexDirection: "column", gap: space.sm },
  row: {
    display: "flex",
    alignItems: "center",
    gap: space.md,
    paddingBlock: space.md,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  details: { flex: 1, minWidth: 0 },
  title: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: type.body,
  },
  identity: { overflowWrap: "anywhere" },
});
