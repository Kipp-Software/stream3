import type { ElgatoMcpOperation } from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { TemplateInput } from "../editor/TemplateInput";
import { RuntimeValueEditor } from "../editor/RuntimeValueEditor";
export function ElgatoMcpEditor({
  operation,
  change,
}: {
  operation: ElgatoMcpOperation;
  change: (operation: ElgatoMcpOperation) => void;
}) {
  return (
    <>
      {operation.type === "stream-deck-mcp-list" && (
        <Field label="Action (optional)">
          <TemplateInput
            label="Action (optional)"
            value={operation.tool ?? ""}
            onChange={(tool) => change({ ...operation, tool })}
          />
        </Field>
      )}
      {operation.type === "stream-deck-mcp-execute" && (
        <>
          <Field label="Action">
            <TemplateInput
              label="Action"
              value={operation.tool}
              onChange={(tool) => change({ ...operation, tool })}
            />
          </Field>
          <Field label="Arguments">
            <RuntimeValueEditor
              objectOnly
              value={operation.arguments}
              change={(value) => {
                if (value && typeof value === "object" && !Array.isArray(value))
                  change({ ...operation, arguments: value });
              }}
            />
          </Field>
        </>
      )}
    </>
  );
}
