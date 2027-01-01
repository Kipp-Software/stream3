import type { TwitchCheerRaidTriggerFilter } from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Text } from "../../ui/Text";
export function CheerRaidTriggerEditor({
  filter,
  change,
}: {
  filter: TwitchCheerRaidTriggerFilter;
  change: (filter: TwitchCheerRaidTriggerFilter) => void;
}) {
  const label = filter.kind === "cheer" ? "Bits" : "Raid viewers";
  return (
    <>
      {(["min", "max"] as const).map((bound) => (
        <Field
          key={bound}
          label={`${bound === "min" ? "Minimum" : "Maximum / exact"} ${label.toLowerCase()}`}
        >
          <Input
            aria-label={`${bound === "min" ? "Minimum" : "Maximum"} ${label.toLowerCase()}`}
            maxLength={100}
            value={filter[bound] ?? ""}
            onChange={(event) => {
              const raw = event.target.value;
              const value =
                raw === ""
                  ? undefined
                  : /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw))
                    ? Number(raw)
                    : raw;
              change({ ...filter, [bound]: value });
            }}
          />
        </Field>
      ))}

      {(typeof filter.min === "string" ||
        typeof filter.max === "string" ||
        (typeof filter.min === "number" &&
          typeof filter.max === "number" &&
          filter.min > filter.max)) && (
        <Text size="small" tone="warning">
          Enter nonnegative whole values with minimum no greater than maximum.
        </Text>
      )}
    </>
  );
}
