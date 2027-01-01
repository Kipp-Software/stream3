import { SectionActions } from "../ui/SectionActions";
import { RefreshCw as SectionRefreshIcon } from "lucide-react";
import * as stylex from "@stylexjs/stylex";
import { useEffect, useRef, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import {
  twitchModeratorRestorationTerminalPhases,
  type TwitchModeratorRestorationHistory,
  type TwitchModeratorRestorationRecovery,
} from "@stream3/contracts";
import { Inspector } from "../ui/Inspector";
import { ContentSection } from "../ui/ContentSection";
import { Text } from "../ui/Text";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";

export function TwitchModeratorRestorations({
  client,
  active,
}: {
  client: Stream3Client;
  active: boolean;
}) {
  const revision = useRef(0);
  const [history, setHistory] =
    useState<TwitchModeratorRestorationHistory | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState<Extract<
    TwitchModeratorRestorationRecovery,
    { confirmed: true }
  > | null>(null);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active)
  ) {
    setPreviousInputs([client, active]);
    setHistory(null);
    setError("");
    setNotice("");
    setBusy(false);
    setConfirmation(null);
  }
  useEffect(() => {
    const current = ++revision.current;
    const controller = new AbortController();

    if (active)
      void client
        .request(
          "/api/accounts/twitch/moderator-restorations",
          {},
          { signal: controller.signal },
        )
        .then(
          (value) => {
            if (revision.current === current) setHistory(value);
          },
          () => {
            if (revision.current === current)
              setError(
                "Restoration history is unavailable. Refresh to try again.",
              );
          },
        );
    return () => {
      revision.current = revision.current + 1;
      controller.abort();
    };
  }, [client, active]);
  async function refresh() {
    const current = ++revision.current;
    setBusy(true);
    try {
      const value = await client.request(
        "/api/accounts/twitch/moderator-restorations",
        {},
      );
      if (current !== revision.current) return;
      setHistory(value);
      setError("");
      setConfirmation(null);
    } catch {
      if (current === revision.current) {
        setHistory(null);
        setError("Could not refresh history. Refresh before another action.");
      }
    } finally {
      if (current === revision.current) setBusy(false);
    }
  }
  async function recover(recovery: TwitchModeratorRestorationRecovery) {
    const current = ++revision.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await client.request(
        "/api/accounts/twitch/moderator-restorations/recover",
        { id: crypto.randomUUID(), issuedAt: Date.now(), recovery },
      );
      if (current !== revision.current) return;
      setConfirmation(null);
      setNotice("Recovery action completed.");
      try {
        const value = await client.request(
          "/api/accounts/twitch/moderator-restorations",
          {},
        );
        if (current === revision.current) setHistory(value);
      } catch {
        if (current === revision.current) {
          setHistory(null);
          setError("Action completed, but history could not be refreshed.");
        }
      }
    } catch {
      if (current === revision.current) {
        setHistory(null);
        setError(
          "The action could not be confirmed. Refresh to inspect its outcome before trying again.",
        );
      }
    } finally {
      if (current === revision.current) setBusy(false);
    }
  }
  const isTerminal = (phase: string) =>
    twitchModeratorRestorationTerminalPhases.some((value) => value === phase);
  const activeCount =
    history?.jobs.filter((job) => !isTerminal(job.phase)).length ?? 0;
  return (
    <ContentSection>
      {history && (
        <Text as="p" size="small">
          {activeCount} active jobs
        </Text>
      )}
      {history && !history.authorized && (
        <Text as="p" size="small" tone="muted">
          Connect the original Twitch account with moderation permissions to
          restore jobs.
        </Text>
      )}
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
      <SectionActions>
        <Button
          variant="secondary"
          aria-label="Refresh restoration history"
          title="Refresh restoration history"
          size="small"
          xstyle={styles.button}
          disabled={busy || !active}
          onClick={() => void refresh()}
        >
          <SectionRefreshIcon size={13} aria-hidden="true" /> Refresh
        </Button>
      </SectionActions>
      {history?.jobs.length === 0 && (
        <Text as="p" size="small" tone="muted">
          No moderator restoration history.
        </Text>
      )}
      {history?.jobs.map((job) => {
        const canAbandon =
          !busy &&
          active &&
          (job.phase === "prepared" ||
            job.phase === "demoted" ||
            job.phase === "waiting" ||
            job.phase === "needs-attention");
        const allowed =
          !busy &&
          active &&
          history.authorized &&
          history.accountId === job.accountId &&
          !isTerminal(job.phase);
        const restorable =
          job.phase === "waiting" || job.phase === "needs-attention";
        const canRestore = allowed && restorable;
        const selected =
          confirmation?.jobId === job.id &&
          confirmation.expectedRevision === job.revision;
        return (
          <ContentSection
            key={job.id}
            title={`${job.targetLogin ?? job.targetId} · ${job.phase.replaceAll("-", " ")}`}
          >
            <Text as="p" size="small">
              Account {job.accountId} · Viewer {job.targetId}
            </Text>
            {job.endsAt !== null && (
              <Text as="p" size="small">
                Timeout ends {new Date(job.endsAt).toLocaleString()}
              </Text>
            )}
            {job.reasonCode && (
              <Text as="p" size="small" tone="muted">
                {job.reasonCode.replaceAll("-", " ")}
                {job.uncertainStage ? ` (${job.uncertainStage})` : ""}
              </Text>
            )}
            {!isTerminal(job.phase) && (
              <>
                {!restorable && (
                  <Text as="p" size="small" tone="muted">
                    Reconcile after the pending operation finishes.
                    Reconciliation checks current roles and bans without
                    promoting anyone.
                  </Text>
                )}
                <ActionGroup compact>
                  <Button
                    size="small"
                    xstyle={styles.button}
                    disabled={!allowed}
                    onClick={() =>
                      void recover({
                        jobId: job.id,
                        expectedRevision: job.revision,
                        action: "reconcile",
                      })
                    }
                  >
                    Reconcile
                  </Button>{" "}
                  <Button
                    size="small"
                    xstyle={styles.button}
                    disabled={!canRestore}
                    onClick={() =>
                      setConfirmation({
                        jobId: job.id,
                        expectedRevision: job.revision,
                        action: "restore",
                        confirmed: true,
                      })
                    }
                  >
                    Restore
                  </Button>{" "}
                  <Button
                    size="small"
                    xstyle={styles.button}
                    disabled={!canAbandon}
                    onClick={() =>
                      setConfirmation({
                        jobId: job.id,
                        expectedRevision: job.revision,
                        action: "abandon",
                        confirmed: true,
                      })
                    }
                  >
                    Abandon
                  </Button>
                </ActionGroup>
                {selected && (
                  <>
                    <Text as="p" size="small">
                      {confirmation.action === "restore"
                        ? "Authorize a new moderator promotion attempt after fresh role and ban checks?"
                        : "Stop automatic restoration for this job? The current Twitch role will not change."}
                    </Text>
                    <Button
                      size="small"
                      xstyle={styles.button}
                      disabled={
                        confirmation.action === "abandon"
                          ? !canAbandon
                          : !canRestore
                      }
                      onClick={() => void recover(confirmation)}
                    >
                      Confirm {confirmation.action}
                    </Button>{" "}
                    <Button
                      size="small"
                      xstyle={styles.button}
                      disabled={busy}
                      onClick={() => setConfirmation(null)}
                    >
                      Cancel
                    </Button>
                  </>
                )}
              </>
            )}
          </ContentSection>
        );
      })}
      <Inspector title="Moderator restoration details" label="Details">
        <Text size="small">
          Retained jobs can be abandoned while disconnected.
        </Text>
        {history && (
          <Text size="small">
            {history.activeLimit} active jobs and {history.terminalLimit}{" "}
            completed records can be retained. Active jobs are never evicted.
          </Text>
        )}
        <Text as="p" size="small" tone="muted">
          Opt-in timeouts can temporarily remove a moderator role and restore it
          later. Other moderators’ changes may require review. Abandoning a job
          never changes a Twitch role.
        </Text>
      </Inspector>
    </ContentSection>
  );
}

const styles = stylex.create({
  button: { alignSelf: "flex-start" },
});
