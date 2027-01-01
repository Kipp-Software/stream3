import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { colors, space } from "../../ui/tokens.stylex";
import type { Stream3Client } from "@stream3/client";
import type {
  AccountConnection,
  TwitchRewardConfigureOperation,
} from "@stream3/contracts";
import { useAudienceResource } from "../resources/useAudienceResource";
import { SearchPicker } from "../../ui/SearchPicker";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { CheckboxField } from "../../ui/Checkbox";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
type Entry = TwitchRewardConfigureOperation["configured"][number];
export function RewardConfigureEditor({
  client,
  active,
  accounts,
  operation: op,
  change,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
  operation: TwitchRewardConfigureOperation;
  change: (op: TwitchRewardConfigureOperation) => void;
}) {
  const account = accounts.find((row) => row.provider === "twitch"),
    canRead =
      account?.status === "connected" &&
      account.scopes.some(
        (scope) =>
          scope === "channel:read:redemptions" ||
          scope === "channel:manage:redemptions",
      );
  const [selected, setSelected] = useState<number | null>(
      op.configured.length ? 0 : null,
    ),
    [refresh, setRefresh] = useState(0);
  const resources = useAudienceResource(
    client,
    canRead ? { provider: "twitch", section: "rewards" } : null,
    active,
    refresh,
  );
  const rewards =
    resources.status === "ready" && resources.data.section === "rewards"
      ? resources.data.data.filter((row) => row.manageable)
      : [];
  const row = selected !== null ? op.configured[selected] : undefined;
  const edit = (value: Entry) =>
    change({
      ...op,
      configured: op.configured.map((entry, index) =>
        index === selected ? value : entry,
      ),
    });
  const flag = (key: "enabled" | "paused", value: string) => {
    if (!row) return;
    const next = { ...row };
    if (value === "unchanged") delete next[key];
    else next[key] = value === "true";
    edit(next);
  };
  const duplicate =
    row &&
    op.configured.filter((item) => item.rewardId === row.rewardId).length > 1;
  return (
    <>
      <Text size="small" tone="muted">
        {op.configured.length} / 50 configured rewards
      </Text>
      {op.configured.map((entry, index) => (
        <div key={index} {...stylex.props(styles.row)}>
          <Button
            size="small"
            variant="quiet"
            aria-label={`Edit configured reward ${index + 1}`}
            aria-pressed={index === selected}
            onClick={() => setSelected(index)}
            xstyle={[styles.name, index === selected && styles.selected]}
            title={entry.rewardId}
          >
            {rewards.find((reward) => reward.id === entry.rewardId)?.title ??
              (entry.rewardId || `Reward ${index + 1}`)}
          </Button>

          <Button
            size="small"
            variant="quiet"
            aria-label={`Remove configured reward ${index + 1}`}
            onClick={() => {
              change({
                ...op,
                configured: op.configured.filter((_, i) => i !== index),
              });
              setSelected(null);
            }}
          >
            Remove
          </Button>
        </div>
      ))}
      <Button
        size="small"
        variant="quiet"
        disabled={op.configured.length >= 50}
        onClick={() => {
          setSelected(op.configured.length);
          change({
            ...op,
            configured: [...op.configured, { rewardId: "", enabled: true }],
          });
        }}
      >
        Add configured reward
      </Button>
      {row && (
        <div key={selected} {...stylex.props(styles.editor)}>
          <Text size="small" title={row.rewardId}>
            Reward {selected! + 1} /{" "}
            {rewards.find((reward) => reward.id === row.rewardId)?.title ??
              (row.rewardId || "Enter a reward ID")}
          </Text>
          {rewards.length > 0 && (
            <Field
              label="Choose reward"
              layout="row"
              xstyle={automationForm.field}
            >
              <SearchPicker
                label="Configured Twitch reward"
                searchLabel="Find reward"
                options={rewards.map((reward) => ({
                  key: reward.id,
                  label: reward.title,
                }))}
                value={undefined}
                fallback="Choose a Twitch reward"
                onSelect={(item) => edit({ ...row, rewardId: item.key })}
              />
            </Field>
          )}
          <Field label="Reward ID" layout="row" xstyle={automationForm.field}>
            <TemplateInput
              label="Configured reward ID"
              value={row.rewardId}
              onChange={(rewardId) => edit({ ...row, rewardId })}
            />
          </Field>
          {!row.rewardId && (
            <Text size="small" tone="warning">
              Choose a reward or enter its ID or template.
            </Text>
          )}
          {duplicate && (
            <Text size="small" tone="warning">
              Each configured reward ID must be unique.
            </Text>
          )}
          <Field label="Enabled" layout="row" xstyle={automationForm.field}>
            <Select
              aria-label="Configured enabled state"
              value={
                row.enabled === undefined ? "unchanged" : String(row.enabled)
              }
              options={[
                { value: "unchanged", label: "Unchanged" },
                { value: "true", label: "Enabled" },
                { value: "false", label: "Disabled" },
              ]}
              onValueChange={(value) => flag("enabled", value)}
            />
          </Field>
          <Field label="Paused" layout="row" xstyle={automationForm.field}>
            <Select
              aria-label="Configured paused state"
              value={
                row.paused === undefined ? "unchanged" : String(row.paused)
              }
              options={[
                { value: "unchanged", label: "Unchanged" },
                { value: "true", label: "Paused" },
                { value: "false", label: "Unpaused" },
              ]}
              onValueChange={(value) => flag("paused", value)}
            />
          </Field>
          {row.enabled === undefined && row.paused === undefined && (
            <Text size="small" tone="warning">
              Choose at least one state to change for this reward.
            </Text>
          )}
        </div>
      )}
      <CheckboxField
        label="Disable unconfigured rewards"
        checked={op.disableUnconfigured}
        onCheckedChange={(disableUnconfigured) =>
          change({ ...op, disableUnconfigured })
        }
      />
      {op.disableUnconfigured && (
        <Text size="small" tone="warning">
          Also disables other rewards managed by this Twitch application, using
          the list read when the step prepares. Their paused state stays
          unchanged.
        </Text>
      )}
      {!op.configured.length && !op.disableUnconfigured && (
        <Text size="small" tone="warning">
          Add a configured reward or enable Disable unconfigured rewards.
        </Text>
      )}
      <Button
        size="small"
        variant="quiet"
        disabled={!active || !canRead || resources.status === "loading"}
        onClick={() => setRefresh((value) => value + 1)}
      >
        Refresh Twitch rewards
      </Button>
      {resources.status === "loading" && (
        <Text size="small" tone="muted">
          Loading Twitch rewards… Your entries remain editable.
        </Text>
      )}
      {resources.status === "failed" && (
        <Text size="small" tone="warning">
          Reward discovery is unavailable. Saved entries are unchanged; enter an
          ID or refresh.
        </Text>
      )}
      {account?.status === "connected" &&
        !account.scopes.includes("channel:manage:redemptions") && (
          <Text size="small" tone="warning">
            Reconnect Twitch in Connections to grant reward management access.
          </Text>
        )}
    </>
  );
}
const styles = stylex.create({
  row: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.xs,
  },
  name: {
    minWidth: 0,
    overflowWrap: "anywhere",
    flex: "1 1 160px",
    justifyContent: "flex-start",
  },
  selected: {
    backgroundColor: colors["--hover"],
    boxShadow: `inset 2px 0 ${colors["--muted"]}`,
  },
  editor: { display: "flex", flexDirection: "column", gap: space.sm },
});
