import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { Download } from "lucide-react";
import {
  automationImportBytes,
  automationImportSelection,
  type AutomationDefinition,
  type AutomationBundle,
} from "@stream3/contracts";
import {
  Dialog,
  DialogActions,
  DialogFooter,
  dialogLayout,
} from "../../ui/Dialog";
import { Field, Input, Textarea } from "../../ui/Field";
import { automationForm } from "../form.styles";
import { ActionSelection } from "./ActionSelection";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { sharingStyles } from "./sharing.styles";
export function ExportActions({
  definitions,
  onClose,
  onExport,
}: {
  definitions: readonly AutomationDefinition[];
  onClose: () => void;
  onExport: (bundle: AutomationBundle) => void;
}) {
  const [selection, setSelection] = useState(() =>
    definitions.map((item) => item.id),
  );
  const [metadata, setMetadata] = useState({
    name: "My actions",
    author: "",
    version: "1.0",
    description: "",
  });
  let error = "";
  let selected: AutomationDefinition[] = [];
  try {
    selected = automationImportSelection(definitions, selection);
  } catch (cause) {
    error =
      cause instanceof Error ? cause.message : "Select actions to export.";
  }
  const bundle = {
    format: "stream3.automations" as const,
    version: 1 as const,
    metadata,
    definitions: selected,
  };
  if (
    !error &&
    new TextEncoder().encode(JSON.stringify(bundle, null, 2)).length >
      automationImportBytes
  )
    error = "This package exceeds 2 MB. Export fewer actions.";
  return (
    <Dialog
      title="Export actions"
      onClose={onClose}
      xstyle={dialogLayout.column}
    >
      <section
        aria-label="Export settings"
        {...stylex.props(dialogLayout.scroll)}
      >
        <div {...stylex.props(sharingStyles.group)}>
          <Field
            label="Package name"
            layout="row"
            xstyle={automationForm.field}
            error={!metadata.name.trim() ? "Enter a package name." : undefined}
          >
            <Input
              value={metadata.name}
              maxLength={200}
              onChange={(event) =>
                setMetadata((current) => ({
                  ...current,
                  name: event.target.value,
                }))
              }
            />
          </Field>
          <Field label="Author" layout="row" xstyle={automationForm.field}>
            <Input
              value={metadata.author}
              maxLength={200}
              onChange={(event) =>
                setMetadata((current) => ({
                  ...current,
                  author: event.target.value,
                }))
              }
            />
          </Field>
          <Field label="Version" layout="row" xstyle={automationForm.field}>
            <Input
              value={metadata.version}
              maxLength={100}
              onChange={(event) =>
                setMetadata((current) => ({
                  ...current,
                  version: event.target.value,
                }))
              }
            />
          </Field>
          <Field label="Description">
            <Textarea
              rows={3}
              value={metadata.description}
              maxLength={2000}
              onChange={(event) =>
                setMetadata((current) => ({
                  ...current,
                  description: event.target.value,
                }))
              }
            />
          </Field>
          <ActionSelection
            definitions={definitions}
            value={selection}
            onValueChange={setSelection}
          />
        </div>
      </section>
      <DialogFooter>
        <div {...stylex.props(sharingStyles.stack)}>
          {error && (
            <Text role="alert" tone="danger" xstyle={styles.validation}>
              {error}
            </Text>
          )}
          <Text size="small" tone="muted">
            Exports saved actions. Review literal request headers and bodies
            before sharing.
          </Text>
        </div>
        <DialogActions inline>
          <Button variant="quiet" size="small" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="small"
            disabled={!!error || !metadata.name.trim()}
            onClick={() => {
              onExport(bundle);
              onClose();
            }}
          >
            <Download size={13} />
            Export {selection.length}{" "}
            {selection.length === 1 ? "action" : "actions"}
          </Button>
        </DialogActions>
      </DialogFooter>
    </Dialog>
  );
}
const styles = stylex.create({
  validation: {
    overflowWrap: "anywhere",
    maxHeight: "20dvh",
    overflowY: "auto",
  },
});
