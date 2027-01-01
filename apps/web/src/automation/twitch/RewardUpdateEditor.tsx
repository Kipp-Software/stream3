import { useRef } from "react";
import type { Stream3Client } from "@stream3/client";
import {
  parseWholeDecimal,
  twitchRewardUpdateError,
  type AccountConnection,
  type TwitchRewardUpdateOperation,
  type TwitchRewardCostOperator,
} from "@stream3/contracts";
import { RewardBaselineField } from "./RewardBaselineField";
import {
  RewardSettingsFields,
  defaultTwitchRewardSettings,
} from "./RewardSettingsFields";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
type Operation = Extract<
  TwitchRewardUpdateOperation,
  { type: "reward-update-details" }
>;
type Update = Extract<Operation["resolution"], { mode: "update" }>;
export function RewardUpdateEditor({
  client,
  active,
  accounts,
  operation: op,
  change,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
  operation: Operation;
  change: (op: Operation) => void;
}) {
  const previous = useRef<Update>(
    op.resolution.mode === "update"
      ? op.resolution
      : {
          mode: "update",
          title: "",
          prompt: "",
          cost: { operator: "set", value: 500 },
        },
  );
  const previousReset = useRef<
    Extract<Operation["resolution"], { mode: "reset" }>
  >(
    op.resolution.mode === "reset"
      ? op.resolution
      : { mode: "reset", baselineId: "", revision: 1 },
  );
  const previousSettings = useRef<
    Extract<Operation["resolution"], { mode: "settings" }>
  >(
    op.resolution.mode === "settings"
      ? op.resolution
      : { mode: "settings", settings: { ...defaultTwitchRewardSettings } },
  );
  const edit = (resolution: Update) => {
    previous.current = resolution;
    change({ ...op, resolution });
  };
  const account = accounts.find((row) => row.provider === "twitch");
  return (
    <>
      {account?.status === "connected" &&
        !account.scopes.includes("channel:manage:redemptions") && (
          <Text size="small" tone="warning">
            Reconnect Twitch in Connections to grant reward management access.
          </Text>
        )}
      <Field label="Update" layout="row" xstyle={automationForm.field}>
        <Select
          aria-label="Reward update mode"
          value={op.resolution.mode}
          options={[
            { value: "update", label: "Title, prompt and cost" },
            { value: "settings", label: "All Twitch settings" },
            { value: "reset", label: "Reset captured settings" },
          ]}
          onValueChange={(mode) => {
            if (op.resolution.mode === "update")
              previous.current = op.resolution;
            else if (op.resolution.mode === "reset")
              previousReset.current = op.resolution;
            else previousSettings.current = op.resolution;
            change({
              ...op,
              resolution:
                mode === "update"
                  ? previous.current
                  : mode === "settings"
                    ? previousSettings.current
                    : previousReset.current,
            });
          }}
        />
      </Field>
      {op.resolution.mode === "update" ? (
        <>
          <Field label="Title" layout="row" xstyle={automationForm.field}>
            <TemplateInput
              label="Reward title"
              value={op.resolution.title}
              onChange={(title) => {
                if (op.resolution.mode === "update")
                  edit({ ...op.resolution, title });
              }}
            />
          </Field>
          <Field label="Prompt" layout="row" xstyle={automationForm.field}>
            <TemplateInput
              label="Reward prompt"
              multiline
              value={op.resolution.prompt}
              onChange={(prompt) => {
                if (op.resolution.mode === "update")
                  edit({ ...op.resolution, prompt });
              }}
            />
          </Field>
          <Field
            label="Cost operation"
            layout="row"
            xstyle={automationForm.field}
          >
            <Select
              aria-label="Cost operation"
              value={op.resolution.cost.operator}
              options={[
                { value: "set", label: "Set" },
                { value: "add", label: "Add" },
                { value: "subtract", label: "Subtract" },
                { value: "multiply", label: "Multiply" },
                { value: "divide", label: "Divide" },
              ]}
              onValueChange={(operator) => {
                if (op.resolution.mode === "update")
                  edit({
                    ...op.resolution,
                    cost: {
                      ...op.resolution.cost,
                      operator: operator as TwitchRewardCostOperator,
                    },
                  });
              }}
            />
          </Field>
          <Field label="Cost" layout="row" xstyle={automationForm.field}>
            <TemplateInput
              label="Reward cost"
              value={String(op.resolution.cost.value)}
              onChange={(value) => {
                if (op.resolution.mode !== "update") return;
                let parsed: number | string = value;
                try {
                  parsed = parseWholeDecimal(value, "Cost");
                } catch {}
                edit({
                  ...op.resolution,
                  cost: { ...op.resolution.cost, value: parsed },
                });
              }}
            />
          </Field>
          {twitchRewardUpdateError(op) && (
            <Text size="small" tone="danger">
              {twitchRewardUpdateError(op)}
            </Text>
          )}
        </>
      ) : op.resolution.mode === "settings" ? (
        <>
          <RewardSettingsFields
            value={op.resolution.settings}
            change={(settings) => {
              previousSettings.current = { mode: "settings", settings };
              change({ ...op, resolution: previousSettings.current });
            }}
          />
        </>
      ) : (
        <>
          <RewardBaselineField
            client={client}
            active={active}
            accounts={accounts}
            rewardId={op.rewardId}
            selection={op.resolution}
            change={(selection) =>
              change({ ...op, resolution: { mode: "reset", ...selection } })
            }
          />
          <Text size="small" tone="warning">
            Resets all captured Twitch settings, including enabled and paused
            state and reward limits. New baselines also restore local group
            membership, counter persistence and subscriber/queue policy after
            Twitch acknowledges the reset. Current counts are preserved. Older
            baselines restore provider settings only.
          </Text>
        </>
      )}
    </>
  );
}
