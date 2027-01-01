import { useLayoutEffect, useRef, useState } from "react";
import type {
  AccountConnection,
  ApiAction,
  ApiOutput,
} from "@stream3/contracts";
import { Select } from "../ui/Select";
import { Field } from "../ui/Field";
import { Button } from "../ui/Button";
import { Text } from "../ui/Text";
export function TwitchHypeTrainObservations({
  account,
  run,
  disabled,
}: {
  account: AccountConnection;
  run: ApiAction;
  disabled: boolean;
}) {
  const [status, setStatus] =
    useState<ApiOutput<"/api/accounts/twitch/hype-train-observations/status"> | null>(
      null,
    );
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [scope, setScope] = useState<"account" | "all">("account");
  const [error, setError] = useState("");
  const revision = useRef(0);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], account.accountId) ||
    !Object.is(previousInputs[1], account.connectedAt) ||
    !Object.is(previousInputs[2], account.status)
  ) {
    setPreviousInputs([account.accountId, account.connectedAt, account.status]);
    setStatus(null);
    setConfirm(false);
    setScope("account");
    setBusy(false);
    setError("");
  }
  useLayoutEffect(() => {
    revision.current = revision.current + 1;

    return () => {
      revision.current = revision.current + 1;
    };
  }, [account.accountId, account.connectedAt, account.status]);
  const load = async () => {
    const current = revision.current;
    setBusy(true);
    setError("");
    try {
      const result = await run(
        "Load Hype Train observations",
        "/api/accounts/twitch/hype-train-observations/status",
        {},
      );
      if (current !== revision.current) return;
      if (result?.accountId === account.accountId) setStatus(result);
      else setError("Could not load observations for this account. Try again.");
    } catch {
      if (current === revision.current)
        setError("Could not load observations. Try again.");
    } finally {
      if (current === revision.current) setBusy(false);
    }
  };
  const reset = async () => {
    if (!status) return;
    const current = revision.current;
    setBusy(true);
    setError("");
    try {
      const result = await run(
        "Reset Hype Train observations",
        "/api/accounts/twitch/hype-train-observations/reset",
        {
          id: crypto.randomUUID(),
          issuedAt: Date.now(),
          reset: {
            scope,
            expectedAccountId: status.accountId,
            expectedGeneration: status.generation,
            confirmed: true,
          },
        },
      );
      if (current !== revision.current) return;
      if (result) {
        setConfirm(false);
        setStatus(null);
        setBusy(false);
        await load();
      } else
        setError(
          "Reset was not confirmed. Reload observations before trying again.",
        );
    } catch {
      if (current === revision.current)
        setError("Reset failed. Reload observations before trying again.");
    } finally {
      if (current === revision.current) setBusy(false);
    }
  };
  return (
    <>
      <Text size="small" tone="muted">
        Hype Train observations are local history used to identify level
        increases.
      </Text>
      {status && (
        <Text size="small">
          {status.retainedCount} for this account; {status.installationCount} of{" "}
          {status.limit} observations retained on this installation.
        </Text>
      )}
      <Button
        size="small"
        disabled={disabled || busy || account.status !== "connected"}
        loading={busy}
        onClick={() => void load()}
      >
        {status ? "Reload observations" : "Load Hype Train observations"}
      </Button>
      {status && !confirm && (
        <Field label="Reset scope">
          <Select
            value={scope}
            options={[
              { value: "account", label: "This account" },
              { value: "all", label: "All accounts on this installation" },
            ]}
            onValueChange={(value) =>
              setScope(value === "all" ? "all" : "account")
            }
            disabled={busy || disabled}
          />
        </Field>
      )}
      {status && !confirm && (
        <Button
          size="small"
          disabled={disabled || busy}
          onClick={() => setConfirm(true)}
        >
          Reset Hype Train observations
        </Button>
      )}
      {confirm && (
        <>
          <Text size="small" tone="warning">
            {scope === "all"
              ? "Reset observation baselines for all accounts on this installation?"
              : "Reset this account’s retained observations?"}{" "}
            Receipts, runs and activities remain. Twitch settings are unchanged.
            The next unseen event establishes a baseline; it cannot recover
            missed level increases.
          </Text>
          <Button
            size="small"
            disabled={disabled || busy}
            onClick={() => void reset()}
          >
            Confirm observation reset
          </Button>
          <Button
            size="small"
            disabled={busy}
            onClick={() => setConfirm(false)}
          >
            Cancel
          </Button>
        </>
      )}
      {error && (
        <Text size="small" tone="warning">
          {error}
        </Text>
      )}
    </>
  );
}
