import { SectionActions } from "../ui/SectionActions";
import { RefreshCw as SectionRefreshIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import * as Schema from "effect/Schema";
import { ApiError, type Stream3Client } from "@stream3/client";
import {
  TwitchSubCounterConfigureSchema,
  twitchSubCounterAccountLimit,
  resolveTwitchSubCounterCount,
  type AccountConnection,
  type TwitchSubCounterStatus,
} from "@stream3/contracts";
import { Inspector } from "../ui/Inspector";
import { ContentSection } from "../ui/ContentSection";
import { Field, Input } from "../ui/Field";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
import { space } from "../ui/tokens.stylex";

type Draft = {
  accountId: string;
  expectedSettingsRevision: number | null;
  rollover: string;
};
export function TwitchSubCounter({
  client,
  active,
  accounts,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
}) {
  const account = accounts.find((row) => row.provider === "twitch");
  const identity = JSON.stringify([
    account?.accountId,
    account?.status,
    account?.connectedAt,
  ]);
  const expanded = active;
  const [status, setStatus] = useState<TwitchSubCounterStatus | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], expanded) ||
    !Object.is(previousInputs[3], refresh) ||
    !Object.is(previousInputs[4], identity)
  ) {
    setPreviousInputs([client, active, expanded, refresh, identity]);
    setStatus(null);
    setError("");
    setNotice("");
    setBusy(active && expanded);
  }
  useEffect(() => {
    const current = ++generation.current;
    const scope = new AbortController();
    controller.current = scope;
    pending.current = false;

    if (active && expanded)
      void client
        .request(
          "/api/accounts/twitch/sub-counter/status",
          {},
          { signal: scope.signal },
        )
        .then(
          (value) => {
            if (generation.current === current) setStatus(value);
          },
          () => {
            if (generation.current === current)
              setError(
                "Sub Counter status is unavailable. Refresh to try again; your edits are retained.",
              );
          },
        )
        .finally(() => {
          if (generation.current === current) setBusy(false);
        });
    return () => {
      generation.current = generation.current + 1;
      scope.abort();
    };
  }, [client, active, expanded, refresh, identity]);
  let rollover: number | undefined;
  try {
    if (draft) rollover = resolveTwitchSubCounterCount(draft.rollover);
  } catch {}
  const valid = rollover !== undefined && rollover > 0;
  const same =
    !!draft &&
    !!status &&
    status.status !== "disconnected" &&
    draft.accountId === status.accountId;
  const revision =
    status?.status === "configured" ? status.settingsRevision : null;
  const stale = same && draft.expectedSettingsRevision !== revision;
  async function save() {
    if (
      !draft ||
      !valid ||
      !same ||
      stale ||
      busy ||
      pending.current ||
      !controller.current
    )
      return;
    const current = generation.current;
    pending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const configure = Schema.decodeUnknownSync(
        TwitchSubCounterConfigureSchema,
      )({ ...draft, rollover });
      const value = await client.request(
        "/api/accounts/twitch/sub-counter/configure",
        { id: crypto.randomUUID(), issuedAt: Date.now(), configure },
        { signal: controller.current.signal },
      );
      if (generation.current === current) {
        setStatus({
          status: "configured",
          limit: twitchSubCounterAccountLimit,
          ...value,
        });
        setDraft(null);
        setNotice(
          "Sub Counter settings saved. Counts are preserved; settings changes do not fire rollover events.",
        );
      }
    } catch (reason) {
      if (generation.current === current)
        setError(
          reason instanceof ApiError &&
            reason.status >= 400 &&
            reason.status < 500
            ? `${reason.message.slice(0, 1000)} Your edits are retained. Refresh status before trying again.`
            : "The settings change could not be confirmed. Refresh status and review current settings before trying again. Your edits are retained.",
        );
    } finally {
      if (generation.current === current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <ContentSection>
      {expanded && (
        <>
          {busy && !status && (
            <Text size="small" tone="muted">
              Loading Sub Counter…
            </Text>
          )}
          {status?.status === "disconnected" && (
            <Text size="small" tone="muted">
              Connect Twitch to read or configure its Sub Counter.
            </Text>
          )}
          {status?.status === "unconfigured" && (
            <Text size="small" tone="muted">
              No Sub Counter configured for account {status.accountId}. Choose a
              positive rollover threshold to start; no threshold is assumed.
            </Text>
          )}
          {status?.status === "configured" && (
            <>
              <Text size="small">
                Count {status.count} · Rollover threshold {status.rollover} ·
                Times reached {status.rolloverCount}
              </Text>
              <Text size="small" tone="muted">
                Account {status.accountId}
              </Text>
            </>
          )}
          <div {...stylex.props(styles.actions)}>
            <SectionActions>
              <Button
                aria-label="Refresh Sub Counter"
                title="Refresh Sub Counter"
                size="small"
                variant="secondary"
                disabled={busy}
                onClick={() => setRefresh((value) => value + 1)}
              >
                <SectionRefreshIcon size={13} aria-hidden="true" /> Refresh
              </Button>
            </SectionActions>
            {status && status.status !== "disconnected" && !draft && (
              <Button
                size="small"
                disabled={busy}
                onClick={() => {
                  setDraft({
                    accountId: status.accountId,
                    expectedSettingsRevision: revision,
                    rollover:
                      status.status === "configured"
                        ? String(status.rollover)
                        : "",
                  });
                  setError("");
                  setNotice("");
                }}
              >
                {status.status === "configured"
                  ? "Edit rollover threshold"
                  : "Configure Sub Counter"}
              </Button>
            )}
          </div>
          {draft && (
            <>
              <Text size="small" tone="muted">
                Editing account {draft.accountId}. Saving settings preserves its
                current count and times reached.
              </Text>
              <Field size="reading" label="Rollover threshold">
                <Input
                  aria-label="Sub Counter rollover threshold"
                  inputMode="numeric"
                  maxLength={30}
                  value={draft.rollover}
                  disabled={busy}
                  onChange={(event) =>
                    setDraft({ ...draft, rollover: event.target.value })
                  }
                />
              </Field>
              {!valid && (
                <Text size="small" tone="warning">
                  Enter a positive whole number up to {Number.MAX_SAFE_INTEGER}.
                  Unfinished edits are retained.
                </Text>
              )}
              {!same && (
                <Text size="small" tone="warning">
                  Reconnect the original account before saving these retained
                  edits.
                </Text>
              )}
              {stale && (
                <>
                  <Text size="small" tone="warning">
                    The counter settings changed. Your threshold remains in this
                    form. Review the current settings before applying it.
                  </Text>
                  <Button
                    size="small"
                    variant="secondary"
                    onClick={() =>
                      setDraft({ ...draft, expectedSettingsRevision: revision })
                    }
                  >
                    Apply edit to current settings
                  </Button>
                </>
              )}
              <div {...stylex.props(styles.actions)}>
                <Button
                  size="small"
                  disabled={busy || !valid || !same || stale}
                  onClick={() => void save()}
                >
                  Save Sub Counter settings
                </Button>
                <Button
                  size="small"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setDraft(null)}
                >
                  Cancel Sub Counter edit
                </Button>
              </div>
            </>
          )}
          {error && (
            <Text size="small" tone="warning">
              {error}
            </Text>
          )}
          {notice && (
            <Text size="small" tone="muted">
              {notice}
            </Text>
          )}
        </>
      )}
      <Inspector title="Subscription counter details" label="Details">
        <Text size="small" tone="muted">
          A local counter for observed new subscriptions, including gifted
          recipients. It is separate from Twitch’s active subscriber total.
        </Text>
        <Text size="small" tone="muted">
          Each accepted new subscription adds one. Gift batches, resubscription
          chat messages and chat notifications do not add another count.
          Reaching the configured threshold keeps the remainder and adds all
          crossings to the rollover total in one event.
        </Text>
        <Text size="small" tone="muted">
          Set Count stores the exact value quietly. Changing the threshold is
          also quiet; the next new subscription processes any pending carry.
          Counters persist across restarts, with up to 32 accounts and no
          automatic eviction. Clearing user history does not clear this counter.
        </Text>
      </Inspector>
    </ContentSection>
  );
}
const styles = stylex.create({
  actions: {
    display: "flex",
    flexWrap: "wrap",
    gap: space.xs,
    alignItems: "center",
  },
});
