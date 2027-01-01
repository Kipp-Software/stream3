import { Fragment } from "react";
import { boundInput } from "./BoundInput";
import type { StepBinding } from "@stream3/contracts";
import {
  connectorNumberBounds,
  isStudioInventory,
  type ConnectorOperation,
} from "@stream3/contracts";
import { CheckboxField } from "../../ui/Checkbox";
import { Field } from "../../ui/Field";
import { NumberField } from "../../ui/NumberField";
import { Select } from "../../ui/Select";
import { TemplateInput } from "./TemplateInput";

const labels: Record<string, string> = {
  positionX: "Horizontal position",
  positionY: "Vertical position",
  rotation: "Rotation (degrees)",
  size: "Size",
  timeInSeconds: "Move duration (seconds)",
  relative: "Relative to current position",
  colorR: "Red",
  colorG: "Green",
  colorB: "Blue",
  colorA: "Opacity",
  exactName: "Exact name",
  lightingMix: "Tint influence (0–1)",
  fadeTime: "Fade in (seconds)",
  meshFilter: "Match meshes by",
  meshTargets: "Mesh targets (one per line)",
  effectId: "Effect ID",
  mediaSource: "Local media file URL",
  boardId: "Soundboard ID",
  soundId: "Sound ID",
  audioSwitch: "Audio switch",
  expectedActive: "Expected switch is on",
  voicePool: "Voice collection",
  channelId: "Channel ID",
  voice: "Voice alias",
  message: "Message",
  badWordFilter: "Filter bad words",
  speakingMode: "Speaking mode",
  modelId: "Avatar ID",
  hotkeyId: "Hotkey ID",
  expressionFile: "Expression file",
  sceneId: "Scene ID",
  layerId: "Layer ID",
  trackId: "Audio track ID",
  visible: "Visible",
  muted: "Muted",
  voiceId: "Voice ID",
  expectedVoiceId: "Only if current voice ID matches (optional)",
  scene: "Scene name or ID",
  display: "Output",
  group: "Group name or ID",
  mode: "Visibility",
  filter: "Filter name",
  matchBy: "Match item by",
  itemKey: "Item ID or exact title",
  viewerId: "Viewer ID",
  source: "Source name or ID",
  url: "Browser URL",
  text: "Text",
  title: "Stream title",
  username: "Username",
  messageId: "Message ID",
  word: "Word",
  page: "Page",
  amount: "Amount",
  degrees: "Rotation",
  menuId: "Tip menu ID",
  itemId: "Item ID",
  goalId: "Goal ID",
  milestoneId: "Milestone ID",
  list: "Audience",
  axis: "Flip axis",
  state: "State",
};
const choices: Record<string, readonly string[]> = {
  meshFilter: ["name", "name-contains", "tag", "tag-contains", "number"],
  audioSwitch: ["voice", "monitor", "background", "microphone", "soundboard"],
  voicePool: ["all", "free", "favorites", "custom"],
  display: ["any", "horizontal", "vertical"],
  mode: ["show", "hide", "random"],
  matchBy: ["id", "title"],
  speakingMode: ["all", "command"],
  list: ["moderators", "followers", "subscribers"],
  axis: ["horizontal", "vertical"],
  state: ["on", "off", "toggle"],
};

const audioChoices: Record<string, string> = {
  voice: "Voice changer",
  monitor: "Hear myself",
  microphone: "Mute microphone",
  background: "Background effects",
  soundboard: "Mute sounds for me",
};
const axes = ["positionX", "positionY", "rotation", "size"] as const;

// Use the selected operation's own keys. Changing a field never reconstructs
// the rest of the draft or sends a request to the connected application.
export function ConnectorFields({
  bindings,
  operation,
  change,
}: {
  bindings?: readonly StepBinding[];
  operation: ConnectorOperation;
  change: (operation: ConnectorOperation) => void;
}) {
  const expected = boundInput(
    bindings,
    "expectedActive",
    labels.expectedActive,
  );
  const name = boundInput(bindings, "exactName", labels.exactName);
  return (
    <>
      {operation.type === "voicemod-switch-state" &&
        (expected ?? (
          <CheckboxField
            label="Require an expected switch state"
            checked={operation.expectedActive !== undefined}
            onCheckedChange={(enabled) => {
              const next = { ...operation };
              if (enabled) next.expectedActive = false;
              else delete next.expectedActive;
              change(next);
            }}
          />
        ))}
      {isStudioInventory(operation) &&
        (name ?? (
          <CheckboxField
            label="Find one item by exact name"
            checked={operation.exactName !== undefined}
            onCheckedChange={(enabled) => {
              const next = { ...operation };
              if (enabled) next.exactName = "";
              else delete next.exactName;
              change(next);
            }}
          />
        ))}
      {operation.type === "vtube-move" &&
        axes.map((key) => {
          const label = labels[key];
          const value = operation[key];
          const bound = boundInput(bindings, key, label);
          if (bound) return bound;
          return (
            <Fragment key={key}>
              <CheckboxField
                label={"Set " + label.toLowerCase()}
                checked={value !== undefined}
                onCheckedChange={(enabled) => {
                  const next = { ...operation };
                  if (enabled) next[key] = 0;
                  else delete next[key];
                  change(next);
                }}
              />
              {value !== undefined && (
                <NumberField
                  label={label}
                  value={value}
                  unit=""
                  {...connectorNumberBounds(key)}
                  change={(v) => change({ ...operation, [key]: v })}
                />
              )}
            </Fragment>
          );
        })}
      {Object.entries(operation).map(([key, value]) => {
        if (
          operation.type === "vtube-move" &&
          axes.some((axis) => axis === key)
        )
          return null;
        if (
          key === "type" ||
          (key === "exactName" && name) ||
          (key === "expectedActive" && expected)
        )
          return null;
        const label = labels[key] ?? key;
        const bound = boundInput(bindings, key, label);
        if (bound) return bound;
        if (operation.type === "vtube-tint-meshes" && key === "meshTargets")
          return (
            <Field key={key} label={label}>
              <TemplateInput
                label={label}
                multiline
                value={operation.meshTargets.join("\n")}
                onChange={(next) =>
                  change({ ...operation, meshTargets: next.split("\n") })
                }
              />
            </Field>
          );
        const update = (next: string | number | boolean) =>
          change({ ...operation, [key]: next });
        if (typeof value === "boolean")
          return (
            <CheckboxField
              key={key}
              checked={value}
              label={
                key === "paused"
                  ? "Pause recording"
                  : operation.type === "desktop-record"
                    ? "Record"
                    : operation.type === "desktop-stream"
                      ? "Stream"
                      : (labels[key] ?? "Enabled")
              }
              onCheckedChange={update}
            />
          );
        if (typeof value === "number")
          return (
            <NumberField
              key={key}
              label={label}
              value={value}
              unit={key === "degrees" ? "°" : ""}
              {...connectorNumberBounds(key)}
              change={update}
            />
          );
        if (typeof value !== "string") return null;
        return (
          <Field key={key} label={label} layout="row">
            {choices[key] ? (
              <Select
                value={value}
                options={choices[key].map((value) => ({
                  value,
                  label:
                    key === "audioSwitch"
                      ? audioChoices[value]
                      : value[0].toUpperCase() +
                        value.slice(1).replaceAll("-", " "),
                }))}
                onValueChange={update}
              />
            ) : (
              <TemplateInput label={label} value={value} onChange={update} />
            )}
          </Field>
        );
      })}
    </>
  );
}
