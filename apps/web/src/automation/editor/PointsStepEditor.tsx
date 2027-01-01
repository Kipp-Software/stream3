import { boundInput } from "./BoundInput";
import type {
  AutomationPointsOperation,
  StepBinding,
} from "@stream3/contracts";
import { Text } from "../../ui/Text";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { NumberField } from "../../ui/NumberField";
import { CheckboxField } from "../../ui/Checkbox";
import { TemplateInput } from "./TemplateInput";
import { automationForm } from "../form.styles";
export function PointsStepEditor({
  operation,
  change,
  bindings,
}: {
  bindings?: readonly StepBinding[];
  operation: AutomationPointsOperation;
  change: (operation: AutomationPointsOperation) => void;
}) {
  const bound = (key: string, label: string) =>
    boundInput(bindings, key, label);
  const field = (
    key:
      | "jobId"
      | "snapshot"
      | "currency"
      | "accountId"
      | "preview"
      | "cutoff"
      | "expectedRevision"
      | "awardId"
      | "appId"
      | "transactionId"
      | "spendId"
      | "definition"
      | "initialBalance"
      | "userId"
      | "targetUserId"
      | "groupName"
      | "amount"
      | "multiplier"
      | "offset"
      | "cursor",
    label: string,
  ) =>
    key in operation
      ? (bound(key, label) ?? (
          <Field
            key={key}
            layout="row"
            xstyle={automationForm.field}
            label={label}
          >
            <TemplateInput
              label={label}
              value={String(operation[key as keyof typeof operation])}
              onChange={(value) =>
                change({
                  ...operation,
                  ...(operation.type === "cutoff" && key !== "cursor"
                    ? { cursor: "" }
                    : {}),
                  [key]: value,
                })
              }
            />
          </Field>
        ))
      : null;
  return (
    <>
      {operation.type === "definitions" && (
        <Text size="small" tone="muted">
          Lists up to 64 points definitions with their initial balances and
          revisions.
        </Text>
      )}
      {field("definition", "Definition")}
      {field("initialBalance", "Initial balance")}
      {"platform" in operation && (
        <Field layout="row" xstyle={automationForm.field} label="Platform">
          <Select
            value={operation.platform}
            options={["twitch", "youtube", "kick"].map((value) => ({
              value,
              label: value,
            }))}
            onValueChange={(value) =>
              change({
                ...operation,
                platform: value as typeof operation.platform,
                ...(operation.type === "cutoff" ? { cursor: "" } : {}),
              })
            }
          />
        </Field>
      )}
      {field("userId", "User ID")}
      {"userIds" in operation &&
        (bound("userIds", "Viewer IDs") ?? (
          <>
            <Field
              layout="row"
              xstyle={automationForm.field}
              label="Viewer IDs"
            >
              <Input
                value={operation.userIds.join(",")}
                maxLength={8039}
                onChange={(event) =>
                  change({
                    ...operation,
                    userIds: event.target.value
                      .split(",")
                      .map((id) => id.trim()),
                  })
                }
              />
            </Field>
            <Text size="small" tone="muted">
              Separate up to 40 IDs with commas or use an earlier audience page.
            </Text>
          </>
        ))}
      {field("jobId", "Payout ID")}
      {operation.type === "award-audience" && (
        <>
          {field("accountId", "Broadcaster ID")}
          {field("snapshot", "Audience snapshot")}
          <Text size="small" tone="muted">
            Use the snapshot from an earlier audience query. The payout includes
            every matching viewer across all pages.
          </Text>
        </>
      )}
      {(operation.type === "award-audience" ||
        operation.type === "award-cutoff") && (
        <>
          <CheckboxField
            label="Start without a separate review"
            checked={operation.mode === "run"}
            onCheckedChange={(checked) =>
              change({ ...operation, mode: checked ? "run" : "review" })
            }
          />
          <Text size="small" tone="muted">
            {operation.mode === "review"
              ? "Review the count and total points. Use the returned preview token to start or cancel this payout."
              : "Live continues in the background. Reuse this ID only for the same payout."}
          </Text>
        </>
      )}
      {operation.type === "review-remaining" && (
        <Text size="small" tone="muted">
          Review the remaining viewers after a conflict. Start the payout again
          with the new preview token.
        </Text>
      )}
      {operation.type === "cancel-payout" && (
        <Text size="small" tone="muted">
          Cancellation stops future pages. Completed awards stay credited.
        </Text>
      )}
      {(operation.type === "cutoff" || operation.type === "award-cutoff") && (
        <>
          <Field label="Balances" layout="row" xstyle={automationForm.field}>
            <Select
              value={operation.comparison}
              options={[
                { value: "at-least", label: "At least" },
                { value: "above", label: "Above" },
                { value: "at-most", label: "At most" },
                { value: "below", label: "Below" },
              ]}
              onValueChange={(comparison) =>
                change({
                  ...operation,
                  comparison: comparison as typeof operation.comparison,
                  ...(operation.type === "cutoff" ? { cursor: "" } : {}),
                })
              }
            />
          </Field>
          {field("cutoff", "Point cutoff")}
        </>
      )}
      {(operation.type === "payout-rules" ||
        operation.type === "payout-state") && (
        <>
          {field("appId", "App ID")}
          {field("accountId", "Broadcaster ID")}
          {field("currency", "Currency ID")}
        </>
      )}
      {operation.type === "payout-state" && (
        <>
          <Field
            label="Earning rule"
            layout="row"
            xstyle={automationForm.field}
          >
            <Select
              value={operation.rule}
              options={[
                { value: "watch-time", label: "Watch time" },
                { value: "chat", label: "Chat" },
              ]}
              onValueChange={(rule) =>
                change({ ...operation, rule: rule as typeof operation.rule })
              }
            />
          </Field>
          {field("expectedRevision", "Rules revision")}
          <CheckboxField
            label="Enable this rule"
            checked={operation.enabled}
            onCheckedChange={(enabled) => change({ ...operation, enabled })}
          />
        </>
      )}
      {"targetPlatform" in operation && (
        <Field
          layout="row"
          xstyle={automationForm.field}
          label="Target platform"
        >
          <Select
            value={operation.targetPlatform}
            options={["twitch", "youtube", "kick"].map((value) => ({
              value,
              label: value,
            }))}
            onValueChange={(value) =>
              change({
                ...operation,
                targetPlatform: value as typeof operation.targetPlatform,
              })
            }
          />
        </Field>
      )}
      {field("targetUserId", "Target user ID")}
      {field("groupName", "Group name")}
      {field("amount", "userIds" in operation ? "Signed change" : "Amount")}
      {field("awardId", "Unique award ID")}
      {field("spendId", "Unique spend ID")}
      {!("currency" in operation) && field("appId", "Reservation owner")}
      {field("preview", "Preview token")}
      {field("transactionId", "Transaction ID")}
      {operation.type === "settle" && (
        <Field label="Decision" layout="row">
          <Select
            value={operation.decision}
            options={[
              { value: "commit", label: "Commit" },
              { value: "refund", label: "Refund" },
            ]}
            onValueChange={(value) =>
              change({
                ...operation,
                decision: value as typeof operation.decision,
              })
            }
          />
        </Field>
      )}
      {field("multiplier", "Multiplier")}
      {field("offset", "Offset")}
      {"useMultipliers" in operation && (
        <CheckboxField
          label="Apply user and group multipliers"
          checked={operation.useMultipliers}
          onCheckedChange={(value) =>
            change({ ...operation, useMultipliers: value })
          }
        />
      )}
      {field(
        "cursor",
        operation.type === "cutoff" ? "Page cursor" : "Receipt cursor",
      )}
      {operation.type === "preview-bulk" && (
        <Text size="small" tone="muted">
          Review the proposed changes. Reuse the same transaction ID and preview
          token to apply them once.
        </Text>
      )}
      {operation.type === "award-once" && (
        <>
          <CheckboxField
            label="Limit awards per stream"
            checked={!!operation.stream}
            onCheckedChange={(checked) =>
              change({
                ...operation,
                stream: checked ? { id: "", maximum: 100 } : undefined,
              })
            }
          />
          {operation.stream && (
            <>
              <Field layout="row" label="Stream ID">
                <TemplateInput
                  label="Stream ID"
                  value={operation.stream.id}
                  onChange={(id) =>
                    change({
                      ...operation,
                      stream: { ...operation.stream!, id },
                    })
                  }
                />
              </Field>
              <NumberField
                label="Maximum per viewer"
                unit=""
                value={operation.stream.maximum}
                min={1}
                max={Number.MAX_SAFE_INTEGER}
                step={1}
                change={(maximum) =>
                  change({
                    ...operation,
                    stream: { ...operation.stream!, maximum },
                  })
                }
              />
              <CheckboxField
                label="Apply group tier"
                checked={!!operation.stream.tier}
                onCheckedChange={(enabled) =>
                  change({
                    ...operation,
                    stream: {
                      ...operation.stream!,
                      tier: enabled
                        ? { groupName: "", multiplier: 2 }
                        : undefined,
                    },
                  })
                }
              />
              {operation.stream.tier && (
                <>
                  <Field layout="row" label="Group">
                    <TemplateInput
                      label="Group"
                      value={operation.stream.tier.groupName}
                      onChange={(groupName) =>
                        change({
                          ...operation,
                          stream: {
                            ...operation.stream!,
                            tier: { ...operation.stream!.tier!, groupName },
                          },
                        })
                      }
                    />
                  </Field>
                  <NumberField
                    label="Tier multiplier"
                    unit="×"
                    value={operation.stream.tier.multiplier}
                    min={0}
                    max={1000}
                    step={0.1}
                    change={(multiplier) =>
                      change({
                        ...operation,
                        stream: {
                          ...operation.stream!,
                          tier: { ...operation.stream!.tier!, multiplier },
                        },
                      })
                    }
                  />
                </>
              )}
            </>
          )}
        </>
      )}
      {"limit" in operation &&
        (bound("limit", "Results") ?? (
          <Field layout="row" xstyle={automationForm.field} label="Results">
            <NumberField
              label="Results"
              unit=""
              value={operation.limit}
              min={1}
              max={
                operation.type === "receipts"
                  ? 20
                  : operation.type === "cutoff"
                    ? 40
                    : 100
              }
              step={1}
              change={(value) => change({ ...operation, limit: value })}
            />
          </Field>
        ))}
    </>
  );
}
