import { useLayoutEffect, useState, useRef } from "react";
import { rewardResource } from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
import type {
  AccountConnection,
  RewardGroupList,
  RewardGroupOperation,
} from "@stream3/contracts";
import { providerNames } from "../../ui/ProviderTabs";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
export function RewardGroupEditor({
  client,
  active,
  accounts,
  operation: op,
  change,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
  operation: RewardGroupOperation;
  change: (op: RewardGroupOperation) => void;
}) {
  const provider = rewardResource(op);
  const powerUp = provider === "twitch-power-up";
  const account = accounts.find((a) => a.provider === op.provider);
  const accountKey = JSON.stringify([
    provider,
    account?.accountId,
    account?.status,
    account?.connectedAt,
    account?.scopes,
  ]);
  const [list, setList] = useState<RewardGroupList | null>(null),
    [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0);
  const previousId = useRef(op.group.type === "id" ? op.group.id : ""),
    previousName = useRef(op.group.type === "name" ? op.group.name : "");
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], active) ||
    !Object.is(previousInputs[2], accountKey) ||
    !Object.is(previousInputs[3], refresh) ||
    !Object.is(previousInputs[4], provider)
  ) {
    setPreviousInputs([client, active, accountKey, refresh, provider]);
    setList(null);
    setError("");
  }
  useLayoutEffect(() => {
    const controller = new AbortController();

    if (active)
      void client
        .request(
          "/api/accounts/reward-groups/list",
          { provider },
          { signal: controller.signal },
        )
        .then(
          (value) => {
            if (!controller.signal.aborted) setList(value);
          },
          () => {
            if (!controller.signal.aborted)
              setError("Groups are unavailable. Refresh to try again.");
          },
        );
    return () => controller.abort();
  }, [client, active, accountKey, refresh, provider]);
  const groups =
    "accountId" in op && op.accountId !== list?.current?.accountId
      ? []
      : (list?.records.filter(
          (r) =>
            r.accountId === list.current?.accountId &&
            r.clientId === list.current.clientId,
        ) ?? []);
  const group = op.group;
  const present = group.type === "id" && groups.some((r) => r.id === group.id);
  return (
    <>
      <Field label="Group selection" layout="row" xstyle={automationForm.field}>
        <Select
          aria-label="Group selection"
          value={group.type}
          options={[
            { value: "id", label: "Saved group" },
            { value: "name", label: "Exact name or template" },
          ]}
          onValueChange={(value) => {
            if (group.type === "id") previousId.current = group.id;
            else previousName.current = group.name;
            change({
              ...op,
              group:
                value === "name"
                  ? { type: "name", name: previousName.current }
                  : { type: "id", id: previousId.current },
            });
          }}
        />
      </Field>
      <Field label="Group" layout="row" xstyle={automationForm.field}>
        {group.type === "name" ? (
          <TemplateInput
            label="Group name"
            value={group.name}
            onChange={(name) => {
              previousName.current = name;
              change({ ...op, group: { type: "name", name } });
            }}
          />
        ) : (
          <Select
            aria-label={powerUp ? "Power-up group" : "Reward group"}
            value={group.id}
            options={[
              ...(!present
                ? [
                    {
                      value: group.id,
                      label: group.id
                        ? !list && !error && active
                          ? "Loading saved group"
                          : "Unavailable saved group"
                        : "Choose a group",
                    },
                  ]
                : []),
              ...groups.map((r) => ({
                value: r.id,
                label: `${r.name} / ${r.memberCount} ${powerUp ? "power-up" : "reward"}${r.memberCount === 1 ? "" : "s"}`,
              })),
            ]}
            onValueChange={(id) => {
              previousId.current = id;
              change({ ...op, group: { type: "id", id } });
            }}
          />
        )}
      </Field>
      <Button
        size="small"
        variant="quiet"
        disabled={!active}
        onClick={() => setRefresh((x) => x + 1)}
      >
        Refresh groups
      </Button>
      {error && (
        <Text size="small" tone="warning">
          {error}
        </Text>
      )}
      <Field label="State" layout="row" xstyle={automationForm.field}>
        {op.type === "reward-group-enabled" ||
        op.type === "power-up-group-enabled" ? (
          <Select
            aria-label="Group enabled state"
            value={op.state}
            options={[
              { value: "enabled", label: "Enabled" },
              { value: "disabled", label: "Disabled" },
              {
                value: "toggle",
                label: powerUp ? "Toggle each power-up" : "Toggle each reward",
              },
            ]}
            onValueChange={(state) => {
              if (
                state === "enabled" ||
                state === "disabled" ||
                state === "toggle"
              )
                change({ ...op, state });
            }}
          />
        ) : (
          <Select
            aria-label="Group paused state"
            value={op.state}
            options={[
              { value: "paused", label: "Paused" },
              { value: "unpaused", label: "Unpaused" },
              {
                value: "toggle",
                label: powerUp ? "Toggle each power-up" : "Toggle each reward",
              },
            ]}
            onValueChange={(state) => {
              if (
                state === "paused" ||
                state === "unpaused" ||
                state === "toggle"
              )
                change({ ...op, state });
            }}
          />
        )}
      </Field>

      {account?.status === "connected" &&
        !account.scopes.includes(
          op.provider === "kick"
            ? "channel:rewards:write"
            : powerUp
              ? "channel:manage:power_ups"
              : "channel:manage:redemptions",
        ) && (
          <Text size="small" tone="warning">
            Reconnect {providerNames[op.provider]} in Connections to grant
            {powerUp ? "custom power-up" : "reward"} management access.
          </Text>
        )}
    </>
  );
}
