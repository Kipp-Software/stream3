import { YoutubeBroadcastEditor } from "../youtube/YoutubeBroadcastEditor";
import { useState } from "react";
import { TwitchSubCounterActionEditor } from "../twitch/TwitchSubCounterActionEditor";
import { TwitchUsersEditor } from "../twitch/TwitchUsersEditor";
import { GuestStarActionEditor } from "../twitch/GuestStarActionEditor";
import { KickRandomUsersEditor } from "../kick/KickRandomUsersEditor";
import { KickBanEditor } from "../kick/KickBanEditor";
import { KickRewardEditor } from "../kick/KickRewardEditor";
import { UserInfoEditor } from "../twitch/UserInfoEditor";
import { TwitchClipsEditor } from "../twitch/TwitchClipsEditor";
import { TwitchChatActionEditor } from "../twitch/TwitchChatActionEditor";
import { UserGroupEditor } from "../resources/UserGroupEditor";
import { TeamInfoEditor } from "../twitch/TeamInfoEditor";
import { TwitchTagsEditor } from "../twitch/TwitchTagsEditor";
import { ChannelCategoryEditor } from "../twitch/ChannelCategoryEditor";
import { StreamLookupEditor } from "../twitch/StreamLookupEditor";
import { CategoryLookupEditor } from "../twitch/CategoryLookupEditor";
import { FollowAgeEditor } from "../twitch/FollowAgeEditor";
import { ProviderAccountField } from "./ProviderAccountField";
import { PowerUpEditor } from "../twitch/PowerUpEditor";
import { RewardViewerEditor } from "../twitch/RewardViewerEditor";
import { RewardCounterResetEditor } from "../twitch/RewardCounterResetEditor";
import { RewardConfigureEditor } from "../twitch/RewardConfigureEditor";
import { RewardGroupEditor } from "../twitch/RewardGroupEditor";
import { RewardUpdateEditor } from "../twitch/RewardUpdateEditor";
import {
  RewardManagementEditor,
  RewardCreateSettingsEditor,
} from "../twitch/RewardManagementEditor";
import { RewardTextEditor } from "../twitch/RewardTextEditor";
import { RewardCooldownEditor } from "../twitch/RewardCooldownEditor";
import {
  twitchTitleError,
  isTwitchChatOperation,
  isUserGroupOperation,
  isTwitchTagsOperation,
  parseWholeDecimal,
  twitchRewardCostError,
  type TwitchRewardCostOperator,
  isTwitchRewardLimitOperation,
  twitchRewardRedeemsError,
  twitchChatModeDurationError,
  twitchPollPointsError,
  youtubeMetadataError,
  type AccountConnection,
  type TwitchBotStatus,
  youtubePollError,
  youtubePollLimits,
  audienceInteractions,
  audienceQuestionError,
  type AutomationPlatformOperation,
} from "@stream3/contracts";

import { RewardColorEditor } from "../twitch/RewardColorEditor";

import { providerNames } from "../../ui/ProviderTabs";
import { Plus, Minus } from "lucide-react";
import { Button } from "../../ui/Button";
import type { Stream3Client } from "@stream3/client";
import { useAudienceResource } from "../resources/useAudienceResource";
import { AudienceResourceField } from "../resources/AudienceResourceField";
import { TemplateInput } from "./TemplateInput";
import { automationForm } from "../form.styles";

import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { NumberField } from "../../ui/NumberField";
import { CheckboxField } from "../../ui/Checkbox";
import { Text } from "../../ui/Text";

export { platformOperations } from "./platform-defaults";

const choices = (values: readonly string[]) =>
  values.map((value) => ({
    value,
    label: value[0].toUpperCase() + value.slice(1),
  }));
function TemplateField({
  label,
  value,
  change,
  error,
}: {
  label: string;
  error?: string;
  value: string;
  change: (value: string) => void;
}) {
  const [touched, setTouched] = useState(false);
  return (
    <div onBlurCapture={() => setTouched(true)}>
      <Field
        layout="row"
        xstyle={automationForm.field}
        label={label}
        error={touched || value ? error : undefined}
      >
        <TemplateInput label={label} value={value} onChange={change} />
      </Field>
    </div>
  );
}
type ActorControl = Extract<
  AutomationPlatformOperation,
  { type: "actor-control" }
>;
function ActorActionFields({
  op,
  accounts,
  change,
}: {
  op: ActorControl;
  accounts: readonly AccountConnection[];
  change: (next: ActorControl) => void;
}) {
  const [viewer, setViewer] = useState("");
  const [message, setMessage] = useState("");
  const [timeout, setTimeoutDuration] = useState(600);
  function selectAction(value: string) {
    const base = {
      type: op.type,
      role: op.role,
      accountId: op.accountId,
      actorId: op.actorId,
    };
    const userId = "userId" in op ? op.userId : viewer;
    setViewer(userId);
    if (op.action === "whisper") setMessage(op.text);
    if (op.action === "timeout") setTimeoutDuration(op.duration);
    if (value === "whisper" && op.provider === "twitch")
      return change({
        ...base,
        provider: op.provider,
        action: value,
        userId,
        text: message,
      });
    if (value === "clear-chat" && op.provider === "twitch")
      return change({ ...base, provider: op.provider, action: value });
    if (value === "unban" && op.provider !== "youtube")
      return change({ ...base, provider: op.provider, action: value, userId });
    const target =
      op.provider === "youtube"
        ? { ...base, userId, provider: op.provider, channelId: op.channelId }
        : { ...base, userId, provider: op.provider };
    if (value === "timeout")
      return change({ ...target, action: value, duration: timeout });
    if (value === "ban") return change({ ...target, action: value });
  }
  return (
    <>
      <ProviderAccountField
        provider={op.provider}
        accounts={accounts}
        label="Expected broadcaster ID"
        accountId={op.accountId}
        change={(accountId) =>
          change({
            ...op,
            accountId,
            actorId: op.role === "broadcaster" ? accountId : op.actorId,
          })
        }
      />
      {op.role === "bot" && (
        <TemplateField
          label="Expected bot ID"
          value={op.actorId}
          change={(actorId) => change({ ...op, actorId })}
        />
      )}
      {op.provider === "youtube" && (
        <TemplateField
          label="Expected live chat ID"
          value={op.channelId}
          change={(channelId) => change({ ...op, channelId })}
        />
      )}
      <Field label="Account action" layout="row" xstyle={automationForm.field}>
        <Select
          value={op.action}
          options={[
            { value: "timeout", label: "Time out viewer" },
            { value: "ban", label: "Ban viewer" },
            ...(op.provider === "youtube"
              ? []
              : [{ value: "unban", label: "Unban viewer" }]),
            ...(op.provider === "twitch"
              ? [
                  { value: "clear-chat", label: "Clear chat" },
                  { value: "whisper", label: "Send whisper" },
                ]
              : []),
          ]}
          onValueChange={selectAction}
        />
      </Field>
      {"userId" in op && (
        <TemplateField
          label="Viewer ID"
          value={op.userId}
          change={(userId) => change({ ...op, userId })}
        />
      )}
      {op.action === "whisper" && (
        <TemplateField
          label="Whisper"
          value={op.text}
          change={(text) => change({ ...op, text })}
        />
      )}
      {op.action === "timeout" && (
        <NumberField
          label="Timeout"
          unit="seconds"
          xstyle={automationForm.number}
          value={op.duration}
          min={op.provider === "kick" ? 60 : 1}
          max={op.provider === "kick" ? 604800 : 1209600}
          step={op.provider === "kick" ? 60 : 1}
          change={(duration) => change({ ...op, duration })}
        />
      )}
      <Text size="small" tone="muted">
        Use the IDs returned by Read acting account. A change of account or
        missing permission stops the action.
      </Text>
    </>
  );
}

export function AutomationPlatformEditor({
  client,
  accounts = [],
  twitchBot,
  active,
  operation: op,
  change,
}: {
  client: Stream3Client;
  accounts?: readonly AccountConnection[];
  twitchBot?: TwitchBotStatus;
  active: boolean;
  operation: AutomationPlatformOperation;
  change: (op: AutomationPlatformOperation) => void;
}) {
  const resources = useAudienceResource(
    client,
    op.type === "reward-update-details" ||
      op.type === "reward-title" ||
      op.type === "reward-prompt" ||
      op.type === "reward-cooldown" ||
      op.type === "reward-cost" ||
      op.type === "reward-color" ||
      isTwitchRewardLimitOperation(op) ||
      op.type === "reward-enabled" ||
      op.type === "reward-paused" ||
      op.type === "reward-get-info" ||
      (op.type === "reward-configure" && op.provider === "kick") ||
      op.type === "reward-update" ||
      op.type === "reward-redemption"
      ? { provider: op.provider, section: "rewards" }
      : op.type === "poll-end"
        ? { provider: op.provider, section: "polls" }
        : op.type === "prediction-end"
          ? { provider: "twitch", section: "predictions" }
          : null,
    active,
  );
  const redemptions = useAudienceResource(
    client,
    op.type === "reward-redemption" &&
      op.rewardId &&
      !op.rewardId.includes("{{")
      ? { provider: op.provider, section: "redemptions", rewardId: op.rewardId }
      : null,
    active,
  );
  const questionError =
    (op.type === "poll-create" || op.type === "prediction-create") &&
    ![op.title, ...(op.type === "poll-create" ? op.choices : op.outcomes)].some(
      (value) => value.includes("{{"),
    )
      ? op.provider === "youtube"
        ? youtubePollError(op.title, op.choices)
        : audienceQuestionError(
            op.type === "poll-create" ? "polls" : "predictions",
            op.title,
            op.type === "poll-create" ? op.choices : op.outcomes,
            op.duration,
          )
      : undefined;
  return (
    <>
      {!accounts.some(
        (account) =>
          account.provider === op.provider && account.status === "connected",
      ) && (
        <Text tone="warning" size="small">
          Connect {providerNames[op.provider]} to run this action.
        </Text>
      )}
      {op.type === "reward-get-info" && op.provider === "twitch" && (
        <>
          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.some(
                (scope) =>
                  scope === "channel:read:redemptions" ||
                  scope === "channel:manage:redemptions",
              ),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant reward read or management
              access.
            </Text>
          )}
        </>
      )}
      {op.type === "prediction-get-active" && (
        <>
          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.some(
                (scope) =>
                  scope === "channel:read:predictions" ||
                  scope === "channel:manage:predictions",
              ),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant prediction read or
              management access.
            </Text>
          )}
        </>
      )}
      {isTwitchChatOperation(op) && (
        <TwitchChatActionEditor
          twitchBot={twitchBot}
          operation={op}
          change={change}
          accounts={accounts}
        />
      )}
      {isUserGroupOperation(op) && (
        <UserGroupEditor
          client={client}
          active={active}
          operation={op}
          change={change}
        />
      )}
      {op.type === "random-users-get" && op.provider === "kick" && (
        <KickRandomUsersEditor
          client={client}
          active={active}
          operation={op}
          change={change}
        />
      )}
      {op.provider === "twitch" &&
        (op.type === "random-users-get" || op.type === "present-user-get") && (
          <TwitchUsersEditor
            client={client}
            active={active}
            operation={op}
            change={change}
            accounts={accounts}
          />
        )}
      {(op.type === "guest-star-session-create" ||
        op.type === "guest-star-session-end" ||
        op.type === "guest-star-invite-send" ||
        op.type === "guest-star-invite-delete" ||
        op.type === "guest-star-slot-delete" ||
        op.type === "guest-star-slot-update" ||
        op.type === "guest-star-slot-settings-update" ||
        op.type === "guest-star-settings-update" ||
        op.type === "guest-star-settings-get" ||
        op.type === "guest-star-session-get" ||
        op.type === "guest-star-invites-get" ||
        op.type === "guest-star-slot-assign") && (
        <GuestStarActionEditor
          operation={op}
          change={change}
          accounts={accounts}
        />
      )}
      {(op.type === "actor-control" || op.type === "actor-get") && (
        <Field
          label="Acting account"
          layout="row"
          xstyle={automationForm.field}
        >
          <Select
            value={op.role}
            options={choices(["broadcaster", "bot"])}
            onValueChange={(role) => {
              if (role !== "bot" && role !== "broadcaster") return;
              if (op.type === "actor-get") change({ ...op, role });
              else
                change({
                  ...op,
                  role,
                  actorId: role === "bot" ? "" : op.accountId,
                });
            }}
          />
        </Field>
      )}
      {op.type === "actor-control" && (
        <ActorActionFields
          key={op.provider}
          op={op}
          accounts={accounts}
          change={change}
        />
      )}
      {op.type === "viewer-resolve" && (
        <>
          <ProviderAccountField
            provider={op.provider}
            accounts={accounts}
            label="Expected channel ID"
            accountId={op.accountId}
            change={(accountId) => change({ ...op, accountId })}
          />
          <Field label="Look up by" layout="row" xstyle={automationForm.field}>
            <Select
              value={op.lookup}
              options={[
                { value: "id", label: "Stable user ID" },
                ...(op.provider === "youtube"
                  ? [
                      { value: "handle", label: "Handle" },
                      { value: "username", label: "Legacy username" },
                    ]
                  : [{ value: "login", label: "Login" }]),
              ]}
              onValueChange={(lookup) => {
                if (op.provider === "youtube") {
                  if (
                    lookup === "id" ||
                    lookup === "handle" ||
                    lookup === "username"
                  )
                    change({ ...op, lookup });
                } else if (lookup === "login" || lookup === "id")
                  change({ ...op, lookup });
              }}
            />
          </Field>
          <TemplateField
            label="Viewer"
            value={op.value}
            change={(value) => change({ ...op, value })}
          />
          <Text size="small" tone="muted">
            Use userId for a single viewer or userIds for a selected viewer
            list. A missing or ambiguous match stops the lookup.
          </Text>
        </>
      )}
      {op.type === "user-info-get" && (
        <UserInfoEditor key={op.provider} operation={op} change={change} />
      )}
      {op.type === "youtube-broadcast-update" && (
        <>
          <ProviderAccountField
            provider={op.provider}
            accounts={accounts}
            label="Expected channel ID"
            accountId={op.accountId}
            change={(accountId) => change({ ...op, accountId })}
          />
          <YoutubeBroadcastEditor operation={op} change={change} />
        </>
      )}
      {op.type === "twitch-roster-list" && (
        <Field label="Roster" layout="row" xstyle={automationForm.field}>
          <Select
            value={op.role}
            options={[
              { value: "moderator", label: "Moderators" },
              { value: "vip", label: "VIPs" },
            ]}
            onValueChange={(role) => {
              if (role === "moderator" || role === "vip")
                change({ ...op, role, cursor: "" });
            }}
          />
        </Field>
      )}
      {(op.type === "twitch-roster-list" ||
        op.type === "reward-list" ||
        op.type === "youtube-broadcasts-list") && (
        <>
          <ProviderAccountField
            provider={op.provider}
            accounts={accounts}
            label="Expected broadcaster ID"
            accountId={op.accountId}
            change={(accountId) => change({ ...op, accountId, cursor: "" })}
          />
          <TemplateField
            label="Page cursor"
            value={op.cursor ?? ""}
            change={(cursor) => change({ ...op, cursor })}
          />
          <Text size="small" tone="muted">
            Leave the cursor blank for the first page. Pass nextCursor to read
            another page within two minutes.
          </Text>
        </>
      )}
      {op.type === "team-info-get" && (
        <TeamInfoEditor operation={op} change={change} />
      )}
      {op.type === "follow-age-get" && (
        <FollowAgeEditor operation={op} change={change} accounts={accounts} />
      )}
      {op.type === "chat-clear" && (
        <>
          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("moderator:manage:chat_messages"),
          ) && (
            <Text size="small" tone="warning">
              Reconnect Twitch in Connections to grant chat message management
              access.
            </Text>
          )}
        </>
      )}
      {isTwitchTagsOperation(op) && (
        <TwitchTagsEditor operation={op} change={change} accounts={accounts} />
      )}
      {op.type === "stream-marker-create" && (
        <>
          <Field
            label="Marker description"
            layout="row"
            xstyle={automationForm.field}
          >
            <TemplateInput
              label="Marker description"
              multiline
              value={op.description}
              onChange={(description) => change({ ...op, description })}
            />
          </Field>

          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("channel:manage:broadcast"),
          ) && (
            <Text size="small" tone="warning">
              Reconnect Twitch in Connections to grant broadcast management
              access.
            </Text>
          )}
        </>
      )}
      {op.type === "branded-content" && (
        <>
          <Field
            label="Branded content"
            layout="row"
            xstyle={automationForm.field}
          >
            <Select
              value={op.state}
              options={choices(["enabled", "disabled", "toggle"])}
              onValueChange={(state) =>
                change({ ...op, state: state as typeof op.state })
              }
            />
          </Field>

          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("channel:manage:broadcast"),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant broadcast management
              access.
            </Text>
          )}
        </>
      )}
      {(op.type === "sub-counter-get" || op.type === "sub-counter-set") && (
        <TwitchSubCounterActionEditor operation={op} change={change} />
      )}
      {op.type === "subscriber-count-get" && (
        <>
          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("channel:read:subscriptions"),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant subscription read access.
            </Text>
          )}
        </>
      )}

      {op.type === "latest-follower-get" && (
        <>
          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("moderator:read:followers"),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant follower read access.
            </Text>
          )}
        </>
      )}

      {op.type === "charity-get-active" && (
        <>
          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("channel:read:charity"),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant charity read access.
            </Text>
          )}
        </>
      )}
      {op.type === "poll-get-active" && (
        <>
          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.some(
                (scope) =>
                  scope === "channel:read:polls" ||
                  scope === "channel:manage:polls",
              ),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant poll read or management
              access.
            </Text>
          )}
        </>
      )}
      {(op.type === "shield-mode-get" || op.type === "shield-mode-update") && (
        <>
          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !(
                account.scopes.includes("moderator:manage:shield_mode") ||
                (op.type === "shield-mode-get" &&
                  account.scopes.includes("moderator:read:shield_mode"))
              ),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant Shield Mode access.
            </Text>
          )}
        </>
      )}
      {op.type === "shield-mode-update" && (
        <Field layout="row" xstyle={automationForm.field} label="Shield Mode">
          <Select
            aria-label="Shield Mode"
            value={op.mode}
            options={[
              { value: "on", label: "Enabled" },
              { value: "off", label: "Disabled" },
              { value: "toggle", label: "Toggle" },
            ]}
            onValueChange={(mode) =>
              change({ ...op, mode: mode as typeof op.mode })
            }
          />
        </Field>
      )}
      {op.type === "warn" && (
        <>
          <TemplateField
            label="User login"
            value={op.userLogin}
            change={(userLogin) => change({ ...op, userLogin })}
          />
          <TemplateField
            label="Reason"
            value={op.reason}
            change={(reason) => change({ ...op, reason })}
          />

          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("moderator:manage:warnings"),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant warning access.
            </Text>
          )}
        </>
      )}
      {(op.type === "raid-start" || op.type === "raid-cancel") && (
        <>
          {op.type === "raid-start" && (
            <UserInfoEditor key={op.type} operation={op} change={change} />
          )}

          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("channel:manage:raids"),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant raid management access.
            </Text>
          )}
        </>
      )}
      {op.type === "shoutout" && (
        <>
          <UserInfoEditor key={op.type} operation={op} change={change} />

          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("moderator:manage:shoutouts"),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant shoutout access.
            </Text>
          )}
        </>
      )}

      {(
        [
          "ad-schedule",
          "preroll-free-time",
          "commercial",
          "ad-snooze",
        ] as string[]
      ).includes(op.type) &&
        accounts.some(
          (account) =>
            account.provider === "twitch" &&
            account.status === "connected" &&
            !account.scopes.includes(
              op.type === "commercial"
                ? "channel:edit:commercial"
                : op.type === "ad-snooze"
                  ? "channel:manage:ads"
                  : "channel:read:ads",
            ),
        ) && (
          <Text tone="warning" size="small">
            Reconnect Twitch in Connections to grant access to this ad action.
          </Text>
        )}
      {op.type === "commercial" && (
        <Field layout="row" xstyle={automationForm.field} label="Ad duration">
          <Select
            aria-label="Ad duration"
            value={String(op.duration)}
            options={[30, 60, 90, 120, 150, 180].map((value) => ({
              value: String(value),
              label: `${value} seconds`,
            }))}
            onValueChange={(value) =>
              change({ ...op, duration: Number(value) as typeof op.duration })
            }
          />
        </Field>
      )}
      {(op.type === "title" || op.type === "title-description") && (
        <TemplateField
          key={op.provider}
          label="Stream title"
          error={
            op.provider === "twitch" && !op.text.includes("{{")
              ? twitchTitleError(op.text)
              : undefined
          }
          value={op.text}
          change={(text) => change({ ...op, text })}
        />
      )}

      {op.type === "title" &&
        op.provider === "twitch" &&
        accounts.some(
          (account) =>
            account.provider === "twitch" &&
            account.status === "connected" &&
            !account.scopes.includes("channel:manage:broadcast"),
        ) && (
          <Text size="small" tone="warning">
            Reconnect Twitch in Connections to grant broadcast management
            access.
          </Text>
        )}

      {op.type === "title" &&
        op.provider === "kick" &&
        accounts.some(
          (account) =>
            account.provider === "kick" &&
            account.status === "connected" &&
            !account.scopes.includes("channel:write"),
        ) && (
          <Text size="small" tone="warning">
            Reconnect Kick in Connections to grant channel:write.
          </Text>
        )}
      {(op.type === "description" || op.type === "title-description") && (
        <>
          <Field label="Description">
            <TemplateInput
              label="Description"
              maxLength={5000}
              multiline
              value={op.description}
              onChange={(description) => change({ ...op, description })}
            />
          </Field>

          {!op.description.includes("{{") &&
            youtubeMetadataError({ description: op.description }) && (
              <Text size="small" tone="warning">
                {youtubeMetadataError({ description: op.description })}
              </Text>
            )}
        </>
      )}
      {(op.type === "twitch-videos-get" ||
        op.type === "twitch-ban-status-get") && (
        <TemplateField
          label="Twitch user ID"
          value={op.userId}
          change={(userId) => change({ ...op, userId })}
        />
      )}
      {(op.type === "twitch-followers-get" ||
        op.type === "twitch-ban-status-get" ||
        op.type === "twitch-blocked-terms-get") && (
        <TemplateField
          label="Expected broadcaster ID"
          value={op.accountId}
          change={(accountId) => change({ ...op, accountId })}
        />
      )}
      {(op.type === "twitch-chat-settings-get" ||
        op.type === "twitch-channel-get") && (
        <TemplateField
          label="Broadcaster ID"
          value={op.broadcasterId}
          change={(broadcasterId) => change({ ...op, broadcasterId })}
        />
      )}
      {op.type === "twitch-videos-get" && (
        <>
          <Field layout="row" xstyle={automationForm.field} label="Video type">
            <Select
              value={op.kind}
              options={["all", "archive", "highlight", "upload"].map(
                (value) => ({ value, label: value }),
              )}
              onValueChange={(kind) =>
                change({ ...op, kind: kind as typeof op.kind })
              }
            />
          </Field>
          <Field layout="row" xstyle={automationForm.field} label="Sort">
            <Select
              value={op.sort}
              options={["time", "trending", "views"].map((value) => ({
                value,
                label: value,
              }))}
              onValueChange={(sort) =>
                change({ ...op, sort: sort as typeof op.sort })
              }
            />
          </Field>
          <Field layout="row" xstyle={automationForm.field} label="Period">
            <Select
              value={op.period}
              options={["all", "day", "week", "month"].map((value) => ({
                value,
                label: value,
              }))}
              onValueChange={(period) =>
                change({ ...op, period: period as typeof op.period })
              }
            />
          </Field>
        </>
      )}
      {(op.type === "twitch-videos-get" ||
        op.type === "twitch-followers-get" ||
        op.type === "twitch-blocked-terms-get" ||
        op.type === "followed-streams-get") && (
        <TemplateField
          label="Page cursor"
          value={op.cursor}
          change={(cursor) => change({ ...op, cursor })}
        />
      )}
      {op.type.startsWith("power-up-") &&
        "accountId" in op &&
        op.accountId !== undefined && (
          <ProviderAccountField
            provider={op.provider}
            accounts={accounts}
            accountId={op.accountId}
            change={(accountId) => change({ ...op, accountId })}
          />
        )}
      {(op.type === "twitch-automod-decide" ||
        op.type === "twitch-whisper-send" ||
        op.type === "twitch-blocked-term-add" ||
        op.type === "twitch-blocked-term-remove") && (
        <TemplateField
          label="Expected broadcaster ID"
          value={op.accountId}
          change={(accountId) => change({ ...op, accountId })}
        />
      )}
      {op.type === "twitch-automod-decide" && (
        <>
          <TemplateField
            label="Held message ID"
            value={op.messageId}
            change={(messageId) => change({ ...op, messageId })}
          />
          <Field layout="row" xstyle={automationForm.field} label="Decision">
            <Select
              value={op.decision}
              options={[
                { value: "allow", label: "Allow" },
                { value: "deny", label: "Deny" },
              ]}
              onValueChange={(decision) =>
                change({ ...op, decision: decision as typeof op.decision })
              }
            />
          </Field>
        </>
      )}
      {op.type === "twitch-whisper-send" && (
        <TemplateField
          label="Recipient user ID"
          value={op.userId}
          change={(userId) => change({ ...op, userId })}
        />
      )}
      {(op.type === "twitch-whisper-send" ||
        op.type === "twitch-blocked-term-add") && (
        <TemplateField
          label={
            op.type === "twitch-whisper-send"
              ? "Private message"
              : "Blocked term"
          }
          value={op.text}
          change={(text) => change({ ...op, text })}
        />
      )}
      {op.type === "twitch-blocked-term-remove" && (
        <TemplateField
          label="Blocked term ID"
          value={op.termId}
          change={(termId) => change({ ...op, termId })}
        />
      )}
      {op.type === "twitch-streams-get" && (
        <StreamLookupEditor operation={op} change={change} />
      )}
      {op.type === "twitch-category-get" && (
        <CategoryLookupEditor operation={op} change={change} />
      )}
      {op.type === "category" && op.provider !== "youtube" && (
        <ChannelCategoryEditor
          key={op.provider}
          operation={op}
          change={change}
          client={client}
          accounts={accounts}
          active={active}
        />
      )}
      {op.type === "category" && op.provider === "youtube" && (
        <TemplateField
          label="Category ID"

          value={op.categoryId}
          change={(categoryId) => change({ ...op, categoryId })}
        />
      )}
      {op.type === "role-update" && (
        <>
          <Field layout="row" xstyle={automationForm.field} label="Role">
            <Select
              value={op.role}
              options={[
                { value: "moderator", label: "Moderator" },
                { value: "vip", label: "VIP" },
              ]}
              onValueChange={(role) =>
                change({ ...op, role: role as typeof op.role })
              }
            />
          </Field>
          <Field layout="row" xstyle={automationForm.field} label="Role action">
            <Select
              value={op.action}
              options={choices(["add", "remove"])}
              onValueChange={(action) =>
                change({ ...op, action: action as typeof op.action })
              }
            />
          </Field>
          <Field layout="row" xstyle={automationForm.field} label="Target">
            <Select
              value={op.userLogin === undefined ? "id" : "login"}
              options={[
                { value: "id", label: "Viewer ID" },
                { value: "login", label: "User login" },
              ]}
              onValueChange={(value) => {
                const { userId: _id, userLogin: _login, ...rest } = op;
                change(
                  value === "login"
                    ? { ...rest, userLogin: "" }
                    : { ...rest, userId: "" },
                );
              }}
            />
          </Field>
          {op.userLogin !== undefined ? (
            <TemplateField
              label="User login"
              value={op.userLogin}
              change={(userLogin) => change({ ...op, userLogin })}
            />
          ) : (
            <TemplateField
              label="Viewer ID"
              value={op.userId ?? ""}
              change={(userId) => change({ ...op, userId })}
            />
          )}

          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes(
                op.role === "moderator"
                  ? "channel:manage:moderators"
                  : "channel:manage:vips",
              ),
          ) && (
            <Text size="small" tone="warning">
              Reconnect Twitch in Connections to grant{" "}
              {op.role === "moderator" ? "moderator" : "VIP"} management access.
            </Text>
          )}
        </>
      )}
      {op.type === "suspicious-status" && (
        <>
          <Field layout="row" xstyle={automationForm.field} label="Status">
            <Select
              value={op.status}
              options={[
                { value: "monitored", label: "Monitored" },
                { value: "restricted", label: "Restricted" },
                { value: "none", label: "No status" },
              ]}
              onValueChange={(status) =>
                change({ ...op, status: status as typeof op.status })
              }
            />
          </Field>
          <Field layout="row" xstyle={automationForm.field} label="Target">
            <Select
              value={op.userLogin === undefined ? "id" : "login"}
              options={[
                { value: "id", label: "Viewer ID" },
                { value: "login", label: "User login" },
              ]}
              onValueChange={(value) => {
                const { userId: _id, userLogin: _login, ...rest } = op;
                change(
                  value === "login"
                    ? { ...rest, userLogin: "" }
                    : { ...rest, userId: "" },
                );
              }}
            />
          </Field>
          {op.userLogin !== undefined ? (
            <TemplateField
              label="User login"
              value={op.userLogin}
              change={(userLogin) => change({ ...op, userLogin })}
            />
          ) : (
            <TemplateField
              label="Viewer ID"
              value={op.userId ?? ""}
              change={(userId) => change({ ...op, userId })}
            />
          )}

          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("moderator:manage:suspicious_users"),
          ) && (
            <Text size="small" tone="warning">
              Reconnect Twitch in Connections to grant suspicious user
              management access.
            </Text>
          )}
        </>
      )}
      {op.type === "moderate" &&
        (op.provider === "kick" ? (
          <KickBanEditor operation={op} change={change} accounts={accounts} />
        ) : (
          <>
            {op.provider === "youtube" && (
              <>
                <Field
                  layout="row"
                  xstyle={automationForm.field}
                  label="Viewer lookup"
                >
                  <Select
                    value={
                      op.userLogin === undefined
                        ? "id"
                        : (op.lookup ?? "handle")
                    }
                    options={[
                      { value: "id", label: "Channel ID" },
                      { value: "handle", label: "Handle" },
                      { value: "username", label: "Legacy username" },
                    ]}
                    onValueChange={(value) => {
                      const {
                        userId: _id,
                        userLogin: _login,
                        lookup: _lookup,
                        ...rest
                      } = op;
                      change(
                        value === "id"
                          ? { ...rest, userId: "" }
                          : {
                              ...rest,
                              userLogin: "",
                              lookup: value as "handle" | "username",
                            },
                      );
                    }}
                  />
                </Field>
                <Field
                  layout="row"
                  xstyle={automationForm.field}
                  label="Broadcasts"
                >
                  <Select
                    value={op.broadcast?.type ?? "selected"}
                    options={[
                      { value: "selected", label: "Latest monitored" },
                      { value: "all", label: "All active broadcasts" },
                      { value: "broadcast", label: "Broadcast ID" },
                    ]}
                    onValueChange={(value) =>
                      change({
                        ...op,
                        broadcast:
                          value === "broadcast"
                            ? {
                                type: "broadcast",
                                broadcastId: "",
                              }
                            : { type: value as "selected" | "all" },
                      })
                    }
                  />
                </Field>
                {op.broadcast?.type === "broadcast" && (
                  <TemplateField
                    label="Broadcast ID"
                    value={op.broadcast.broadcastId}
                    change={(broadcastId) =>
                      change({
                        ...op,
                        broadcast: { type: "broadcast", broadcastId },
                      })
                    }
                  />
                )}
              </>
            )}
            {op.provider === "twitch" && (
              <Field layout="row" xstyle={automationForm.field} label="Target">
                <Select
                  value={op.userLogin === undefined ? "id" : "login"}
                  options={[
                    { value: "id", label: "Viewer ID" },
                    { value: "login", label: "User login" },
                  ]}
                  onValueChange={(value) => {
                    const { userId: _id, userLogin: _login, ...rest } = op;
                    change(
                      value === "login"
                        ? { ...rest, userLogin: "" }
                        : { ...rest, userId: "" },
                    );
                  }}
                />
              </Field>
            )}
            {op.userLogin !== undefined ? (
              <TemplateField
                label="User login"
                value={op.userLogin}
                change={(userLogin) => change({ ...op, userLogin })}
              />
            ) : (
              <TemplateField
                label="Viewer ID"
                value={op.userId ?? ""}
                change={(userId) => change({ ...op, userId })}
              />
            )}
            <Field
              layout="row"
              xstyle={automationForm.field}
              label="Moderation action"
            >
              <Select
                value={op.action}
                options={choices(
                  op.provider === "twitch"
                    ? ["timeout", "ban", "unban", "untimeout"]
                    : ["timeout", "ban"],
                )}
                onValueChange={(action) => {
                  if (op.provider === "twitch")
                    change({
                      ...op,
                      action: action as typeof op.action,
                      ...(action === "timeout"
                        ? { duration: op.duration ?? 600 }
                        : {}),
                    });
                  else
                    change({
                      ...op,
                      action: action as typeof op.action,
                      ...(action === "timeout"
                        ? { duration: op.duration ?? 600 }
                        : {}),
                    });
                }}
              />
            </Field>
            {op.action === "timeout" && (
              <NumberField
                xstyle={automationForm.number}
                label="Timeout"
                unit="seconds"
                min={op.provider === "twitch" ? 0 : 1}
                max={
                  op.provider === "youtube" ? Number.MAX_SAFE_INTEGER : 1209600
                }
                step={1}
                value={op.duration ?? 600}
                change={(duration) => change({ ...op, duration })}
              />
            )}
            {op.provider === "twitch" && op.action === "timeout" && (
              <>
                <CheckboxField
                  label="Restore moderator"
                  checked={op.restoreModerator ?? false}
                  onCheckedChange={(restoreModerator) =>
                    change({ ...op, restoreModerator })
                  }
                />
              </>
            )}
            {op.provider !== "youtube" &&
              (op.action === "ban" || op.action === "timeout") && (
                <TemplateField
                  label="Reason"
                  value={op.reason ?? ""}
                  change={(reason) => change({ ...op, reason })}
                />
              )}

            {op.provider === "twitch" &&
              accounts.some(
                (account) =>
                  account.provider === "twitch" &&
                  account.status === "connected" &&
                  (!account.scopes.includes("moderator:manage:banned_users") ||
                    (op.restoreModerator === true &&
                      !account.scopes.includes("channel:manage:moderators"))),
              ) && (
                <Text tone="warning" size="small">
                  Reconnect Twitch in Connections to grant ban, timeout and any
                  required moderator management access.
                </Text>
              )}
          </>
        ))}
      {op.type === "chat-mode" && (
        <>
          <Field layout="row" xstyle={automationForm.field} label="Chat mode">
            <Select
              value={op.mode}
              options={choices(["slow", "followers", "subscribers", "emotes"])}
              onValueChange={(mode) =>
                change({
                  ...op,
                  mode: mode as typeof op.mode,
                  duration: undefined,
                })
              }
            />
          </Field>
          <CheckboxField
            label="Enabled"
            checked={op.enabled}
            onCheckedChange={(enabled) => change({ ...op, enabled })}
          />
          {(op.mode === "slow" || op.mode === "followers") &&
            (op.enabled || !!twitchChatModeDurationError(op)) && (
              <Field
                layout="row"
                xstyle={automationForm.field}
                label={
                  op.mode === "slow"
                    ? "Duration (seconds)"
                    : "Duration (minutes)"
                }
              >
                <Input
                  aria-label="Chat mode duration"
                  maxLength={100}
                  inputMode="numeric"
                  value={op.duration ?? ""}
                  placeholder={
                    op.mode === "slow"
                      ? "Default: 10 seconds"
                      : "Default: 0 minutes"
                  }
                  onChange={(event) => {
                    const raw = event.target.value;
                    const value =
                      raw === ""
                        ? undefined
                        : /^\d+$/.test(raw)
                          ? Number(raw)
                          : raw;
                    change({ ...op, duration: value });
                  }}
                />
              </Field>
            )}
          {twitchChatModeDurationError(op) && (
            <Text tone="warning" size="small">
              {twitchChatModeDurationError(op)}
            </Text>
          )}

          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("moderator:manage:chat_settings"),
          ) && (
            <Text tone="warning" size="small">
              Update Twitch permissions in Connections to manage chat settings.
            </Text>
          )}
        </>
      )}
      {(op.type === "reward-create" ||
        op.type === "reward-update" ||
        (op.type === "reward-redemption" && op.provider === "kick")) && (
        <Text
          size="small"
          tone="warning"
          title="Only the application that created a reward can manage it"
        >
          Only rewards created by this app can be edited or refunded.{" "}
          {op.provider === "kick"
            ? "Enable Channel Points in Kick; up to 50 rewards and 50-character titles."
            : "Twitch Channel Points eligibility applies; titles up to 45 characters."}
        </Text>
      )}
      {(op.type === "reward-update-details" ||
        (op.type === "reward-configure" && op.provider === "kick") ||
        op.type === "reward-title" ||
        op.type === "reward-prompt" ||
        op.type === "reward-cost" ||
        op.type === "reward-color" ||
        isTwitchRewardLimitOperation(op) ||
        op.type === "reward-enabled" ||
        op.type === "reward-paused" ||
        op.type === "reward-get-info" ||
        op.type === "reward-update" ||
        op.type === "reward-redemption") && (
        <AudienceResourceField
          resource={resources}
          manageableOnly={op.type !== "reward-get-info"}
          label="Reward"
          value={op.rewardId}
          onChange={(rewardId) =>
            change(
              op.type === "reward-redemption"
                ? { ...op, rewardId, redemptionId: "" }
                : { ...op, rewardId },
            )
          }
          onReward={(reward) =>
            change(
              op.type === "reward-update"
                ? {
                    ...op,
                    rewardId: reward.id,
                    title: reward.title,
                    cost: reward.cost,
                    prompt: reward.prompt,
                    enabled: reward.enabled,
                    paused: reward.paused,
                  }
                : op.type === "reward-redemption"
                  ? { ...op, rewardId: reward.id, redemptionId: "" }
                  : { ...op, rewardId: reward.id },
            )
          }
        />
      )}
      {op.type === "reward-cooldown" && (
        <RewardCooldownEditor
          client={client}
          active={active}
          accounts={accounts}
          resource={resources}
          operation={op}
          change={change}
        />
      )}
      {op.type === "reward-cost" && (
        <>
          <Field label="Operator" layout="row" xstyle={automationForm.field}>
            <Select
              value={op.operator}
              options={[
                { value: "set", label: "Set" },
                { value: "add", label: "Add" },
                { value: "subtract", label: "Subtract" },
                { value: "multiply", label: "Multiply" },
                { value: "divide", label: "Divide" },
              ]}
              onValueChange={(operator) =>
                change({
                  ...op,
                  operator: operator as TwitchRewardCostOperator,
                })
              }
            />
          </Field>
          <TemplateField
            label="Cost"
            value={String(op.cost)}
            change={(value) => {
              let cost: number | string = value;
              try {
                cost = parseWholeDecimal(value, "Cost");
              } catch {
                /* Preserve unfinished input. */
              }
              change({ ...op, cost });
            }}
          />
          {twitchRewardCostError(op.cost, op.operator) && (
            <Text tone="warning" size="small">
              {twitchRewardCostError(op.cost, op.operator)}
            </Text>
          )}

          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("channel:manage:redemptions"),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant reward management access.
            </Text>
          )}
        </>
      )}
      {(op.type === "power-up-create" ||
        op.type === "power-up-list" ||
        op.type === "power-up-update" ||
        op.type === "power-up-enabled" ||
        op.type === "power-up-paused") && (
        <PowerUpEditor
          key={op.type}
          client={client}
          active={active}
          accounts={accounts}
          operation={op}
          change={change}
        />
      )}
      {(op.type === "reward-counter-get" ||
        op.type === "reward-viewers-list" ||
        op.type === "reward-viewer-reset") && (
        <RewardViewerEditor
          client={client}
          active={active}
          accounts={accounts}
          operation={op}
          change={change}
        />
      )}
      {(op.type === "power-up-counter-reset" ||
        op.type === "power-up-user-counters-reset" ||
        op.type === "reward-counter-reset" ||
        op.type === "reward-user-counters-reset") && (
        <RewardCounterResetEditor
          client={client}
          active={active}
          accounts={accounts}
          operation={op}
          change={(id) =>
            change(
              "powerUpId" in op
                ? { ...op, powerUpId: id }
                : { ...op, rewardId: id },
            )
          }
        />
      )}
      {op.type === "reward-configure" && op.provider === "kick" && (
        <KickRewardEditor operation={op} change={change} />
      )}
      {(op.type === "reward-configure" || op.type === "reward-get-info") &&
        op.provider === "kick" && (
          <>
            {accounts.some(
              (account) =>
                account.provider === "kick" &&
                account.status === "connected" &&
                !account.scopes.includes("channel:rewards:write") &&
                (op.type === "reward-configure" ||
                  !account.scopes.includes("channel:rewards:read")),
            ) && (
              <Text tone="warning" size="small">
                Reconnect Kick in Connections to grant{" "}
                {op.type === "reward-configure"
                  ? "channel:rewards:write"
                  : "channel:rewards:read or channel:rewards:write"}
                .
              </Text>
            )}
          </>
        )}
      {op.type === "reward-configure" && op.provider === "twitch" && (
        <RewardConfigureEditor
          key={JSON.stringify(
            accounts
              .filter((a) => a.provider === "twitch")
              .map((a) => [a.accountId, a.status, a.connectedAt, a.scopes]),
          )}
          client={client}
          active={active}
          accounts={accounts}
          operation={op}
          change={change}
        />
      )}
      {(op.type === "power-up-group-enabled" ||
        op.type === "power-up-group-paused" ||
        op.type === "reward-group-enabled" ||
        op.type === "reward-group-paused") && (
        <RewardGroupEditor
          key={`${op.type}:${op.provider}`}
          client={client}
          active={active}
          accounts={accounts}
          operation={op}
          change={change}
        />
      )}
      {op.type === "reward-update-details" && (
        <RewardUpdateEditor
          client={client}
          active={active}
          accounts={accounts}
          operation={op}
          change={change}
        />
      )}
      {(op.type === "reward-delete" || op.type === "reward-duplicate") && (
        <RewardManagementEditor
          client={client}
          active={active}
          accounts={accounts}
          operation={op}
          change={change}
        />
      )}
      {op.type === "reward-create" && op.provider === "twitch" && (
        <RewardCreateSettingsEditor operation={op} change={change} />
      )}
      {(op.type === "reward-title" || op.type === "reward-prompt") && (
        <RewardTextEditor
          accounts={accounts}
          key={op.type}
          client={client}
          active={active}
          operation={op}
          change={change}
        />
      )}
      {op.type === "reward-color" && (
        <>
          <RewardColorEditor
            color={op.color}
            change={(color) => change({ ...op, color })}
          />
          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("channel:manage:redemptions"),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant reward management access.
            </Text>
          )}
        </>
      )}
      {isTwitchRewardLimitOperation(op) && (
        <>
          <Field label="Mode" layout="row" xstyle={automationForm.field}>
            <Select
              value={op.mode}
              options={[
                { value: "set", label: "Set" },
                { value: "add", label: "Add" },
              ]}
              onValueChange={(mode) =>
                change({ ...op, mode: mode as "set" | "add" })
              }
            />
          </Field>
          <TemplateField
            label="Redeems"
            value={String(op.redeems)}
            change={(value) => {
              let redeems: number | string = value;
              try {
                redeems = parseWholeDecimal(value, "Redeems");
              } catch {
                /* Keep unfinished input for correction. */
              }
              change({ ...op, redeems });
            }}
          />
          {twitchRewardRedeemsError(op.redeems, op.mode) && (
            <Text tone="warning" size="small">
              {twitchRewardRedeemsError(op.redeems, op.mode)}
            </Text>
          )}

          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("channel:manage:redemptions"),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant reward management access.
            </Text>
          )}
        </>
      )}
      {(op.type === "reward-enabled" || op.type === "reward-paused") && (
        <>
          <Field layout="row" xstyle={automationForm.field} label="State">
            {op.type === "reward-enabled" ? (
              <Select
                value={op.state}
                options={[
                  { value: "enabled", label: "Enabled" },
                  { value: "disabled", label: "Disabled" },
                  { value: "toggle", label: "Toggle" },
                ]}
                onValueChange={(state) =>
                  change({ ...op, state: state as typeof op.state })
                }
              />
            ) : (
              <Select
                value={op.state}
                options={[
                  { value: "paused", label: "Paused" },
                  { value: "unpaused", label: "Unpaused" },
                  { value: "toggle", label: "Toggle" },
                ]}
                onValueChange={(state) =>
                  change({ ...op, state: state as typeof op.state })
                }
              />
            )}
          </Field>

          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("channel:manage:redemptions"),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant reward management access.
            </Text>
          )}
        </>
      )}
      {(op.type === "reward-create" || op.type === "reward-update") && (
        <>
          <TemplateField
            label="Reward title"
            value={op.title}
            change={(title) => change({ ...op, title })}
          />
          <NumberField
            xstyle={automationForm.number}
            label="Cost"
            unit="points"
            min={1}
            max={1000000000}
            step={1}
            value={op.cost}
            change={(cost) => change({ ...op, cost })}
          />
          <TemplateField
            label="Prompt"
            value={op.prompt ?? ""}
            change={(prompt) => change({ ...op, prompt })}
          />
          <CheckboxField
            label="Enabled"
            checked={op.enabled}
            onCheckedChange={(enabled) => change({ ...op, enabled })}
          />
          {op.type === "reward-update" && (
            <CheckboxField
              label="Paused"
              checked={op.paused}
              onCheckedChange={(paused) => change({ ...op, paused })}
            />
          )}
        </>
      )}
      {op.type === "reward-redemption" && (
        <>
          {op.provider === "twitch" &&
            accounts.some(
              (account) =>
                account.provider === "twitch" &&
                account.status === "connected" &&
                !account.scopes.includes("channel:manage:redemptions"),
            ) && (
              <Text tone="warning" size="small">
                Reconnect Twitch in Connections to grant reward management
                access.
              </Text>
            )}
          <AudienceResourceField
            resource={redemptions}
            label="Redemption"
            value={op.redemptionId}
            onChange={(redemptionId) => change({ ...op, redemptionId })}
          />
          <Field layout="row" xstyle={automationForm.field} label="Resolution">
            <Select
              value={op.status}
              options={[
                { value: "fulfilled", label: "Fulfill" },
                { value: "canceled", label: "Cancel and refund" },
              ]}
              onValueChange={(status) =>
                change({ ...op, status: status as typeof op.status })
              }
            />
          </Field>
        </>
      )}
      {op.type === "poll-create" && op.provider === "twitch" && (
        <>
          <Field
            layout="row"
            xstyle={automationForm.field}
            label="Channel points per vote"
          >
            <Input
              aria-label="Channel points per vote"
              maxLength={100}
              inputMode="numeric"
              value={op.channelPointsPerVote ?? ""}
              placeholder="0 (disabled)"
              onChange={(event) => {
                const raw = event.target.value;
                const number = Number(raw);
                const value =
                  raw === ""
                    ? undefined
                    : /^[0-9]+$/.test(raw) && Number.isSafeInteger(number)
                      ? number
                      : raw;
                change({ ...op, channelPointsPerVote: value });
              }}
            />
          </Field>

          {twitchPollPointsError(op.channelPointsPerVote) && (
            <Text tone="warning" size="small">
              {twitchPollPointsError(op.channelPointsPerVote)}
            </Text>
          )}
          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("channel:manage:polls"),
          ) && (
            <Text tone="warning" size="small">
              Reconnect Twitch in Connections to grant poll management access.
            </Text>
          )}
        </>
      )}
      {op.type === "prediction-create" && (
        <>
          {accounts.some(
            (account) =>
              account.provider === "twitch" &&
              account.status === "connected" &&
              !account.scopes.includes("channel:manage:predictions"),
          ) && (
            <Text size="small" tone="warning">
              Reconnect Twitch in Connections to grant prediction management
              access.
            </Text>
          )}
        </>
      )}
      {(op.type === "poll-create" || op.type === "prediction-create") && (
        <>
          {questionError && (
            <Text as="output" size="small" tone="warning">
              {questionError}
            </Text>
          )}
          <TemplateField
            label="Question"
            value={op.title}
            change={(title) => change({ ...op, title })}
          />
          {(op.type === "poll-create" ? op.choices : op.outcomes).map(
            (value, index) => (
              <TemplateField
                key={index}
                label={`Choice ${index + 1}`}
                value={value}
                change={(value) => {
                  const values = [
                    ...(op.type === "poll-create" ? op.choices : op.outcomes),
                  ];
                  values[index] = value;
                  change(
                    op.type === "poll-create"
                      ? { ...op, choices: values }
                      : { ...op, outcomes: values },
                  );
                }}
              />
            ),
          )}
          <Button
            size="small"
            variant="quiet"
            disabled={
              op.type === "poll-create"
                ? op.choices.length >=
                  (op.provider === "youtube"
                    ? youtubePollLimits.maxChoices
                    : audienceInteractions.polls.maxChoices)
                : op.outcomes.length >=
                  audienceInteractions.predictions.maxChoices
            }
            onClick={() =>
              change(
                op.type === "poll-create"
                  ? { ...op, choices: [...op.choices, ""] }
                  : { ...op, outcomes: [...op.outcomes, ""] },
              )
            }
          >
            <Plus size={13} />
            Add choice
          </Button>
          <Button
            size="small"
            variant="quiet"
            disabled={
              (op.type === "poll-create"
                ? op.choices.length
                : op.outcomes.length) <=
              audienceInteractions[
                op.type === "poll-create" ? "polls" : "predictions"
              ].minChoices
            }
            onClick={() =>
              change(
                op.type === "poll-create"
                  ? { ...op, choices: op.choices.slice(0, -1) }
                  : { ...op, outcomes: op.outcomes.slice(0, -1) },
              )
            }
          >
            <Minus size={13} />
            Remove last choice
          </Button>
          {op.provider === "twitch" && (
            <NumberField
              xstyle={automationForm.number}
              label="Duration"
              unit="seconds"
              min={
                audienceInteractions[
                  op.type === "poll-create" ? "polls" : "predictions"
                ].minDuration
              }
              max={
                audienceInteractions[
                  op.type === "poll-create" ? "polls" : "predictions"
                ].maxDuration
              }
              step={15}
              value={op.duration}
              change={(duration) => change({ ...op, duration })}
            />
          )}
        </>
      )}
      {(op.type === "poll-end" || op.type === "poll-end-active") && (
        <>
          {op.type === "poll-end" && (
            <AudienceResourceField
              resource={resources}
              label="Poll"
              value={op.pollId}
              onChange={(pollId) => change({ ...op, pollId })}
            />
          )}
          {op.provider === "twitch" && (
            <>
              {accounts.some(
                (account) =>
                  account.provider === "twitch" &&
                  account.status === "connected" &&
                  !account.scopes.includes("channel:manage:polls"),
              ) && (
                <Text tone="warning" size="small">
                  Reconnect Twitch in Connections to grant poll management
                  access.
                </Text>
              )}
            </>
          )}
          {op.provider === "twitch" && (
            <Field label="Finish" layout="row" xstyle={automationForm.field}>
              <Select
                value={op.status}
                options={[
                  { value: "terminated", label: "End voting" },
                  { value: "archived", label: "Archive" },
                ]}
                onValueChange={(status) =>
                  change({ ...op, status: status as "terminated" | "archived" })
                }
              />
            </Field>
          )}
        </>
      )}
      {(op.type === "prediction-resolve-latest" ||
        op.type === "prediction-end-active" ||
        op.type === "prediction-end") &&
        accounts.some(
          (account) =>
            account.provider === "twitch" &&
            account.status === "connected" &&
            !account.scopes.includes("channel:manage:predictions"),
        ) && (
          <Text tone="warning" size="small">
            Reconnect Twitch in Connections to grant prediction management
            access.
          </Text>
        )}
      {op.type === "prediction-resolve-latest" && (
        <>
          <Field label="Winner by" layout="row" xstyle={automationForm.field}>
            <Select
              value={op.winner.type}
              options={[
                { value: "index", label: "Outcome index" },
                { value: "title", label: "Exact title" },
              ]}
              onValueChange={(type) =>
                change({
                  ...op,
                  winner:
                    type === "index"
                      ? { type, index: 0 }
                      : { type: "title", title: "" },
                })
              }
            />
          </Field>
          {op.winner.type === "index" ? (
            <TemplateField
              label="Outcome index"
              value={String(op.winner.index)}
              change={(value) =>
                change({
                  ...op,
                  winner: {
                    type: "index",
                    index: /^[0-9]$/.test(value) ? Number(value) : value,
                  },
                })
              }
            />
          ) : (
            <TemplateField
              label="Outcome title"
              value={op.winner.title}
              change={(title) =>
                change({ ...op, winner: { type: "title", title } })
              }
            />
          )}
        </>
      )}
      {op.type === "prediction-end-active" && (
        <>
          <Field label="Finish" layout="row" xstyle={automationForm.field}>
            <Select
              value={op.status}
              options={[
                { value: "locked", label: "Lock entries" },
                { value: "canceled", label: "Cancel and refund" },
              ]}
              onValueChange={(status) =>
                change({ ...op, status: status as "locked" | "canceled" })
              }
            />
          </Field>
        </>
      )}

      {op.type === "prediction-end" && (
        <>
          <AudienceResourceField
            resource={resources}
            label="Prediction"
            value={op.predictionId}
            onChange={(predictionId) =>
              change({
                ...op,
                predictionId,
                resolution:
                  op.resolution.status === "resolved"
                    ? { status: "resolved", winningOutcomeId: "" }
                    : op.resolution,
              })
            }
          />
          <Field label="Finish" layout="row" xstyle={automationForm.field}>
            <Select
              value={op.resolution.status}
              options={[
                { value: "locked", label: "Lock entries" },
                { value: "resolved", label: "Choose winner" },
                { value: "canceled", label: "Cancel and refund" },
              ]}
              onValueChange={(status) =>
                change({
                  ...op,
                  resolution:
                    status === "resolved"
                      ? { status, winningOutcomeId: "" }
                      : { status: status as "locked" | "canceled" },
                })
              }
            />
          </Field>
          {op.resolution.status === "resolved" && (
            <AudienceResourceField
              resource={resources}
              predictionId={op.predictionId}
              label="Winning outcome"
              value={op.resolution.winningOutcomeId}
              onChange={(winningOutcomeId) =>
                change({
                  ...op,
                  resolution: { status: "resolved", winningOutcomeId },
                })
              }
            />
          )}
        </>
      )}
      {(op.type === "clip-create" || op.type === "clip-download-urls-get") && (
        <TwitchClipsEditor operation={op} change={change} accounts={accounts} />
      )}
    </>
  );
}
