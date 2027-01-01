import type { Stream3Client } from "@stream3/client";
import {
  twitchViewerCountEvent,
  type AutomationDefinition,
  type AccountConnection,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { CheckboxField } from "../../ui/Checkbox";
import { Text } from "../../ui/Text";
import { CategorySelect } from "../../live/CategorySelect";
import { Button } from "../../ui/Button";
type Trigger = Extract<
  AutomationDefinition["triggers"][number],
  { type: "event" }
>;
export function ChannelLifecycleTriggerEditor({
  trigger,
  change,
  client,
  accounts,
  active,
}: {
  trigger: Trigger;
  change: (trigger: Trigger) => void;
  client?: Stream3Client;
  accounts: readonly AccountConnection[];
  active: boolean;
}) {
  const connected = accounts.some(
    (a) => a.provider === "twitch" && a.status === "connected",
  );
  if (trigger.event === twitchViewerCountEvent)
    return (
      <>
        {(["min", "max"] as const).map((bound) => (
          <Field
            key={bound}
            label={
              bound === "min" ? "Minimum viewers" : "Maximum / exact viewers"
            }
          >
            <Input
              aria-label={
                bound === "min" ? "Minimum viewers" : "Maximum viewers"
              }
              maxLength={100}
              value={trigger.twitchViewerCount?.[bound] ?? ""}
              onChange={(e) => {
                const raw = e.target.value;
                const value =
                  raw === ""
                    ? undefined
                    : /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw))
                      ? Number(raw)
                      : raw;
                change({
                  ...trigger,
                  twitchViewerCount: {
                    ...trigger.twitchViewerCount,
                    [bound]: value,
                  },
                });
              }}
            />
          </Field>
        ))}

        {(typeof trigger.twitchViewerCount?.min === "string" ||
          typeof trigger.twitchViewerCount?.max === "string" ||
          (trigger.twitchViewerCount?.min !== undefined &&
            trigger.twitchViewerCount?.max !== undefined &&
            trigger.twitchViewerCount.min > trigger.twitchViewerCount.max)) && (
          <Text size="small" tone="warning">
            Enter nonnegative whole counts with minimum no greater than maximum.
          </Text>
        )}
      </>
    );
  if (trigger.event === "channel_update")
    return trigger.twitchStreamUpdate ? (
      <>
        <CheckboxField
          label="Game only"
          checked={trigger.twitchStreamUpdate.gameOnly}
          onCheckedChange={(gameOnly) =>
            change({
              ...trigger,
              twitchStreamUpdate: { ...trigger.twitchStreamUpdate!, gameOnly },
            })
          }
        />
        <Field label="Game ID">
          <Input
            aria-label="Stream update game ID"
            maxLength={512}
            placeholder="Any game"
            value={trigger.twitchStreamUpdate.gameId ?? ""}
            onChange={(e) =>
              change({
                ...trigger,
                twitchStreamUpdate: {
                  ...trigger.twitchStreamUpdate!,
                  gameId: e.target.value,
                },
              })
            }
          />
        </Field>
        {client && (
          <CategorySelect
            provider="twitch"
            value={
              trigger.twitchStreamUpdate.gameId || "Choose a specific game"
            }
            online={active && connected}
            saving={false}
            request={(...args) => client.request(...args)}
            onSelect={async (category) => {
              change({
                ...trigger,
                twitchStreamUpdate: {
                  ...trigger.twitchStreamUpdate!,
                  gameId: category.id,
                },
              });
              return true;
            }}
          />
        )}
        {trigger.twitchStreamUpdate.gameId !== undefined && (
          <Button
            size="small"
            variant="quiet"
            onClick={() =>
              change({
                ...trigger,
                twitchStreamUpdate: {
                  gameOnly: trigger.twitchStreamUpdate!.gameOnly,
                },
              })
            }
          >
            Any game
          </Button>
        )}
        {trigger.twitchStreamUpdate.gameId === "" && (
          <Text size="small" tone="warning">
            Enter a game ID or choose Any game.
          </Text>
        )}
      </>
    ) : null;
  return null;
}
