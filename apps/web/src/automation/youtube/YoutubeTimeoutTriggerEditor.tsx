import {
  youtubeTimeoutFilterError,
  normalizeYoutubeTimeoutFilter,
  type YoutubeTimeoutFilter,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Text } from "../../ui/Text";
export function YoutubeTimeoutTriggerEditor({
  filter,
  change,
}: {
  filter: YoutubeTimeoutFilter | undefined;
  change: (filter: YoutubeTimeoutFilter) => void;
}) {
  const issue = youtubeTimeoutFilterError(filter);
  return (
    <>
      {(["min", "max"] as const).map((bound) => (
        <Field
          key={bound}
          label={
            bound === "min" ? "Minimum seconds" : "Maximum / exact seconds"
          }
        >
          <Input
            aria-label={
              bound === "min"
                ? "Minimum timeout seconds"
                : "Maximum timeout seconds"
            }
            inputMode="numeric"
            maxLength={20}
            value={filter?.[bound] ?? ""}
            onChange={(event) => {
              const raw = event.target.value;
              let value: number | string | undefined = raw;
              try {
                value = normalizeYoutubeTimeoutFilter({ [bound]: raw })[bound];
              } catch {}
              change({ ...filter, [bound]: value });
            }}
          />
        </Field>
      ))}
      {issue && (
        <Text as="output" size="small" tone="warning">
          {issue}
        </Text>
      )}
    </>
  );
}
