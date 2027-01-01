import {
  parseTwitchCharityBound,
  type TwitchCharityTriggerFilter,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Text } from "../../ui/Text";
export function CharityDonationTriggerEditor({
  filter,
  change,
}: {
  filter: TwitchCharityTriggerFilter | undefined;
  change: (filter: TwitchCharityTriggerFilter) => void;
}) {
  const issue = Object.values(filter ?? {}).some(
    (value) => typeof value === "string",
  )
    ? "Enter a nonnegative amount with up to 6 decimal places."
    : typeof filter?.min === "number" &&
        typeof filter.max === "number" &&
        filter.min > filter.max
      ? "Minimum donation must not exceed maximum donation."
      : "";
  return (
    <>
      {(["min", "max"] as const).map((bound) => (
        <Field
          key={bound}
          label={bound === "min" ? "Minimum amount" : "Maximum / exact amount"}
        >
          <Input
            aria-label={
              bound === "min"
                ? "Minimum charity donation"
                : "Maximum charity donation"
            }
            inputMode="decimal"
            maxLength={100}
            value={filter?.[bound] ?? ""}
            onChange={(event) => {
              const text = event.target.value;
              let value: number | string | undefined = text;
              if (text === "") value = undefined;
              else
                try {
                  value = parseTwitchCharityBound(text);
                } catch {}
              change({ ...filter, [bound]: value });
            }}
          />
        </Field>
      ))}
      {issue && (
        <Text size="small" tone="warning">
          {issue}
        </Text>
      )}
    </>
  );
}
