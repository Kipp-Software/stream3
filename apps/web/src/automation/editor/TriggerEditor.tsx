import {
  ObsConnectionSelect,
  triggerConnection,
  useObsResources,
  withTriggerConnection,
} from "../obs/ObsConnectionSelect";
import { ValueTriggerEditor } from "./ValueTriggerEditor";
import { useState, useRef } from "react";
import { YoutubeTimeoutTriggerEditor } from "../youtube/YoutubeTimeoutTriggerEditor";
import { YoutubePresenceTriggerEditor } from "../youtube/YoutubePresenceTriggerEditor";
import { TwitchPresenceTriggerEditor } from "../twitch/TwitchPresenceTriggerEditor";
import { GuestStarTriggerEditor } from "../twitch/GuestStarTriggerEditor";
import { SourceRangeEditor } from "./SourceRangeEditor";
import { CheerRaidTriggerEditor } from "../twitch/CheerRaidTriggerEditor";
import { ChannelLifecycleTriggerEditor } from "../twitch/ChannelLifecycleTriggerEditor";
import { HypeTrainTriggerEditor } from "../twitch/HypeTrainTriggerEditor";
import { NotificationTriggerEditor } from "../twitch/NotificationTriggerEditor";
import { CharityDonationTriggerEditor } from "../twitch/CharityDonationTriggerEditor";
import { RewardTriggerEditor } from "../twitch/RewardTriggerEditor";
import type { Stream3Client } from "@stream3/client";
import { CategorySelect } from "../../live/CategorySelect";
import {
  customFieldKinds,
  type CustomEventDeclaration,
  isTwitchGuestStarEvent,
  isTwitchNotificationEvent,
  isTwitchChannelCoordinationEvent,
  twitchSharedChatEnrichmentScopes,
  isTwitchOperationalEvent,
  kickViewerCountEvent,
  kickChatMessageEvent,
  twitchChatMessageEvent,
  youtubeChatMessageEvent,
  youtubePresenceEvent,
  isYoutubeMembershipEvent,
  isYoutubePollEvent,
  isYoutubeModerationEvent,
  youtubeUserTimedOutEvent,
  youtubePollEvents,
  youtubeNewSponsorEvent,
  youtubeMembershipGiftEvent,
  youtubeGiftMembershipReceivedEvent,
  twitchPresenceEvent,
  kickPresenceEvent,
  kickPresenceMinutes,
  isKickEmoteEvent,
  twitchViewerCountEvent,
  isKickModerationEvent,
  obsProtocolEventNames,
} from "@stream3/contracts";
import { automationForm } from "../form.styles";
import type {
  AutomationDefinition,
  ApiOutput,
  AccountConnection,
} from "@stream3/contracts";
import { SearchPicker } from "../../ui/SearchPicker";
import { Field, Input, Textarea } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { NumberField } from "../../ui/NumberField";
import { CheckboxField } from "../../ui/Checkbox";
import { Button } from "../../ui/Button";
import { Section } from "../../ui/Section";
import { Text } from "../../ui/Text";
type Trigger = AutomationDefinition["triggers"][number];
const options = (values: readonly string[]) =>
  values.map((value) => ({ value, label: value }));
/** Keep separators/caret edits local while the action draft receives parsed IDs.
 * External changes (including undo) replace the text; blur normalizes spacing. */
function ViewerIdsInput({
  value = [],
  change,
}: {
  value?: readonly string[];
  change: (value: string[]) => void;
}) {
  const serialized = JSON.stringify(value);
  const [draft, setDraft] = useState(() => ({
    serialized,
    text: value.join(", "),
  }));
  if (draft.serialized !== serialized)
    setDraft({ serialized, text: value.join(", ") });
  return (
    <Input
      value={draft.text}
      onChange={(event) => {
        const text = event.target.value;
        const ids = text
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean);
        const next = JSON.stringify(ids);
        setDraft({ serialized: next, text });
        if (next !== serialized) change(ids);
      }}
      onBlur={() => setDraft({ serialized, text: value.join(", ") })}
    />
  );
}
export function AutomationTriggerEditor({
  client,
  accounts = [],
  active = true,
  trigger,
  catalog: builtIn,
  change,
}: {
  client?: Stream3Client;
  active?: boolean;
  accounts?: readonly AccountConnection[];
  trigger: Trigger;
  catalog: ApiOutput<"/api/automations/catalog"> | null;
  change: (trigger: Trigger) => void;
}) {
  const connectionId = triggerConnection(trigger);
  const { catalog } = useObsResources({
    client,
    active: active && trigger.type === "obs" && trigger.event === "scene",
    catalog: builtIn,
    connectionId,
  });
  const target = (
    <ObsConnectionSelect
      value={connectionId}
      onChange={(id) => change(withTriggerConnection(trigger, id))}
    />
  );
  switch (trigger.type) {
    case "manual":
      return (
        <>
          <CheckboxField
            label="Test trigger"
            checked={trigger.test === true}
            onCheckedChange={(test) => change({ ...trigger, test })}
          />
        </>
      );
    case "obs":
      return (
        <>
          {target}
          {trigger.event === "scene" && (
            <Field layout="row" xstyle={automationForm.field} label="Scene">
              <Input
                value={trigger.scene ?? ""}
                placeholder="Any scene"
                onChange={(e) => change({ ...trigger, scene: e.target.value })}
              />
            </Field>
          )}
          {trigger.event === "scene" && !!catalog?.obs.scenes.length && (
            <SearchPicker
              label="Choose scene"
              searchLabel="Search scenes"
              options={catalog.obs.scenes.map((name) => ({
                key: name,
                label: name,
              }))}
              fallback="Choose scene from target"
              onSelect={(item) => change({ ...trigger, scene: item.key })}
            />
          )}
        </>
      );
    case "value":
      return <ValueTriggerEditor trigger={trigger} change={change} />;
    case "event":
      return (
        <>
          {trigger.source === "obs" && target}
          <SourceRangeEditor trigger={trigger} change={change} />
          {trigger.source === "core" && trigger.event === "custom" && (
            <NamedListener
              value={trigger.customEvent}
              change={(customEvent) => change({ ...trigger, customEvent })}
            />
          )}
          {[
            twitchChatMessageEvent,
            youtubeChatMessageEvent,
            kickChatMessageEvent,
          ].some((event) => event === trigger.event) && (
            <Section
              title="Sender exclusions"
              open={Boolean(trigger.denyUsers?.length)}
            >
              <Field label="Excluded sender IDs">
                <ViewerIdsInput
                  value={trigger.denyUsers}
                  change={(denyUsers) => change({ ...trigger, denyUsers })}
                />
              </Field>
              <Text size="small" tone="muted">
                Add the stable user IDs of reply accounts and other senders this
                action must ignore. New echoed messages have new message IDs;
                delivery deduplication cannot prevent a reply loop. Excluded
                messages never enter this action.
              </Text>
            </Section>
          )}
          {trigger.source === "obs" && trigger.event === "obs.protocol" && (
            <>
              <Field label="Engine protocol event">
                <SearchPicker
                  label="Engine protocol event"
                  searchLabel="Search engine protocol events"
                  options={obsProtocolEventNames.map((name) => ({
                    key: name,
                    label: name,
                  }))}
                  value={
                    trigger.obsEventName
                      ? {
                          key: trigger.obsEventName,
                          label: trigger.obsEventName,
                        }
                      : undefined
                  }
                  fallback="Choose engine event"
                  onSelect={(entry) =>
                    change({
                      ...trigger,
                      obsEventName:
                        entry.key as (typeof obsProtocolEventNames)[number],
                    })
                  }
                />
              </Field>
            </>
          )}
          {trigger.source === "twitch" &&
            (trigger.event === "cheer" || trigger.event === "raid") && (
              <>
                <CheerRaidTriggerEditor
                  filter={trigger.twitchCheerRaid ?? { kind: trigger.event }}
                  change={(twitchCheerRaid) =>
                    change({ ...trigger, twitchCheerRaid })
                  }
                />
                {!accounts.some(
                  (a) => a.provider === "twitch" && a.status === "connected",
                ) ? (
                  <Text size="small" tone="warning">
                    Connect Twitch in Connections to receive these events.
                  </Text>
                ) : (
                  trigger.event === "cheer" &&
                  !accounts.some(
                    (a) =>
                      a.provider === "twitch" &&
                      a.status === "connected" &&
                      a.scopes.includes("bits:read"),
                  ) && (
                    <Text size="small" tone="warning">
                      Update Twitch permissions in Connections for Bits read
                      access.
                    </Text>
                  )
                )}
              </>
            )}
          {trigger.source === "twitch" &&
            [
              "follow",
              "shoutout",
              "stream_online",
              "stream_offline",
              "channel_update",
              twitchViewerCountEvent,
            ].includes(trigger.event) && (
              <ChannelLifecycleTriggerEditor
                trigger={trigger}
                change={change}
                client={client}
                accounts={accounts}
                active={active}
              />
            )}
          {trigger.source === "twitch" &&
            [
              "follow",
              "shoutout",
              "stream_online",
              "stream_offline",
              "channel_update",
              twitchViewerCountEvent,
            ].includes(trigger.event) &&
            !accounts.some(
              (a) => a.provider === "twitch" && a.status === "connected",
            ) && (
              <Text size="small" tone="warning">
                Connect Twitch in Connections to receive these observations.
              </Text>
            )}
          {trigger.source === "twitch" &&
            ["follow", "shoutout"].includes(trigger.event) &&
            accounts.some(
              (a) =>
                a.provider === "twitch" &&
                a.status === "connected" &&
                !(trigger.event === "follow"
                  ? a.scopes.includes("moderator:read:followers")
                  : a.scopes.some((scope) =>
                      [
                        "moderator:read:shoutouts",
                        "moderator:manage:shoutouts",
                      ].includes(scope),
                    )),
            ) && (
              <Text size="small" tone="warning">
                Update Twitch permissions in Connections for{" "}
                {trigger.event === "follow"
                  ? "follower read"
                  : "Shoutout read or manage"}{" "}
                access.
              </Text>
            )}
          {trigger.source === "twitch" &&
            trigger.event === "hype_train_progress" &&
            trigger.twitchHypeTrain && (
              <HypeTrainTriggerEditor
                filter={trigger.twitchHypeTrain}
                change={(twitchHypeTrain) =>
                  change({ ...trigger, twitchHypeTrain })
                }
              />
            )}

          {trigger.source === "twitch" &&
            isTwitchChannelCoordinationEvent(trigger.event) && (
              <>
                {!trigger.event.startsWith("channel.raid.") &&
                  accounts.some(
                    (account) =>
                      account.provider === "twitch" &&
                      account.status === "connected",
                  ) &&
                  !twitchSharedChatEnrichmentScopes.every((group) =>
                    group.some((scope) =>
                      accounts
                        .find((account) => account.provider === "twitch")
                        ?.scopes.includes(scope),
                    ),
                  ) && (
                    <Text size="small" tone="warning">
                      Update Twitch permissions in Connections for moderator,
                      VIP and subscription reads. Missing access reports a
                      delivery gap; unknown relationships are not treated as
                      false.
                    </Text>
                  )}
              </>
            )}
          {trigger.source === "twitch" &&
            isTwitchNotificationEvent(trigger.event) && (
              <NotificationTriggerEditor
                event={trigger.event}
                account={accounts.find(
                  (account) => account.provider === "twitch",
                )}
                filter={trigger.twitchNotification}
                change={(twitchNotification) =>
                  change({ ...trigger, twitchNotification })
                }
              />
            )}
          {client &&
            trigger.source === "twitch" &&
            trigger.event === "reward" &&
            trigger.twitchReward && (
              <RewardTriggerEditor
                key={JSON.stringify(
                  accounts
                    .filter((account) => account.provider === "twitch")
                    .map((account) => [
                      account.accountId,
                      account.status,
                      account.connectedAt,
                      account.scopes,
                    ]),
                )}
                client={client}
                active={active}
                account={accounts.find(
                  (account) => account.provider === "twitch",
                )}
                filter={trigger.twitchReward}
                change={(twitchReward) => change({ ...trigger, twitchReward })}
              />
            )}
          {trigger.source === "twitch" && trigger.event === "charity" && (
            <CharityDonationTriggerEditor
              filter={trigger.twitchCharity}
              change={(twitchCharity) => change({ ...trigger, twitchCharity })}
            />
          )}

          {trigger.source === "twitch" &&
            isTwitchGuestStarEvent(trigger.event) && (
              <GuestStarTriggerEditor
                event={trigger.event}
                filter={trigger.twitchGuestStar}
                account={accounts.find(
                  (a) =>
                    a.provider === "twitch" &&
                    (!trigger.accountId || a.accountId === trigger.accountId),
                )}
                change={(twitchGuestStar) =>
                  change({ ...trigger, twitchGuestStar })
                }
              />
            )}

          {trigger.source === "twitch" && trigger.event === "power_up" && (
            <>
              {trigger.twitchPowerUp?.event === "builtin" && (
                <Field label="Power-up type">
                  <Select
                    aria-label="Built-in power-up type"
                    value={trigger.twitchPowerUp.type ?? "any"}
                    options={[
                      { value: "any", label: "Any built-in power-up" },
                      { value: "message_effect", label: "Message effect" },
                      { value: "celebration", label: "Celebration" },
                      {
                        value: "gigantify_an_emote",
                        label: "Gigantified emote",
                      },
                    ]}
                    onValueChange={(value) =>
                      change({
                        ...trigger,
                        twitchPowerUp: {
                          event: "builtin",
                          ...(value === "any"
                            ? {}
                            : {
                                type: value as
                                  | "message_effect"
                                  | "celebration"
                                  | "gigantify_an_emote",
                              }),
                        },
                      })
                    }
                  />
                </Field>
              )}
              {accounts.some(
                (account) =>
                  account.provider === "twitch" &&
                  account.status === "connected" &&
                  !account.scopes.includes("bits:read"),
              ) && (
                <Text size="small" tone="warning">
                  Update Twitch permissions in Connections for Bits read access.
                </Text>
              )}
            </>
          )}

          {trigger.source === "youtube" &&
            trigger.event === youtubePresenceEvent && (
              <YoutubePresenceTriggerEditor
                filter={trigger.youtubePresence}
                accounts={accounts}
                change={(youtubePresence) =>
                  change({ ...trigger, youtubePresence })
                }
              />
            )}

          {trigger.source === "youtube" &&
            isYoutubeModerationEvent(trigger.event) && (
              <>
                {trigger.event === youtubeUserTimedOutEvent ? (
                  <YoutubeTimeoutTriggerEditor
                    filter={trigger.youtubeTimeout}
                    change={(youtubeTimeout) =>
                      change({ ...trigger, youtubeTimeout })
                    }
                  />
                ) : null}
              </>
            )}

          {trigger.source === "youtube" &&
            isYoutubePollEvent(trigger.event) && (
              <>{trigger.event === youtubePollEvents.closed ? null : null}</>
            )}
          {trigger.source === "youtube" &&
            isYoutubeMembershipEvent(trigger.event) && (
              <>
                {trigger.event === youtubeNewSponsorEvent
                  ? null
                  : trigger.event === youtubeMembershipGiftEvent
                    ? null
                    : trigger.event === youtubeGiftMembershipReceivedEvent
                      ? null
                      : null}
              </>
            )}

          {trigger.source === "twitch" &&
            trigger.event === twitchPresenceEvent && (
              <TwitchPresenceTriggerEditor
                trigger={trigger}
                change={change}
                accounts={accounts}
              />
            )}
          {trigger.source === "kick" && trigger.event === kickPresenceEvent && (
            <>
              <Field
                layout="row"
                label="Activity window (min)"
                xstyle={automationForm.field}
                error={
                  kickPresenceMinutes(trigger.kickPresence) === undefined
                    ? "Use a whole number from 1 to 1,440."
                    : undefined
                }
              >
                <Input
                  aria-label="Kick presence activity window"
                  maxLength={30}
                  inputMode="numeric"
                  value={trigger.kickPresence?.withinMinutes ?? 5}
                  onChange={(event) => {
                    const raw = event.target.value;
                    const number = Number(raw);
                    change({
                      ...trigger,
                      kickPresence: {
                        withinMinutes:
                          /^\d+$/u.test(raw) &&
                          Number.isInteger(number) &&
                          number >= 1 &&
                          number <= 1440
                            ? number
                            : raw,
                      },
                    });
                  }}
                />
              </Field>

              {!accounts.some(
                (account) =>
                  account.provider === "kick" &&
                  account.status === "connected" &&
                  account.scopes.includes("events:subscribe"),
              ) && (
                <Text size="small" tone="warning">
                  Connect Kick with events:subscribe in Connections.
                </Text>
              )}
            </>
          )}
          {trigger.source === "kick" && isKickEmoteEvent(trigger.event) && (
            <>
              {!accounts.some(
                (account) =>
                  account.provider === "kick" && account.status === "connected",
              ) && (
                <Text size="small" tone="warning">
                  Connect Kick in Connections and link the channel to SevenTV.
                </Text>
              )}
            </>
          )}
          {trigger.source === "kick" &&
            ["reward", "follow", kickChatMessageEvent].includes(
              trigger.event,
            ) && (
              <>
                {!accounts.some(
                  (account) =>
                    account.provider === "kick" &&
                    account.status === "connected",
                ) ? (
                  <Text size="small" tone="warning">
                    Connect Kick in Connections to receive these notifications.
                  </Text>
                ) : accounts.some(
                    (account) =>
                      account.provider === "kick" &&
                      account.status === "connected" &&
                      !account.scopes.includes("events:subscribe"),
                  ) ? (
                  <Text size="small" tone="warning">
                    Update Kick permissions in Connections for events:subscribe.
                  </Text>
                ) : null}
              </>
            )}
          {trigger.source === "kick" &&
            (trigger.event === "stream_online" ||
              trigger.event === "stream_offline") && (
              <>
                {!accounts.some(
                  (account) =>
                    account.provider === "kick" &&
                    account.status === "connected",
                ) && (
                  <Text size="small" tone="warning">
                    Connect Kick in Connections to receive stream status
                    notifications.
                  </Text>
                )}
              </>
            )}
          {trigger.source === "kick" && trigger.event === "channel_update" && (
            <>
              <CheckboxField
                label="Game only"
                checked={trigger.kickChannelUpdate?.gameOnly ?? false}
                onCheckedChange={(gameOnly) =>
                  change({
                    ...trigger,
                    kickChannelUpdate: {
                      ...trigger.kickChannelUpdate,
                      gameOnly,
                    },
                  })
                }
              />
              <Field label="Category">
                {client && (
                  <CategorySelect
                    provider="kick"
                    value={
                      trigger.kickChannelUpdate?.categoryName ||
                      trigger.kickChannelUpdate?.categoryId ||
                      "Any category"
                    }
                    online={accounts.some(
                      (account) =>
                        account.provider === "kick" &&
                        account.status === "connected",
                    )}
                    saving={false}
                    request={(...args) => client.request(...args)}
                    onSelect={async (category) => {
                      change({
                        ...trigger,
                        kickChannelUpdate: {
                          ...trigger.kickChannelUpdate,
                          categoryId: category.id,
                          categoryName: category.name,
                        },
                      });
                      return true;
                    }}
                  />
                )}
                {trigger.kickChannelUpdate?.categoryId && (
                  <Button
                    size="small"
                    variant="quiet"
                    onClick={() =>
                      change({
                        ...trigger,
                        kickChannelUpdate: {
                          gameOnly: trigger.kickChannelUpdate?.gameOnly,
                        },
                      })
                    }
                  >
                    Clear category
                  </Button>
                )}
              </Field>
            </>
          )}

          {trigger.source === "kick" &&
            trigger.event === kickViewerCountEvent && (
              <>
                <Field label="Kick account ID">
                  <Input
                    value={trigger.accountId ?? ""}
                    maxLength={100}
                    placeholder="Any captured Kick account"
                    onChange={(event) =>
                      change({
                        ...trigger,
                        accountId: event.target.value || undefined,
                      })
                    }
                  />
                </Field>
                {(["min", "max"] as const).map((bound) => (
                  <div key={bound}>
                    <CheckboxField
                      label={
                        bound === "min" ? "Minimum viewers" : "Maximum viewers"
                      }
                      checked={trigger.viewerCountRange?.[bound] !== undefined}
                      onCheckedChange={(enabled) =>
                        change({
                          ...trigger,
                          viewerCountRange: {
                            ...trigger.viewerCountRange,
                            [bound]: enabled
                              ? bound === "max"
                                ? (trigger.viewerCountRange?.min ?? 0)
                                : 0
                              : undefined,
                          },
                        })
                      }
                    />
                    {trigger.viewerCountRange?.[bound] !== undefined && (
                      <NumberField
                        label={
                          bound === "min" ? "Minimum count" : "Maximum count"
                        }
                        unit=""
                        min={0}
                        max={Number.MAX_SAFE_INTEGER}
                        step={1}
                        value={trigger.viewerCountRange[bound]}
                        change={(value) =>
                          change({
                            ...trigger,
                            viewerCountRange: {
                              ...trigger.viewerCountRange,
                              [bound]: value,
                            },
                          })
                        }
                      />
                    )}
                  </div>
                ))}
              </>
            )}
          {trigger.source === "kick" && trigger.event === "gift" && (
            <>
              <Field label="Gift kind">
                <Select
                  value={trigger.kickGiftKind ?? "all"}
                  options={[
                    { value: "all", label: "All gifts" },
                    { value: "single", label: "Single recipient" },
                    { value: "mass", label: "Multiple recipients" },
                  ]}
                  onValueChange={(value) =>
                    change({
                      ...trigger,
                      kickGiftKind:
                        value === "single" || value === "mass"
                          ? value
                          : undefined,
                    })
                  }
                />
              </Field>
            </>
          )}
          {trigger.source === "twitch" &&
            isTwitchOperationalEvent(trigger.event) && (
              <>
                <Field label="Twitch account ID">
                  <Input
                    value={trigger.accountId ?? ""}
                    maxLength={100}
                    placeholder="Any captured Twitch account"
                    onChange={(event) =>
                      change({
                        ...trigger,
                        accountId: event.target.value || undefined,
                      })
                    }
                  />
                </Field>
              </>
            )}

          {trigger.source === "kick" &&
            isKickModerationEvent(trigger.event) && (
              <>
                <Field label="Kick account ID">
                  <Input
                    value={trigger.accountId ?? ""}
                    maxLength={100}
                    placeholder="Any captured Kick account"
                    onChange={(event) =>
                      change({
                        ...trigger,
                        accountId: event.target.value || undefined,
                      })
                    }
                  />
                </Field>
              </>
            )}
        </>
      );
    case "cron":
      return (
        <>
          <Field layout="row" xstyle={automationForm.field} label="Expression">
            <Input
              value={trigger.expression}
              onChange={(event) =>
                change({ ...trigger, expression: event.target.value })
              }
              placeholder="0 0 * * *"
            />
          </Field>
          <Field layout="row" xstyle={automationForm.field} label="Time zone">
            <Input
              value={trigger.timezone}
              onChange={(event) =>
                change({ ...trigger, timezone: event.target.value })
              }
              placeholder="America/Toronto"
            />
          </Field>
          <Field layout="row" xstyle={automationForm.field} label="Missed runs">
            <Select
              aria-label="Missed runs"
              value={trigger.missed ?? "skip"}
              options={[
                { value: "skip", label: "Skip" },
                { value: "coalesce", label: "Latest only" },
                { value: "catch-up", label: "Catch up" },
              ]}
              onValueChange={(missed) => {
                if (
                  missed === "skip" ||
                  missed === "coalesce" ||
                  missed === "catch-up"
                )
                  change({ ...trigger, missed });
              }}
            />
          </Field>
          <CheckboxField
            label="Match activation minute"
            checked={trigger.first === "match"}
            onCheckedChange={(enabled) =>
              change({ ...trigger, first: enabled ? "match" : "wait" })
            }
          />
          <CheckboxField
            label="Only while streaming"
            checked={trigger.liveOnly ?? false}
            onCheckedChange={(liveOnly) => change({ ...trigger, liveOnly })}
          />
        </>
      );
    case "timer":
      return (
        <>
          <NumberField
            xstyle={automationForm.number}
            label="Every"
            unit="sec"
            value={trigger.seconds}
            min={10}
            max={86400}
            step={1}
            change={(seconds) => change({ ...trigger, seconds })}
          />
          <CheckboxField
            label="Run on activation"
            checked={trigger.first === "immediate"}
            onCheckedChange={(immediate) =>
              change({ ...trigger, first: immediate ? "immediate" : "wait" })
            }
          />
          <CheckboxField
            label="Run once"
            checked={trigger.once ?? false}
            onCheckedChange={(once) => change({ ...trigger, once })}
          />
          <NumberField
            xstyle={automationForm.number}
            label="Minimum chat messages"
            unit=""
            min={0}
            max={10000}
            step={1}
            value={trigger.minMessages ?? 0}
            change={(minMessages) => change({ ...trigger, minMessages })}
          />
          <CheckboxField
            label="Random interval"
            checked={trigger.maxSeconds !== undefined}
            onCheckedChange={(random) =>
              change({
                ...trigger,
                maxSeconds: random ? Math.max(trigger.seconds, 900) : undefined,
              })
            }
          />
          {trigger.maxSeconds !== undefined && (
            <NumberField
              xstyle={automationForm.number}
              label="Maximum interval"
              unit="sec"
              min={trigger.seconds}
              max={86400}
              step={1}
              value={trigger.maxSeconds}
              change={(maxSeconds) => change({ ...trigger, maxSeconds })}
            />
          )}
          <CheckboxField
            label="Only while streaming"
            checked={trigger.liveOnly}
            onCheckedChange={(liveOnly) => change({ ...trigger, liveOnly })}
          />
        </>
      );
    case "chat":
      return (
        <>
          {trigger.mode === "first" && (
            <>
              <Field
                layout="row"
                label="Viewer filter"
                xstyle={automationForm.field}
              >
                <Select
                  aria-label="First Words viewer filter"
                  value={trigger.firstWordsUser?.kind ?? "any"}
                  options={[
                    { value: "any", label: "Any viewer" },
                    ...(trigger.provider !== "youtube" ||
                    trigger.firstWordsUser?.kind === "name"
                      ? [
                          {
                            value: "name",
                            label:
                              trigger.provider === "youtube"
                                ? "Username (unavailable)"
                                : "Username",
                          },
                        ]
                      : []),
                    { value: "id", label: "User ID" },
                  ]}
                  onValueChange={(kind) =>
                    change({
                      ...trigger,
                      firstWordsUser:
                        kind === "any"
                          ? undefined
                          : {
                              kind: kind as "name" | "id",
                              value: trigger.firstWordsUser?.value ?? "",
                            },
                    })
                  }
                />
              </Field>
              {trigger.firstWordsUser && (
                <>
                  <Field
                    layout="row"
                    label={
                      trigger.firstWordsUser.kind === "name"
                        ? "Username"
                        : "User ID"
                    }
                    xstyle={automationForm.field}
                  >
                    <Input
                      aria-label="First Words viewer value"
                      value={trigger.firstWordsUser.value}
                      onChange={(event) =>
                        change({
                          ...trigger,
                          firstWordsUser: {
                            ...trigger.firstWordsUser!,
                            value: event.target.value,
                          },
                        })
                      }
                    />
                  </Field>
                </>
              )}
              <Field
                layout="row"
                label="First Words history"
                xstyle={automationForm.field}
              >
                <Select
                  aria-label="First Words history policy"
                  value={trigger.firstWordsPolicy ?? "session"}
                  options={[
                    { value: "session", label: "Current broadcast session" },
                    {
                      value: "until-reset",
                      label: "Until reset (survives restart)",
                    },
                  ]}
                  onValueChange={(value) =>
                    change({
                      ...trigger,
                      firstWordsPolicy: value as "session" | "until-reset",
                    })
                  }
                />
              </Field>
            </>
          )}
          {trigger.mode !== "any" && trigger.mode !== "first" && (
            <Field
              label={
                trigger.mode === "exact" || trigger.mode === "contains"
                  ? "Message patterns"
                  : "Commands and aliases"
              }
            >
              {trigger.mode === "exact" || trigger.mode === "contains" ? (
                <Textarea
                  rows={2}
                  value={trigger.commands.join("\n")}
                  onChange={(e) =>
                    change({ ...trigger, commands: e.target.value.split("\n") })
                  }
                />
              ) : (
                <Input
                  value={trigger.commands.join(", ")}
                  onChange={(e) =>
                    change({
                      ...trigger,
                      commands: e.target.value
                        .split(",")
                        .map((value) => value.trim()),
                    })
                  }
                />
              )}
            </Field>
          )}
          <Field
            layout="row"
            xstyle={automationForm.field}
            label="Who can run this command"
          >
            <Select
              value={trigger.permission}
              options={options([
                "everyone",
                "subscriber",
                "moderator",
                "broadcaster",
              ])}
              onValueChange={(permission) =>
                change({
                  ...trigger,
                  permission: permission as typeof trigger.permission,
                })
              }
            />
          </Field>
          <Section title="Viewer access" open={false}>
            <Field
              layout="row"
              xstyle={automationForm.field}
              label="Allowed viewer IDs"
            >
              <ViewerIdsInput
                value={trigger.allowUsers}
                change={(allowUsers) => change({ ...trigger, allowUsers })}
              />
            </Field>
            <Field
              layout="row"
              xstyle={automationForm.field}
              label="Denied viewer IDs"
            >
              <ViewerIdsInput
                value={trigger.denyUsers}
                change={(denyUsers) => change({ ...trigger, denyUsers })}
              />
            </Field>
          </Section>
          <Section
            title="Command arguments"
            hint={`${trigger.arguments?.length ?? 0}`}
            open={false}
          >
            {(trigger.arguments ?? []).map((argument, index) => (
              <div key={index}>
                <Field
                  layout="row"
                  xstyle={automationForm.field}
                  label={`Argument ${index + 1} name`}
                >
                  <Input
                    value={argument.name}
                    onChange={(e) =>
                      change({
                        ...trigger,
                        arguments: trigger.arguments?.map((old, i) =>
                          i === index ? { ...old, name: e.target.value } : old,
                        ),
                      })
                    }
                  />
                </Field>
                <Field
                  layout="row"
                  xstyle={automationForm.field}
                  label={`Argument ${index + 1} type`}
                >
                  <Select
                    value={argument.type}
                    options={options(["string", "number", "boolean"])}
                    onValueChange={(type) =>
                      change({
                        ...trigger,
                        arguments: trigger.arguments?.map((old, i) =>
                          i === index
                            ? { ...old, type: type as typeof old.type }
                            : old,
                        ),
                      })
                    }
                  />
                </Field>
                <CheckboxField
                  label="Required"
                  checked={argument.required}
                  onCheckedChange={(required) =>
                    change({
                      ...trigger,
                      arguments: trigger.arguments?.map((old, i) =>
                        i === index ? { ...old, required } : old,
                      ),
                    })
                  }
                />
                <Button
                  size="small"
                  variant="quiet"
                  onClick={() =>
                    change({
                      ...trigger,
                      arguments: trigger.arguments?.filter(
                        (_, i) => i !== index,
                      ),
                    })
                  }
                >
                  Remove argument {index + 1}
                </Button>
              </div>
            ))}
            <Button
              size="small"
              disabled={(trigger.arguments?.length ?? 0) >= 8}
              onClick={() =>
                change({
                  ...trigger,
                  arguments: [
                    ...(trigger.arguments ?? []),
                    { name: "", type: "string", required: true },
                  ],
                })
              }
            >
              Add command argument
            </Button>
          </Section>
        </>
      );
  }
}

function NamedListener({
  value,
  change,
}: {
  value?: CustomEventDeclaration;
  change: (value: CustomEventDeclaration | undefined) => void;
}) {
  const entry = useRef<HTMLInputElement>(null);
  const [key, setKey] = useState("");
  const valid =
    /^[a-zA-Z][a-zA-Z0-9_]{0,99}$/.test(key) &&
    key !== "name" &&
    !Object.hasOwn(Object.prototype, key) &&
    !Object.hasOwn(value?.fields ?? {}, key);
  return (
    <>
      <CheckboxField
        label="Match a named event"
        checked={!!value}
        onCheckedChange={(checked) =>
          change(checked ? { name: "", fields: {} } : undefined)
        }
      />
      {value && (
        <>
          <Field label="Event name" layout="row">
            <Input
              value={value.name}
              onChange={(e) => change({ ...value, name: e.target.value })}
            />
          </Field>
          <Text tone="muted" size="small">
            The event must include every field below with the selected type.
          </Text>
          {Object.entries(value.fields).map(([name, kind]) => (
            <Field label={name} key={name} layout="row">
              <Select
                aria-label={name + " type"}
                value={kind}
                options={customFieldKinds.map((k) => ({ value: k, label: k }))}
                onValueChange={(choice) => {
                  const selected = customFieldKinds.find((k) => k === choice);
                  if (selected)
                    change({
                      ...value,
                      fields: { ...value.fields, [name]: selected },
                    });
                }}
              />
              <Button
                size="small"
                aria-label={"Remove " + name}
                onClick={() => {
                  const fields = { ...value.fields };
                  delete fields[name];
                  entry.current?.focus();
                  change({ ...value, fields });
                }}
              >
                Remove
              </Button>
            </Field>
          ))}
          <Field label="Required field" layout="row">
            <Input
              ref={entry}
              aria-label="Required field"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            <Button
              size="small"
              disabled={!valid || Object.keys(value.fields).length >= 32}
              onClick={() => {
                change({
                  ...value,
                  fields: { ...value.fields, [key]: "string" },
                });
                setKey("");
              }}
            >
              Add field
            </Button>
          </Field>
          {key && !valid && (
            <Text size="small" role="alert">
              Use a unique field starting with a letter, followed by letters,
              digits or underscores. The event name is reserved.
            </Text>
          )}
        </>
      )}
    </>
  );
}
