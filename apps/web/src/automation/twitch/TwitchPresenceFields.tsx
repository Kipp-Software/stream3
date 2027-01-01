import {
  twitchPresenceUserLimit,
  twitchKnownUserLimit,
  type AccountConnection,
  type TwitchUserPresenceMode,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { automationForm } from "../form.styles";

export function TwitchPresenceModeField({
  mode,
  change,
}: {
  mode: TwitchUserPresenceMode;
  change: (mode: TwitchUserPresenceMode) => void;
}) {
  return (
    <Field label="Presence source" layout="row" xstyle={automationForm.field}>
      <Select
        aria-label="Twitch presence source"
        value={mode}
        options={[
          { value: "recent", label: "Recent chat activity" },
          { value: "live", label: "Live chat connections" },
        ]}
        onValueChange={(value) => {
          if (value === "recent" || value === "live") change(value);
        }}
      />
    </Field>
  );
}

export function TwitchPresenceMinutesField({
  kind,
  value,
  change,
}: {
  kind: "activity" | "interval";
  value: number | string;
  change: (value: number | string) => void;
}) {
  const max = kind === "activity" ? 1440 : 10;
  const valid =
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= max;
  return (
    <Field
      label={
        kind === "activity" ? "Activity window (min)" : "Update every (min)"
      }
      layout="row"
      xstyle={automationForm.field}
      error={
        valid
          ? undefined
          : `Use a whole number from 1 to ${max.toLocaleString("en-US")}.`
      }
    >
      <Input
        aria-label={
          kind === "activity"
            ? "Twitch presence activity window"
            : "Twitch presence update interval"
        }
        maxLength={30}
        inputMode="numeric"
        value={value}
        onChange={(event) => {
          const raw = event.target.value;
          const number = Number(raw);
          change(
            /^\d+$/u.test(raw) &&
              Number.isInteger(number) &&
              number >= 1 &&
              number <= max
              ? number
              : raw,
          );
        }}
      />
    </Field>
  );
}

export function TwitchPresenceGuidance({
  mode,
  accounts,
  context,
}: {
  mode: TwitchUserPresenceMode;
  accounts: readonly AccountConnection[];
  context: "indexed" | "random" | "trigger";
}) {
  const account = accounts.find(
    (value) => value.provider === "twitch" && value.status === "connected",
  );
  const scope = mode === "live" ? "moderator:read:chatters" : "user:read:chat";
  return (
    <>
      <Text as="p" paragraph={false} size="small" tone="muted">
        {mode === "recent"
          ? `${context === "trigger" ? "Runs every minute, including offline streams. " : ""}Uses committed public-chat activity strictly newer than the window. Intake gaps can miss activity. Remembered users and private whispers do not establish current presence.`
          : "Reads current chat connections from Twitch. Join and leave updates can be delayed. The list can change while loading and only includes chat connections."}
      </Text>
      <Text as="p" paragraph={false} size="small" tone="muted">
        {context === "trigger"
          ? `Complete event snapshots support up to ${twitchPresenceUserLimit} users. Overflow or a failed read skips that snapshot with a visible diagnostic.`
          : `Uses a complete source population of up to ${twitchKnownUserLimit.toLocaleString("en-US")} identities. Overflow or a failed read stops selection.`}{" "}
        {mode === "recent"
          ? "An empty observed history is valid."
          : "An empty connection list is valid."}
      </Text>
      {context !== "indexed" && (
        <Text as="p" paragraph={false} size="small" tone="muted">
          {mode === "recent"
            ? "Role and subscription facts appear only when reliably observed."
            : "Roles and subscription facts are unavailable in live connection lists."}
          {context === "trigger" &&
            " Missing stream context stays unavailable. Unknown stream status is different from offline."}
        </Text>
      )}
      <Text as="p" paragraph={false} size="small" tone="muted">
        Uses the connected broadcaster’s account. Preview uses sample users and
        makes no Twitch request.
      </Text>
      {!account ? (
        <Text as="p" paragraph={false} size="small" tone="warning">
          Connect Twitch in Connections to use this presence source.
        </Text>
      ) : !account.scopes.includes(scope) ? (
        <Text as="p" paragraph={false} size="small" tone="warning">
          Update Twitch permissions in Connections for {scope}. A separate bot’s
          permissions are not used.
        </Text>
      ) : null}
    </>
  );
}
