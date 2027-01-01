import type {
  CommunityConfiguration,
  CommunitySetting,
} from "@stream3/contracts";
import { Select } from "../ui/Select";
import { Text } from "../ui/Text";

export function ActionTarget({
  field,
  targets,
  value,
  disabled,
  change,
}: {
  field: Extract<
    CommunitySetting,
    { type: "action" | "timer" | "observe" | "view" }
  >;
  targets: CommunityConfiguration["targets"];
  value: string;
  disabled: boolean;
  change: (value: string) => void;
}) {
  const options =
    targets?.filter(
      (t) =>
        t.type === field.type &&
        (field.type !== "view" ||
          (t.collection === field.collection && t.revision === field.version)),
    ) ?? [];
  const selected = options.find((t) => t.value === value);
  return (
    <>
      <Select
        aria-label={field.label}
        filterLabel={options.length > 8 ? "Filter targets" : undefined}
        disabled={disabled}
        value={selected?.value ?? ""}
        onValueChange={change}
        options={[
          { label: "Choose…", value: "" },
          ...options.map((t) => ({ label: t.name, value: t.value })),
        ]}
      />
      {value && !selected && (
        <Text tone="warning" size="small">
          This deployment changed. Review the replacement before saving.
        </Text>
      )}
      {selected ? (
        <Text size="small" tone="muted">
          {field.type === "view"
            ? "Read only · v" + selected.revision
            : "Revision " +
              selected.revision +
              " · Queue " +
              selected.queue}{" "}
          · {selected.effects.join(", ")}
        </Text>
      ) : (
        !options.length && (
          <Text size="small" tone="muted">
            {field.type === "view"
              ? "Install a publisher for " +
                field.collection +
                " v" +
                field.version +
                " and refresh Apps."
              : field.type === "observe"
                ? "Deploy an action from another app or Automations, then refresh Apps."
                : "Deploy an enabled personal action with " +
                  (field.type === "timer"
                    ? "a timer or schedule"
                    : "a manual trigger") +
                  " in Automations, then refresh Apps."}
          </Text>
        )
      )}
      {field.type === "observe" && (
        <Text size="small" tone="muted">
          Listen for {field.outcome} runs. Inputs and results stay private.
        </Text>
      )}
      {field.type === "action" && !!field.parameters.length && (
        <Text size="small" tone="muted">
          Arguments ·{" "}
          {field.parameters.map((p) => p.key + " (" + p.type + ")").join(", ")}
        </Text>
      )}
    </>
  );
}
