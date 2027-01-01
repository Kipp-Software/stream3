import { useRef } from "react";
import type { Stream3Client } from "@stream3/client";
import {
  validProviderUserId,
  type AutomationPlatformOperation,
  type AccountConnection,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { ProviderAccountField } from "../editor/ProviderAccountField";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
import { RewardCounterResetEditor } from "./RewardCounterResetEditor";

type Operation = Extract<
  AutomationPlatformOperation,
  { type: "reward-counter-get" | "reward-viewers-list" | "reward-viewer-reset" }
>;

export function RewardViewerEditor({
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
  change: (value: Operation) => void;
}) {
  const rewardDraft = useRef("");
  const userId = op.type === "reward-viewers-list" ? undefined : op.userId;
  return (
    <>
      <ProviderAccountField
        provider={op.provider}
        accounts={accounts}
        accountId={op.accountId}
        change={(accountId) =>
          change(
            op.type === "reward-viewers-list"
              ? { ...op, accountId, cursor: undefined }
              : { ...op, accountId },
          )
        }
      />
      {op.type === "reward-viewer-reset" && (
        <Field label="Reset scope" layout="row" xstyle={automationForm.field}>
          <Select
            value={op.scope}
            options={[
              { value: "reward", label: "One reward" },
              { value: "all", label: "All channel rewards" },
            ]}
            onValueChange={(scope) => {
              if (scope === "all" && op.scope === "reward") {
                const { rewardId, ...rest } = op;
                rewardDraft.current = rewardId;
                change({ ...rest, scope, storage: rest.storage ?? "saved" });
              } else if (scope === "reward" && op.scope === "all")
                change({ ...op, scope, rewardId: rewardDraft.current });
            }}
          />
        </Field>
      )}
      <Field label="Counter storage" layout="row" xstyle={automationForm.field}>
        <Select
          value={op.storage ?? "both"}
          options={[
            { value: "saved", label: "Saved" },
            { value: "session", label: "This session" },
            { value: "both", label: "Both" },
          ]}
          onValueChange={(storage) => {
            if (
              storage !== "saved" &&
              storage !== "session" &&
              storage !== "both"
            )
              return;
            change(
              op.type === "reward-viewers-list"
                ? { ...op, storage, cursor: undefined }
                : { ...op, storage },
            );
          }}
        />
      </Field>
      {op.rewardId !== undefined ? (
        <RewardCounterResetEditor
          client={client}
          active={active}
          accounts={accounts}
          operation={op}
          change={(rewardId) =>
            change(
              op.type === "reward-viewers-list"
                ? { ...op, rewardId, cursor: undefined }
                : { ...op, rewardId },
            )
          }
        />
      ) : (
        <Text tone="warning" size="small">
          Clears this viewer’s local counts across every channel reward in the
          selected storage. Totals stay unchanged.
        </Text>
      )}
      {op.type === "reward-viewers-list" ? (
        <Field label="Page cursor" layout="row" xstyle={automationForm.field}>
          <TemplateInput
            label="Page cursor"
            value={op.cursor ?? ""}
            onChange={(cursor) =>
              change({ ...op, cursor: cursor || undefined })
            }
          />
        </Field>
      ) : (
        <Field
          label="Viewer ID"
          layout="row"
          xstyle={automationForm.field}
          error={
            userId &&
            !userId.includes("{{") &&
            !validProviderUserId("twitch", userId)
              ? "Enter a stable numeric Twitch user ID."
              : undefined
          }
        >
          <TemplateInput
            label="Viewer ID"
            value={userId ?? ""}
            onChange={(userId) => {
              if (op.type === "reward-counter-get" && !userId) {
                const { userId: _id, ...rest } = op;
                change(rest);
              } else change({ ...op, userId });
            }}
          />
        </Field>
      )}
      {op.type === "reward-counter-get" && (
        <Text tone="muted" size="small">
          Leave Viewer ID blank for the total. Use a Twitch profile result’s
          targetUserId to look up a login.
        </Text>
      )}
    </>
  );
}
