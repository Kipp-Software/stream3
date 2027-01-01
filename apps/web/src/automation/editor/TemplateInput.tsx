import { createContext, useContext, useMemo } from "react";
import * as stylex from "@stylexjs/stylex";
import { ReferenceEditor } from "../../editor/ReferenceEditor";
import type { Reference } from "../../editor/reference-editing";

export const AutomationVariables = createContext<readonly string[]>([]);
/** Automation templates always insert double braces, including local and result fields. */
export function TemplateInput({
  value,
  onChange,
  label,
  multiline = false,
  maxLength,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  multiline?: boolean;
  maxLength?: number;
}) {
  const variables = useContext(AutomationVariables);
  const references = useMemo(
    () =>
      variables.map((name): Reference => ({
        name,
        kind: "variable",
        detail: name.startsWith("result.")
          ? "Step result"
          : name.startsWith("local.")
            ? "Local value"
            : name.startsWith("arg.")
              ? "Action argument"
              : "Trigger or saved value",
      })),
    [variables],
  );
  return (
    <div {...stylex.props(styles.input)}>
      <ReferenceEditor
        label={label}
        value={value}
        onChange={onChange}
        references={references}
        mode="automation-template"
        multiline={multiline}
        maxLength={maxLength}
        allowEmpty
      />
    </div>
  );
}
const styles = stylex.create({
  input: { flex: 1, minWidth: 0, width: "100%" },
});
