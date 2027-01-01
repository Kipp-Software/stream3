import { SectionActions } from "../ui/SectionActions";
import { RefreshCw as SectionRefreshIcon } from "lucide-react";
import * as stylex from "@stylexjs/stylex";
import { useEffect, useRef, useState } from "react";
import { observedHistoryUserLimit } from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
import type {
  FirstWordsIdentity,
  FirstWordsForget,
  FirstWordsStatus,
  FirstWordsRule,
} from "@stream3/contracts";
import { Text } from "../ui/Text";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import { Select } from "../ui/Select";
import { NumberField } from "../ui/NumberField";
import { Inspector } from "../ui/Inspector";
import { ContentSection } from "../ui/ContentSection";

export function FirstWordsHistory({
  client,
  active,
}: {
  client: Stream3Client;
  active: boolean;
}) {
  const revision = useRef(0);
  const [state, setState] = useState<FirstWordsStatus | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [rule, setRule] = useState<FirstWordsRule | null>(null);
  const [confirmRule, setConfirmRule] = useState(false);
  const [hours, setHours] = useState(12);
  const [forget, setForget] = useState<FirstWordsForget | null>(null);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active)
  ) {
    setPreviousInputs([client, active]);
    setBusy(false);
    setState(null);
    setNotice("");
    setForget(null);
    setRule(null);
    setConfirmRule(false);
    setError("");
  }
  useEffect(() => {
    const requestRevision = ++revision.current;

    if (!active) return;
    const controller = new AbortController();
    void client
      .request(
        "/api/automations/first-words/history",
        {},
        { signal: controller.signal },
      )
      .then(
        (value) => {
          if (requestRevision === revision.current) setState(value);
        },
        () => {
          if (requestRevision === revision.current)
            setError(
              "First Words history is unavailable. Refresh to try again.",
            );
        },
      );
    return () => {
      revision.current = revision.current + 1;
      controller.abort();
    };
  }, [client, active]);
  async function refresh() {
    const requestRevision = ++revision.current;
    setBusy(true);
    try {
      const value = await client.request(
        "/api/automations/first-words/history",
        {},
      );
      if (requestRevision !== revision.current) return;
      setState(value);
      setError("");
      setForget(null);
      setRule(null);
      setConfirmRule(false);
    } catch {
      if (requestRevision === revision.current)
        setError(
          "Could not refresh First Words history. No history was changed.",
        );
    } finally {
      if (requestRevision === revision.current) setBusy(false);
    }
  }
  async function mutate(
    request:
      | { kind: "reset"; identity: FirstWordsIdentity }
      | { kind: "forget"; identity: FirstWordsForget },
  ) {
    const { kind, identity } = request;
    const requestRevision = ++revision.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (kind === "reset")
        await client.request("/api/automations/first-words/reset", identity);
      else
        await client.request("/api/automations/first-words/forget", identity);
      if (requestRevision !== revision.current) return;
      setNotice(
        kind === "reset"
          ? "First Words history reset for the selected account."
          : "Disconnected account history forgotten. Reconnecting starts new observed history.",
      );
      setForget(null);
      try {
        const value = await client.request(
          "/api/automations/first-words/history",
          {},
        );
        if (requestRevision === revision.current) setState(value);
      } catch {
        if (requestRevision === revision.current) {
          setError(
            "History changed successfully, but refreshed counts are unavailable. Refresh before another change.",
          );
          setState(null);
        }
      }
    } catch {
      if (requestRevision === revision.current)
        setError(
          "The history change could not be confirmed. Refresh before retrying; a changed account or history is never reset automatically.",
        );
    } finally {
      if (requestRevision === revision.current) setBusy(false);
    }
  }
  async function saveRule() {
    if (!rule) return;
    const requestRevision = ++revision.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await client.request("/api/automations/first-words/rule", rule);
      if (requestRevision !== revision.current) return;
      setNotice("Downtime rule saved. Existing history was preserved.");
      setRule(null);
      setConfirmRule(false);
      try {
        const value = await client.request(
          "/api/automations/first-words/history",
          {},
        );
        if (requestRevision === revision.current) setState(value);
      } catch {
        if (requestRevision === revision.current) {
          setState(null);
          setError(
            "Rule saved, but refreshed history is unavailable. Refresh before another change.",
          );
        }
      }
    } catch {
      if (requestRevision === revision.current)
        setError(
          "The rule change could not be confirmed. Refresh before retrying; the account or rule may have changed.",
        );
    } finally {
      if (requestRevision === revision.current) setBusy(false);
    }
  }
  return (
    <ContentSection>
      {state && (
        <Text as="p" size="small">
          {state.accountCount} / {state.accountLimit} accounts ·{" "}
          {state.viewerCount} / {state.viewerLimit} viewers
        </Text>
      )}
      {(error || state?.error) && (
        <Text as="p" size="small" tone="danger" role="alert">
          {error || state?.error}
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
          aria-label="Refresh history"
          title="Refresh history"
          size="small"
          disabled={busy}
          onClick={() => void refresh()}
        >
          <SectionRefreshIcon size={13} aria-hidden="true" /> Refresh
        </Button>
      </SectionActions>
      {state?.startup && (
        <Text as="p" size="small" tone="muted">
          Last startup:{" "}
          {state.startup.reason === "clean-stop"
            ? `clean Live-intake stop; ${state.startup.resetCount} account histories reset`
            : `automatic reset skipped (${state.startup.reason.replaceAll("-", " ")})`}{" "}
          · {new Date(state.startup.at).toLocaleString()}
        </Text>
      )}
      {state?.connectedAccounts.map((account) => {
        const retained = state.accounts.find(
          (row) =>
            row.provider === account.provider &&
            row.accountId === account.accountId,
        );
        return (
          <Button
            key={`rule:${account.provider}:${account.accountId}`}
            size="small"
            disabled={busy}
            onClick={() => {
              setHours(retained?.resetAfterHours ?? 12);
              setConfirmRule(false);
              setRule({
                ...account,
                expectedRuleRevision: retained?.ruleRevision ?? null,
                resetAfterHours: retained?.resetAfterHours ?? null,
                confirmed: true,
              });
            }}
          >
            Downtime rule · {account.provider} · {account.accountId}
          </Button>
        );
      })}
      {rule && (
        <div {...stylex.props(styles.account)}>
          <Text as="p" size="small">
            Downtime rule · {rule.provider} · {rule.accountId}
          </Text>
          <Select
            aria-label="First Words downtime rule"
            disabled={busy}
            value={rule.resetAfterHours === null ? "off" : "on"}
            options={[
              { value: "off", label: "Off" },
              { value: "on", label: "Reset after downtime" },
            ]}
            onValueChange={(value) => {
              setConfirmRule(false);
              setRule({
                ...rule,
                resetAfterHours: value === "off" ? null : hours,
              });
            }}
          />
          {rule.resetAfterHours !== null && (
            <NumberField
              label="Downtime"
              name="First Words downtime hours"
              unit="hours"
              value={hours}
              min={1}
              max={720}
              step={1}
              disabled={busy}
              change={(value) => {
                setHours(value);
                setConfirmRule(false);
                setRule({ ...rule, resetAfterHours: value });
              }}
            />
          )}
          <Text as="p" size="small" tone="muted">
            Shared by all Until reset triggers for this account. Uses the system
            clock after a clean Live-intake stop. Crashes, restores and unknown
            continuity skip automatic reset. Editing preserves history.
          </Text>
          {confirmRule && (
            <Text as="p" size="small">
              Enable automatic reset after {rule.resetAfterHours} hours for ALL
              Until reset triggers on {rule.provider} account {rule.accountId}?
            </Text>
          )}
          <ActionGroup>
            <Button
              size="small"
              disabled={
                busy ||
                (rule.resetAfterHours !== null &&
                  !Number.isInteger(rule.resetAfterHours))
              }
              onClick={() => {
                if (rule.resetAfterHours !== null && !confirmRule)
                  setConfirmRule(true);
                else void saveRule();
              }}
            >
              {confirmRule ? "Confirm account-wide rule" : "Save downtime rule"}
            </Button>
            <Button
              size="small"
              disabled={busy}
              onClick={() => {
                setRule(null);
                setConfirmRule(false);
              }}
            >
              Cancel rule edit
            </Button>
          </ActionGroup>
        </div>
      )}
      {state?.accounts.length === 0 && (
        <Text as="p" size="small" tone="muted">
          No retained Until reset history.
        </Text>
      )}
      {state?.accounts.map((account) => {
        const identity = {
          provider: account.provider,
          accountId: account.accountId,
          expectedEpoch: account.epoch,
        };
        const confirming =
          forget?.provider === account.provider &&
          forget.accountId === account.accountId &&
          forget.expectedEpoch === account.epoch &&
          forget.expectedRuleRevision === account.ruleRevision;
        return (
          <div
            key={`${account.provider}:${account.accountId}`}
            {...stylex.props(styles.account)}
          >
            <Text as="p" size="small">
              {account.provider} · {account.accountId} ·{" "}
              {account.connected ? "Connected" : "Disconnected"}
            </Text>
            <Text as="p" size="small" tone="muted">
              {account.viewerCount}{" "}
              {account.viewerCount === 1 ? "viewer" : "viewers"} · Started{" "}
              {new Date(account.startedAt).toLocaleString()}
            </Text>
            <Text as="p" size="small" tone="muted">
              Downtime rule:{" "}
              {account.resetAfterHours === null
                ? "Off"
                : `${account.resetAfterHours} hours · all Until reset triggers`}
            </Text>
            {account.connected ? (
              <Button
                size="small"
                disabled={busy}
                onClick={() => void mutate({ kind: "reset", identity })}
              >
                Reset history
              </Button>
            ) : (
              <Button
                size="small"
                disabled={busy}
                onClick={() =>
                  setForget({
                    ...identity,
                    expectedRuleRevision: account.ruleRevision,
                  })
                }
              >
                Forget disconnected history
              </Button>
            )}
            {confirming && (
              <>
                <Text as="p" size="small">
                  Forget this account’s observed history? Reconnecting starts
                  new history and viewers can trigger First Words again. This
                  also removes its downtime rule. This does not delete chat or
                  provider data.
                </Text>
                <ActionGroup>
                  <Button
                    size="small"
                    disabled={busy}
                    onClick={() =>
                      void mutate({
                        kind: "forget",
                        identity: {
                          ...identity,
                          expectedRuleRevision: account.ruleRevision,
                        },
                      })
                    }
                  >
                    Confirm forget history
                  </Button>
                  <Button
                    size="small"
                    disabled={busy}
                    onClick={() => setForget(null)}
                  >
                    Cancel
                  </Button>
                </ActionGroup>
              </>
            )}
          </div>
        );
      })}
      <Inspector title="First Words history details" label="Details">
        <Text as="p" size="small" tone="muted">
          Until reset history survives restart. Current broadcast session
          history is separate. Manual reset preserves the account’s downtime
          rule. At 32 retained accounts or{" "}
          {(state?.viewerLimit ?? observedHistoryUserLimit).toLocaleString()}{" "}
          viewers total, reliable chat intake may pause until you reset or
          forget history. Nothing is evicted automatically.
        </Text>
      </Inspector>
    </ContentSection>
  );
}

const styles = stylex.create({
  account: { overflowWrap: "anywhere" },
});
