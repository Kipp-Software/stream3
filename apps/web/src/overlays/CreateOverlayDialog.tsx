import { useMemo, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { PanelsTopLeft, SquareDashed } from "lucide-react";
import {
  starterOverlayName,
  type ApiInput,
  type BuiltInOverlayTemplate,
  type OverlaySummary,
} from "@stream3/contracts";
import { Button } from "../ui/Button";
import { Dialog, DialogActions, dialogLayout } from "../ui/Dialog";
import { Field, Input } from "../ui/Field";
import { RadioChoices } from "../ui/RadioChoices";
import { colors, space, type } from "../ui/tokens.stylex";
import { isSavedTemplate, suggestOverlayName } from "./overlay-templates";

type CreateInput = ApiInput<"/api/overlay/create">;

function templateChoices(overlays: readonly OverlaySummary[]) {
  return [
    {
      value: "blank",
      template: "blank" as const,
      label: "Blank",
      description: "An empty, transparent canvas",
      icon: <SquareDashed size={18} />,
    },
    {
      value: "starter",
      template: "starter" as const,
      group: "stream3 templates",
      label: starterOverlayName,
      description: "Camera frame, chat, follower goal and alerts",
      icon: <img src="/assets/stream3.svg" alt="" width={20} height={20} />,
    },
    ...overlays.filter(isSavedTemplate).map(({ id, revision, name }) => ({
      value: `overlay:${id}`,
      template: { id, baseRevision: revision },
      group: "Your templates",
      label: name,
      icon: <PanelsTopLeft size={18} />,
    })),
  ];
}

export function CreateOverlayDialog({
  initialTemplate = "blank",
  overlays,
  onClose,
  onCreate,
  error,
}: {
  initialTemplate?: BuiltInOverlayTemplate;
  overlays: readonly OverlaySummary[];
  error: string;
  onClose: () => void;
  onCreate: (input: CreateInput) => Promise<boolean>;
}) {
  const nameInput = useRef<HTMLInputElement>(null);
  const [editedName, setEditedName] = useState<string>();
  const [selection, setSelection] = useState<string>(initialTemplate);
  const options = useMemo(() => templateChoices(overlays), [overlays]);
  const choice = options.find((option) => option.value === selection);
  const name =
    editedName ??
    (!choice || choice.template === "blank"
      ? ""
      : suggestOverlayName(choice.label, overlays));
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      title="New overlay"
      onClose={onClose}
      busy={busy}
      initialFocus={nameInput}
      xstyle={dialogLayout.column}
    >
      <form
        {...stylex.props(styles.form)}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!choice || !name.trim() || busy) return;
          setBusy(true);
          try {
            if (
              await onCreate({ name: name.trim(), template: choice.template })
            )
              onClose();
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Overlay name" xstyle={styles.name}>
          <Input
            ref={nameInput}
            required
            maxLength={100}
            value={name}
            onChange={(event) => setEditedName(event.target.value)}
            placeholder="Starting soon"
            disabled={busy}
          />
        </Field>
        <div {...stylex.props(styles.choices)}>
          <RadioChoices
            label="Start with"
            name="overlay-template"
            value={selection}
            onValueChange={setSelection}
            disabled={busy}
            options={options}
          />
        </div>
        {(!choice || error) && (
          <p {...stylex.props(styles.error)} role="alert">
            {choice
              ? error
              : "This template is no longer available. Choose another template."}
          </p>
        )}
        <DialogActions>
          <Button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={busy}
            type="submit"
            variant="primary"
            disabled={busy || !choice || !name.trim()}
          >
            Create overlay
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
const styles = stylex.create({
  form: { display: "flex", flexDirection: "column", minHeight: 0 },
  choices: { position: "relative", overflowY: "auto", maxHeight: "50dvh" },
  name: { marginBottom: space.lg, flexShrink: 0 },
  error: {
    color: colors["--danger"],
    fontSize: type.label,
    marginTop: space.md,
  },
});
