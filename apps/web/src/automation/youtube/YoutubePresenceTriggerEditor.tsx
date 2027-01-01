import {
  youtubePresenceCriteria,
  youtubePresenceDefaultMinutes,
  type AccountConnection,
  type YoutubePresenceFilter,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Text } from "../../ui/Text";
import { automationForm } from "../form.styles";

export function YoutubePresenceTriggerEditor({
  filter,
  accounts,
  change,
}: {
  filter: YoutubePresenceFilter | undefined;
  accounts: readonly AccountConnection[];
  change: (value: YoutubePresenceFilter) => void;
}) {
  const account = accounts.find(
    (value) => value.provider === "youtube" && value.status === "connected",
  );
  return (
    <>
      <Field
        layout="row"
        label="Activity window (min)"
        xstyle={automationForm.field}
        error={
          youtubePresenceCriteria(filter)
            ? undefined
            : "Use a whole number from 1 to 1,440."
        }
      >
        <Input
          aria-label="YouTube presence activity window"
          inputMode="numeric"
          maxLength={30}
          value={filter?.withinMinutes ?? youtubePresenceDefaultMinutes}
          onChange={(event) => {
            const raw = event.target.value,
              value = Number(raw);
            change({
              withinMinutes:
                /^\d+$/u.test(raw) &&
                Number.isInteger(value) &&
                value >= 1 &&
                value <= 1440
                  ? value
                  : raw,
            });
          }}
        />
      </Field>

      {!account ||
      !account.scopes.some((scope) =>
        [
          "https://www.googleapis.com/auth/youtube.readonly",
          "https://www.googleapis.com/auth/youtube",
          "https://www.googleapis.com/auth/youtube.force-ssl",
        ].includes(scope),
      ) ? (
        <Text size="small" tone="warning">
          Connect YouTube with chat read access in Connections.
        </Text>
      ) : null}
    </>
  );
}
