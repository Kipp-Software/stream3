import type { Stream3Client } from "@stream3/client";
import type {
  AccountConnection,
  AutomationPlatformOperation,
  TwitchRewardCreateSettings,
} from "@stream3/contracts";
import { Text } from "../../ui/Text";
import { Field } from "../../ui/Field";
import { CheckboxField } from "../../ui/Checkbox";
import { AudienceResourceField } from "../resources/AudienceResourceField";
import { useAudienceResource } from "../resources/useAudienceResource";
import { TemplateInput } from "../editor/TemplateInput";
import {
  RewardSettingsFields,
  defaultTwitchRewardSettings,
} from "./RewardSettingsFields";
import { automationForm } from "../form.styles";

type Management = Extract<
  AutomationPlatformOperation,
  { type: "reward-delete" | "reward-duplicate" }
>;
export function RewardManagementEditor({
  client,
  active,
  accounts,
  operation,
  change,
}: {
  client: Stream3Client;
  active: boolean;
  accounts: readonly AccountConnection[];
  operation: Management;
  change: (operation: Management) => void;
}) {
  const account = accounts.find((value) => value.provider === "twitch");
  const allowed =
    account?.status === "connected" &&
    account.scopes.some(
      (scope) =>
        scope === "channel:read:redemptions" ||
        scope === "channel:manage:redemptions",
    );
  const resource = useAudienceResource(
    client,
    allowed ? { provider: "twitch", section: "rewards" } : null,
    active,
  );
  return (
    <>
      <AudienceResourceField
        resource={resource}
        manageableOnly={operation.type === "reward-delete"}
        label="Reward"
        value={operation.rewardId}
        onChange={(rewardId) => change({ ...operation, rewardId })}
      />
      {operation.type === "reward-duplicate" ? (
        <>
          <Field label="New title" layout="row" xstyle={automationForm.field}>
            <TemplateInput
              label="Duplicate reward title"
              value={operation.title}
              onChange={(title) => change({ ...operation, title })}
            />
          </Field>
        </>
      ) : (
        <Text size="small" tone="warning">
          Permanently deletes this app-owned reward in Twitch. Twitch marks its
          pending redemptions fulfilled. Local history and settings remain
          available; this action does not erase them.
        </Text>
      )}
      {account?.status === "connected" &&
        !account.scopes.includes("channel:manage:redemptions") && (
          <Text size="small" tone="warning">
            Reconnect Twitch to grant reward management access.
          </Text>
        )}
    </>
  );
}

type Create = Extract<AutomationPlatformOperation, { type: "reward-create" }>;
export function RewardCreateSettingsEditor({
  operation,
  change,
}: {
  operation: Create;
  change: (operation: Create) => void;
}) {
  const {
    title: _title,
    prompt: _prompt,
    cost: _cost,
    is_enabled: _enabled,
    is_paused: _paused,
    local: _local,
    ...defaults
  } = defaultTwitchRewardSettings;
  return (
    <>
      <CheckboxField
        label="Configure additional Twitch settings"
        checked={!!operation.twitchSettings}
        onCheckedChange={(enabled) => {
          if (enabled)
            change({ ...operation, twitchSettings: { ...defaults } });
          else {
            const { twitchSettings: _settings, ...next } = operation;
            change(next);
          }
        }}
      />
      {operation.twitchSettings && (
        <RewardSettingsFields
          additionalOnly
          value={{
            ...defaultTwitchRewardSettings,
            ...operation.twitchSettings,
          }}
          change={(value) => {
            const {
              title: _title,
              prompt: _prompt,
              cost: _cost,
              is_enabled: _enabled,
              is_paused: _paused,
              local: _local,
              ...settings
            } = value;
            change({
              ...operation,
              twitchSettings: settings satisfies TwitchRewardCreateSettings,
            });
          }}
        />
      )}
    </>
  );
}
