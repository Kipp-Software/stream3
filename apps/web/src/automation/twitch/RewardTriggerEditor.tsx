import { useState } from "react";
import type {
  AccountConnection,
  TwitchRewardTriggerFilter,
} from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
import { useAudienceResource } from "../resources/useAudienceResource";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { Button } from "../../ui/Button";
import { SearchPicker } from "../../ui/SearchPicker";
export function RewardTriggerEditor({
  client,
  active,
  account,
  filter,
  change,
}: {
  client: Stream3Client;
  active: boolean;
  account: AccountConnection | undefined;
  filter: TwitchRewardTriggerFilter;
  change: (filter: TwitchRewardTriggerFilter) => void;
}) {
  const [refresh, setRefresh] = useState(0);
  const allowed =
    account?.status === "connected" &&
    account.scopes.some(
      (scope) =>
        scope === "channel:read:redemptions" ||
        scope === "channel:manage:redemptions",
    );
  const resource = useAudienceResource(
    client,
    allowed && filter.rewardId !== undefined
      ? { provider: "twitch", section: "rewards" }
      : null,
    active,
    refresh,
  );
  const rewards =
    resource.status === "ready" && resource.data.section === "rewards"
      ? resource.data.data
      : [];
  if (filter.event === "automatic")
    return (
      <>
        <Field label="Reward type">
          <Select
            aria-label="Automatic reward type"
            value={filter.rewardType ?? "any"}
            options={[
              { value: "any", label: "Any automatic reward" },
              { value: "send_highlighted_message", label: "Highlight message" },
              {
                value: "single_message_bypass_sub_mode",
                label: "Bypass subscriber-only chat",
              },
              {
                value: "random_sub_emote_unlock",
                label: "Random subscriber emote",
              },
              {
                value: "chosen_sub_emote_unlock",
                label: "Chosen subscriber emote",
              },
              {
                value: "chosen_modified_sub_emote_unlock",
                label: "Modified subscriber emote",
              },
            ]}
            onValueChange={(value) =>
              change({
                event: "automatic",
                rewardType:
                  value === "any"
                    ? undefined
                    : (value as typeof filter.rewardType),
              })
            }
          />
        </Field>

        {account?.status === "connected" && !allowed && (
          <Text size="small" tone="warning">
            Update Twitch permissions in Connections for reward read or manage
            access.
          </Text>
        )}
      </>
    );
  return (
    <>
      <Field label="Reward filter">
        <Select
          aria-label="Reward filter"
          value={filter.rewardId === undefined ? "any" : "specific"}
          options={[
            { value: "any", label: "Any custom reward" },
            { value: "specific", label: "Specific reward ID" },
          ]}
          onValueChange={(value) =>
            change({ ...filter, rewardId: value === "any" ? undefined : "" })
          }
        />
      </Field>
      {filter.rewardId !== undefined && (
        <>
          {rewards.length > 0 && (
            <Field label="Choose reward">
              <SearchPicker
                label="Trigger Twitch reward"
                searchLabel="Find reward"
                value={undefined}
                fallback="Choose a Twitch reward"
                options={rewards.map((reward) => ({
                  key: reward.id,
                  label: reward.title,
                }))}
                onSelect={(reward) =>
                  change({ ...filter, rewardId: reward.key })
                }
              />
            </Field>
          )}
          <Field label="Reward ID">
            <Input
              aria-label="Trigger reward ID"
              maxLength={512}
              value={filter.rewardId}
              onChange={(event) =>
                change({ ...filter, rewardId: event.target.value })
              }
            />
          </Field>
          {filter.rewardId === "" && (
            <Text size="small" tone="warning">
              Choose a reward or enter its ID.
            </Text>
          )}
          <Button
            size="small"
            variant="quiet"
            disabled={!active || !allowed || resource.status === "loading"}
            onClick={() => setRefresh((value) => value + 1)}
          >
            Refresh Twitch rewards
          </Button>
          {resource.status === "loading" && (
            <Text size="small" tone="muted">
              Loading rewards… The entered ID stays editable.
            </Text>
          )}
          {resource.status === "failed" && (
            <Text size="small" tone="warning">
              Reward discovery is unavailable. The entered ID is retained.
            </Text>
          )}
        </>
      )}
      {filter.event === "update" && (
        <Field label="Updated status">
          <Select
            aria-label="Updated redemption status"
            value={filter.status ?? "either"}
            options={[
              { value: "either", label: "Fulfilled or canceled" },
              { value: "fulfilled", label: "Fulfilled" },
              { value: "canceled", label: "Canceled" },
            ]}
            onValueChange={(value) =>
              change({
                ...filter,
                status:
                  value === "either"
                    ? undefined
                    : (value as "fulfilled" | "canceled"),
              })
            }
          />
        </Field>
      )}

      {account?.status === "connected" && !allowed && (
        <Text size="small" tone="warning">
          Update Twitch permissions in Connections for reward read or manage
          access.
        </Text>
      )}
    </>
  );
}
