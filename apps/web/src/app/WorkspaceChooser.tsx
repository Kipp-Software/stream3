import * as stylex from "@stylexjs/stylex";
import { useId, useState } from "react";
import {
  ArrowRight,
  Cable,
  PanelsTopLeft,
  Radio,
  Workflow,
} from "lucide-react";
import { ActionGroup } from "../ui/ActionGroup";
import { Button } from "../ui/Button";
import { Checkbox, CheckboxGroup } from "../ui/Checkbox";
import { OperationError } from "../ui/OperationError";
import { SaveStatus } from "../ui/SaveStatus";
import { Text } from "../ui/Text";
import { colors, shape, space, type } from "../ui/tokens.stylex";
import {
  workspaceChoices,
  type WorkspaceChoice,
  type WorkspaceControls,
} from "./preferences";

const options = {
  native: {
    title: "Stream and record with stream3",
    detail: "Use Live to set up sources, mix audio and broadcast or record.",
    icon: Radio,
  },
  overlays: {
    title: "Create and manage overlays",
    detail:
      "Design graphics for stream3 or add them to OBS Studio as browser sources.",
    icon: PanelsTopLeft,
  },
  automations: {
    title: "Automate my stream",
    detail: "Turn chat messages, timers and other events into actions.",
    icon: Workflow,
  },
  "obs-studio": {
    title: "Control OBS Studio",
    detail:
      "Connect OBS Studio to switch scenes and control recordings from automations.",
    icon: Cable,
  },
} satisfies Record<
  WorkspaceChoice,
  { title: string; detail: string; icon: typeof Radio }
>;

export function WorkspaceChooser({
  preferences,
  onPreferences,
  welcome = false,
  onCancel,
}: WorkspaceControls & {
  welcome?: boolean;
  onCancel?: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<WorkspaceChoice[] | null>(null);
  const [failed, setFailed] = useState(false);
  const current = preferences ?? [];
  const selection = draft ?? current;
  const dirty =
    selection.length !== current.length ||
    selection.some((choice) => !current.includes(choice));
  function edit(next: string[]) {
    setDraft(workspaceChoices.filter((choice) => next.includes(choice)));
    setFailed(false);
  }
  function reset() {
    setFailed(false);
    setDraft(null);
  }
  function save(next: readonly WorkspaceChoice[]) {
    if (onPreferences(next)) reset();
    else setFailed(true);
  }
  return (
    <>
      <CheckboxGroup
        label="Workspace choices"
        xstyle={styles.group}
        value={[...selection]}
        onValueChange={edit}
      >
        {workspaceChoices.map((choice) => {
          const { title, detail, icon: Icon } = options[choice];
          const label = id + choice;
          return (
            <label
              key={choice}
              {...stylex.props(
                styles.option,
                selection.includes(choice) && styles.selected,
              )}
            >
              <span {...stylex.props(styles.icon)}>
                <Icon size={18} aria-hidden="true" />
              </span>
              <span {...stylex.props(styles.copy)}>
                <span id={label} {...stylex.props(styles.title)}>
                  {title}
                </span>
                <Text id={label + "-detail"} tone="muted">
                  {detail}
                </Text>
              </span>
              <Checkbox
                value={choice}
                aria-labelledby={label}
                aria-describedby={label + "-detail"}
              />
            </label>
          );
        })}
      </CheckboxGroup>
      {failed && (
        <OperationError message="Couldn’t save these choices on this device. Check local storage and try again." />
      )}
      <div {...stylex.props(styles.actions)}>
        {welcome ? (
          <Button variant="quiet" onClick={() => save([])}>
            Skip for now
          </Button>
        ) : (
          <Text size="small" tone="muted">
            Leave all unchecked to show the full sidebar.
          </Text>
        )}
        <ActionGroup>
          {!welcome && (
            <>
              {!onCancel && preferences !== null && (
                <SaveStatus state={dirty ? "unsaved" : "saved"} />
              )}
              <Button
                variant="quiet"
                onClick={onCancel ?? reset}
                disabled={!onCancel && !dirty}
              >
                {onCancel ? "Cancel" : "Revert"}
              </Button>
            </>
          )}
          <Button
            variant="primary"
            disabled={!dirty}
            onClick={() => save(selection)}
          >
            {welcome ? (
              <>
                Continue <ArrowRight size={14} />
              </>
            ) : (
              "Save choices"
            )}
          </Button>
        </ActionGroup>
      </div>
    </>
  );
}

const styles = stylex.create({
  group: { display: "flex", flexDirection: "column", gap: space.xs },
  option: {
    display: "flex",
    gap: space.xl,
    alignItems: "center",
    borderRadius: shape.panel,
    paddingBlock: space.lg,
    paddingInline: space.lg,
    cursor: "pointer",
    backgroundColor: { default: "transparent", ":hover": colors["--hover"] },
  },
  selected: {
    backgroundColor: {
      default: colors["--raised"],
      ":hover": colors["--hover"],
    },
  },
  icon: { display: "inline-flex", flexShrink: 0, color: colors["--muted"] },
  copy: { display: "grid", gap: 2, minWidth: 0, flex: 1 },
  title: { fontSize: type.title, fontWeight: 560, lineHeight: 1.45 },
  actions: {
    display: "flex",
    gap: space.md,
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    marginTop: space.md,
    paddingTop: space.lg,
  },
});
