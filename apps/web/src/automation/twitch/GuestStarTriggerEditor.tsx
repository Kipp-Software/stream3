import {
  twitchGuestStarScopes,
  twitchGuestStarStates,
  type AccountConnection,
  type TwitchGuestStarEventType,
  type TwitchGuestStarTriggerFilter,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
export function GuestStarTriggerEditor({
  event,
  filter,
  account,
  change,
}: {
  event: TwitchGuestStarEventType;
  filter?: TwitchGuestStarTriggerFilter;
  account?: AccountConnection;
  change: (filter: TwitchGuestStarTriggerFilter | undefined) => void;
}) {
  return (
    <>
      {account?.status !== "connected" ? (
        <Text size="small" tone="warning">
          Connect Twitch in Connections to receive Guest Star events.
        </Text>
      ) : !twitchGuestStarScopes.some((scope) =>
          account.scopes.includes(scope),
        ) ? (
        <Text size="small" tone="warning">
          Update Twitch permissions in Connections for Guest Star read or manage
          access.
        </Text>
      ) : null}
      {event === "channel.guest_star_guest.update" && (
        <>
          <Field label="Guest state">
            <Select
              aria-label="Guest state"
              value={filter?.state ?? "any"}
              options={[
                { value: "any", label: "Any state (including empty slot)" },
                ...twitchGuestStarStates.map((state) => ({
                  value: state,
                  label: state[0]!.toUpperCase() + state.slice(1),
                })),
              ]}
              onValueChange={(value) => {
                const state = twitchGuestStarStates.find(
                  (state) => state === value,
                );
                change(state ? { state } : undefined);
              }}
            />
          </Field>
        </>
      )}
    </>
  );
}
