import type { TwitchHypeTrainTriggerFilter } from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Text } from "../../ui/Text";
export function HypeTrainTriggerEditor({
  filter,
  change,
}: {
  filter: TwitchHypeTrainTriggerFilter;
  change: (filter: TwitchHypeTrainTriggerFilter) => void;
}) {
  return (
    <>
      {filter.event === "level-up" && (
        <>
          {(["min", "max"] as const).map((bound) => (
            <Field
              key={bound}
              label={
                bound === "min" ? "Minimum level" : "Maximum / exact level"
              }
            >
              <Input
                aria-label={
                  bound === "min"
                    ? "Minimum Hype Train level"
                    : "Maximum Hype Train level"
                }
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
              Enter nonnegative whole levels with minimum no greater than
              maximum.
            </Text>
          )}
        </>
      )}
    </>
  );
}
