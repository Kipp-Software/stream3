import { SectionActions } from "../ui/SectionActions";
import { RefreshCw as SectionRefreshIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import type {
  AccountConnection,
  YoutubeSubscriberObserverStatus,
} from "@stream3/contracts";
import { Inspector } from "../ui/Inspector";
import { ContentSection } from "../ui/ContentSection";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";

const labels: Record<YoutubeSubscriberObserverStatus["state"], string> = {
  inactive: "Inactive",
  listening: "Listening",
  paused: "Paused",
  "auth-required": "Read access required",
};
const time = (value: number | null) =>
  value === null ? "Unknown" : new Date(value).toLocaleString();
const count = (value: number | null) =>
  value === null ? "Unknown" : value.toLocaleString("en-US");

export function YoutubeSubscriberObserver({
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
  const expanded = active,
    [state, setState] = useState<YoutubeSubscriberObserverStatus | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [refresh, setRefresh] = useState(0);
  const generation = useRef(0);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], expanded) ||
    !Object.is(previousInputs[3], refresh) ||
    !Object.is(previousInputs[4], accountKey)
  ) {
    setPreviousInputs([client, active, expanded, refresh, accountKey]);
    setState(null);
    setError("");
    setLoading(active && expanded);
  }
  useEffect(() => {
    const current = ++generation.current,
      controller = new AbortController();

    if (active && expanded) {
      void client
        .request(
          "/api/accounts/youtube/subscribers/status",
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
                "Subscriber observer status is unavailable. Refresh to try again.",
              );
          },
        )
        .finally(() => {
          if (generation.current === current) setLoading(false);
        });
    }
    return () => {
      generation.current = generation.current + 1;
      controller.abort();
    };
  }, [client, active, expanded, refresh, accountKey]);
  return (
    <ContentSection>
      <Text as="p" size="small" tone="muted">
        Native storage supports 32 tracked channels and 100,000 creation proofs
        retained for 30 days. Only expired proofs are pruned. At proof capacity,
        wait for expiry or disable observation; the channel bound requires a
        previously tracked channel.
      </Text>
      {error && (
        <Text as="p" role="alert" size="small" tone="danger">
          {error}
        </Text>
      )}
      {loading && !state && (
        <Text as="p" size="small" tone="muted">
          Loading subscriber observer status…
        </Text>
      )}
      {state && (
        <>
          <Text
            as="p"
            size="small"
            tone={
              state.state === "paused" || state.state === "auth-required"
                ? "warning"
                : "muted"
            }
          >
            Subscriber observer: {labels[state.state]} · Limited feed coverage.
          </Text>
          <Text as="p" size="small" tone="muted" xstyle={styles.identity}>
            Channel: {state.accountId ?? "Unavailable"}
          </Text>
          {state.activationCutoff !== null && state.lastAcceptedAt === null && (
            <Text as="p" size="small" tone="muted">
              Activation is recorded; an accepted scan is not yet reported.
            </Text>
          )}
          {state.pending && (
            <Text as="output" paragraph size="small" tone="warning">
              An observation is in progress or waiting to be saved. Completed
              results are kept for retry; this does not prove delivery.
            </Text>
          )}
          {state.error && (
            <Text as="p" role="alert" size="small" tone="warning">
              {state.error}
            </Text>
          )}
          <Text as="p" size="small" tone="muted">
            Activation cutoff: {time(state.activationCutoff)}. Last accepted
            scan: {time(state.lastAcceptedAt)}. Next eligible read:{" "}
            {time(state.nextDueAt)}.
          </Text>
          <Text as="p" size="small" tone="muted">
            Last accepted scan: {count(state.lastScanCount)} rows ·{" "}
            {count(state.lastNewCount)} new creations ·{" "}
            {count(state.lastAmbiguousCount)} ambiguous. Unknown counts are not
            zero.
          </Text>
        </>
      )}
      <Text as="p" size="small" tone="muted">
        Refresh reads local status only. It does not fetch subscribers or spend
        provider quota; refresh to see later background changes. Connection and
        read permissions are managed in the YouTube account above.
      </Text>
      <SectionActions>
        <Button
          variant="secondary"
          size="small"
          aria-label="Refresh subscriber status"
          title="Refresh subscriber status"
          disabled={loading}
          onClick={() => setRefresh((value) => value + 1)}
        >
          <SectionRefreshIcon size={13} aria-hidden="true" /> Refresh
        </Button>
      </SectionActions>
      <Inspector title="Subscriber observation details" label="Details">
        <Text as="p" size="small" tone="muted">
          Watches ordinary public channel subscriptions while a New Subscriber
          consumer is enabled. Paid memberships are separate; no selected video
          or chat is needed. Private subscriptions and accounts without a
          created YouTube channel cannot be observed.
        </Text>
        <Text as="p" size="small" tone="muted">
          Coverage is always limited. Native activation records a cutoff: older
          rows stay quiet; proven creations at or after it may notify on the
          first scan. The baseline survives gaps and restarts. For an identified
          channel, explicitly disabling then re-enabling starts a fresh cutoff
          without catch-up. For an account-specific rule enabled before
          connecting that account, connect it and toggle the trigger to start
          fresh. Older newly visible subscriptions remain ambiguous, and a gap
          can miss subscriptions. This is not a complete subscriber list or
          history.
        </Text>
        <Text as="p" size="small" tone="muted">
          A 10-second one-page loop uses 8,640 quota units per day against the
          default 10,000-unit budget. Extra pages and other YouTube calls share
          it. Read bounds, quota, rate limits and storage failures can pause
          observation. Disable New Subscriber consumers to stop these reads.
        </Text>
      </Inspector>
    </ContentSection>
  );
}
const styles = stylex.create({ identity: { overflowWrap: "anywhere" } });
