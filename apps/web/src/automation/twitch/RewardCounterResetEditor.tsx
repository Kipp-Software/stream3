import { useEffect, useState } from "react";
import { rewardResource } from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
import type {
  AccountConnection,
  RewardCounterList,
  RewardCounterResetOperation,
  AutomationPlatformOperation,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Text } from "../../ui/Text";
import { Button } from "../../ui/Button";
import { SearchPicker } from "../../ui/SearchPicker";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
type LocalCounter =
  | RewardCounterResetOperation
  | Extract<
      AutomationPlatformOperation,
      { type: "reward-counter-get" | "reward-viewers-list" }
    >
  | Extract<
      AutomationPlatformOperation,
      { type: "reward-viewer-reset"; scope: "reward" }
    >;
export function RewardCounterResetEditor({
  client,
  active,
  accounts,
  operation: op,
  change: choose,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
  operation: LocalCounter;
  change: (id: string) => void;
}) {
  const provider = rewardResource(op);
  const target = "powerUpId" in op ? op.powerUpId : op.rewardId;
  const powerUp = provider === "twitch-power-up";
  const account = accounts.find((row) => row.provider === op.provider);
  const identity = JSON.stringify([
    provider,
    account?.status,
    account?.accountId,
    account?.connectedAt,
  ]);
  const [revision, setRevision] = useState(0),
    [loaded, setLoaded] = useState<{
      client: Stream3Client;
      identity: string;
      revision: number;
      list: RewardCounterList;
    } | null>(null),
    [error, setError] = useState("");
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], identity) ||
    !Object.is(previousInputs[3], revision) ||
    !Object.is(previousInputs[4], provider)
  ) {
    setPreviousInputs([client, active, identity, revision, provider]);
    setError("");
  }
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void client
      .request(
        "/api/accounts/reward-counters/list",
        { provider },
        { signal: controller.signal },
      )
      .then(
        (list) => {
          if (!controller.signal.aborted)
            setLoaded({ client, identity, revision, list });
        },
        () => {
          if (!controller.signal.aborted)
            setError(
              "Counter discovery is unavailable. The entered ID is retained.",
            );
        },
      );
    return () => controller.abort();
  }, [client, active, identity, revision, provider]);
  const list =
    loaded?.client === client &&
    loaded.identity === identity &&
    loaded.revision === revision
      ? loaded.list
      : null;
  const counters =
    "accountId" in op && op.accountId !== account?.accountId
      ? []
      : (list?.records.filter((row) => row.accountId === account?.accountId) ??
        []);
  return (
    <>
      {counters.length > 0 && (
        <Field
          label="Existing counter"
          layout="row"
          xstyle={automationForm.field}
        >
          <SearchPicker
            label={powerUp ? "Local power-up counter" : "Local reward counter"}
            searchLabel="Find counter"
            options={counters.map((row) => ({
              key: row.rewardId,
              label: row.rewardId,
              detail: `${row.total} total / ${row.userCount} viewer records`,
            }))}
            value={undefined}
            fallback="Choose a local counter"
            onSelect={(item) => choose(item.key)}
          />
        </Field>
      )}
      <Field
        label={powerUp ? "Power-up ID" : "Reward ID"}
        layout="row"
        xstyle={automationForm.field}
      >
        <TemplateInput
          label={
            powerUp
              ? "Counter reset power-up ID"
              : "accountId" in op
                ? "Reward ID"
                : "Counter reset reward ID"
          }
          maxLength={2000}
          value={target}
          onChange={choose}
        />
      </Field>
      <Button
        size="small"
        variant="quiet"
        disabled={!active || (!list && !error)}
        onClick={() => setRevision((value) => value + 1)}
      >
        Refresh local counters
      </Button>
      {active && !list && !error && (
        <Text size="small" tone="muted">
          Loading local counters… The ID stays editable.
        </Text>
      )}
      {error && (
        <Text size="small" tone="warning">
          {error}
        </Text>
      )}
      {list &&
        !target.includes("{{") &&
        !counters.some((row) => row.rewardId === target) && (
          <Text size="small" tone="warning">
            Choose an existing counter. Add one in Connections or wait for its
            first captured redemption.
          </Text>
        )}
    </>
  );
}
