import { useLayoutEffect, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type {
  AccountConnection,
  TwitchRewardBaselineList,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { automationForm } from "../form.styles";
type Selection = { baselineId: string; revision: number };
export function RewardBaselineField({
  client,
  active,
  accounts,
  rewardId,
  selection,
  change,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
  rewardId: string;
  selection: Selection;
  change: (selection: Selection) => void;
}) {
  const account = accounts.find((row) => row.provider === "twitch");
  const accountKey = JSON.stringify([
    account?.accountId,
    account?.status,
    account?.connectedAt,
    account?.scopes,
  ]);
  const [list, setList] = useState<TwitchRewardBaselineList | null>(null),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], accountKey) ||
    !Object.is(previousInputs[3], refresh)
  ) {
    setPreviousInputs([client, active, accountKey, refresh]);
    setList(null);
    setError("");
  }
  useLayoutEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void client
      .request(
        "/api/accounts/twitch/reward-baselines/list",
        {},
        { signal: controller.signal },
      )
      .then(
        (value) => {
          if (!controller.signal.aborted) setList(value);
        },
        () => {
          if (!controller.signal.aborted)
            setError("Baselines are unavailable. Refresh to try again.");
        },
      );
    return () => controller.abort();
  }, [client, active, accountKey, refresh]);
  const candidates =
    list?.records.filter(
      (row) =>
        row.accountId === list.current?.accountId &&
        row.clientId === list.current.clientId &&
        (rewardId.includes("{{") || row.rewardId === rewardId),
    ) ?? [];
  const selected = `${selection.baselineId}:${selection.revision}`,
    present = candidates.some(
      (row) => `${row.id}:${row.revision}` === selected,
    );
  return (
    <>
      <Field label="Baseline" layout="row" xstyle={automationForm.field}>
        <Select
          aria-label="Reward baseline"
          value={selected}
          options={[
            ...(!present
              ? [
                  {
                    value: selected,
                    label: selection.baselineId
                      ? !list && !error && active
                        ? `Loading saved baseline / revision ${selection.revision}`
                        : `Unavailable saved baseline / revision ${selection.revision}`
                      : "Choose a captured baseline",
                  },
                ]
              : []),
            ...candidates.map((row) => ({
              value: `${row.id}:${row.revision}`,
              label: `${row.title} / revision ${row.revision}`,
            })),
          ]}
          onValueChange={(value) => {
            const row = candidates.find(
              (row) => `${row.id}:${row.revision}` === value,
            );
            if (row) change({ baselineId: row.id, revision: row.revision });
          }}
        />
      </Field>
      <Button
        size="small"
        variant="quiet"
        disabled={!active}
        onClick={() => setRefresh((value) => value + 1)}
      >
        Refresh baselines
      </Button>
      {error && (
        <Text size="small" tone="danger">
          {error}
        </Text>
      )}
      {selection.baselineId && !present && list && (
        <Text size="small" tone="warning">
          Select a current baseline for this account and reward. The saved
          reference is unchanged.
        </Text>
      )}
      <Text size="small" tone="muted">
        Capture a baseline in Connections first. Reset uses this exact revision,
        not the reward’s creation settings. Replacing or forgetting it requires
        reselecting here.
      </Text>
    </>
  );
}
