import { useRef } from "react";
import type { Stream3Client } from "@stream3/client";
import {
  twitchRewardTextError,
  type AccountConnection,
  type TwitchRewardTextOperation,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { RewardBaselineField } from "./RewardBaselineField";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
export function RewardTextEditor({
  client,
  active,
  accounts,
  operation: op,
  change,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
  operation: TwitchRewardTextOperation;
  change: (op: TwitchRewardTextOperation) => void;
}) {
  const account = accounts.find((row) => row.provider === "twitch");
  const text = useRef(op.resolution.mode === "set" ? op.resolution.value : "");
  return (
    <>
      {account?.status === "connected" &&
        !account.scopes.includes("channel:manage:redemptions") && (
          <Text size="small" tone="warning">
            Reconnect Twitch in Connections to grant reward management access.
          </Text>
        )}
      <Field label="Value" layout="row" xstyle={automationForm.field}>
        <Select
          aria-label="Reward text mode"
          value={op.resolution.mode}
          options={[
            { value: "set", label: "Set text" },
            { value: "reset", label: "Reset to captured baseline" },
          ]}
          onValueChange={(mode) => {
            if (op.resolution.mode === "set")
              text.current = op.resolution.value;
            change({
              ...op,
              resolution:
                mode === "set"
                  ? { mode: "set", value: text.current }
                  : { mode: "reset", baselineId: "", revision: 1 },
            });
          }}
        />
      </Field>
      {op.resolution.mode === "set" ? (
        <>
          <Field
            label={op.type === "reward-title" ? "Title" : "Prompt"}
            layout="row"
            xstyle={automationForm.field}
          >
            <TemplateInput
              label="Reward text"
              multiline={op.type === "reward-prompt"}
              value={op.resolution.value}
              onChange={(value) => {
                text.current = value;
                change({ ...op, resolution: { mode: "set", value } });
              }}
            />
          </Field>
          {twitchRewardTextError(
            op.resolution.value,
            op.type === "reward-title" ? "title" : "prompt",
          ) && (
            <Text size="small" tone="danger">
              {twitchRewardTextError(
                op.resolution.value,
                op.type === "reward-title" ? "title" : "prompt",
              )}
            </Text>
          )}
        </>
      ) : (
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
      )}
    </>
  );
}
