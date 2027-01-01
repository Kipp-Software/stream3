import * as stylex from "@stylexjs/stylex";
import type { AutomationDefinition, AutomationDraft } from "@stream3/contracts";
import { CheckboxField, CheckboxGroup } from "../../ui/Checkbox";
import { Text } from "../../ui/Text";
import { sharingStyles } from "./sharing.styles";

export function ActionSelection({
  definitions,
  drafts,
  value,
  onValueChange,
  disabled,
}: {
  definitions: readonly AutomationDefinition[];
  drafts?: readonly AutomationDraft[];
  value: string[];
  onValueChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const ids = definitions.map((item) => item.id);
  const existing =
    drafts && new Set(drafts.map(({ definition }) => definition.id));
  return (
    <CheckboxGroup
      label={existing ? "Actions to import" : "Actions to export"}
      value={value}
      selectAll={{ label: `Select all (${ids.length})`, values: ids }}
      onValueChange={onValueChange}
      disabled={disabled}
      xstyle={sharingStyles.stack}
    >
      <div {...stylex.props(sharingStyles.list, styles.names)}>
        {definitions.map((item) => (
          <div key={item.id} {...stylex.props(sharingStyles.entry)}>
            <CheckboxField label={item.name} value={item.id} />
            <Text size="small" tone="muted" xstyle={styles.summary}>
              {item.steps.length} {item.steps.length === 1 ? "step" : "steps"}
              {existing && ` / ${item.queue}`}
              {existing?.has(item.id) && " / Existing action"}
            </Text>
          </div>
        ))}
      </div>
    </CheckboxGroup>
  );
}
const styles = stylex.create({
  names: { overflowWrap: "anywhere" },
  summary: { flexShrink: 0, maxWidth: "45%" },
});
