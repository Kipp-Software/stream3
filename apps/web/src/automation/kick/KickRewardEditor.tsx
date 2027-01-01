import { useRef } from "react";
import {
  kickRewardOperationError,
  type KickRewardOperation,
  type KickRewardSettings,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
type Operation = Extract<KickRewardOperation, { type: "reward-configure" }>;
export function KickRewardEditor({
  operation: op,
  change,
}: {
  operation: Operation;
  change: (op: Operation) => void;
}) {
  const remembered = useRef<KickRewardSettings>({
    title: "",
    prompt: "",
    cost: 500,
    backgroundColor: "#00e701",
    ...op.settings,
  });
  const set = <K extends keyof KickRewardSettings>(
    key: K,
    value: KickRewardSettings[K],
  ) => {
    const settings = { ...op.settings };
    if (value === undefined) {
      remembered.current = { ...remembered.current, [key]: settings[key] };
      delete settings[key];
    } else settings[key] = value;
    change({ ...op, settings });
  };
  const error = kickRewardOperationError(op);
  return (
    <>
      {(
        [
          ["title", "Title"],
          ["prompt", "Description"],
          ["cost", "Cost"],
          ["backgroundColor", "Background color"],
        ] as const
      ).map(([key, label]) => (
        <div key={key}>
          <Field label={label} layout="row" xstyle={automationForm.field}>
            <Select
              aria-label={`${label} update`}
              value={op.settings[key] === undefined ? "unchanged" : "set"}
              options={[
                { value: "unchanged", label: "Unchanged" },
                { value: "set", label: "Set" },
              ]}
              onValueChange={(value) =>
                set(
                  key,
                  value === "unchanged"
                    ? undefined
                    : (remembered.current[key] ?? ""),
                )
              }
            />
          </Field>
          {op.settings[key] !== undefined && (
            <Field
              label={`${label} value`}
              layout="row"
              xstyle={automationForm.field}
            >
              <TemplateInput
                label={`Reward ${label.toLowerCase()}`}
                value={String(op.settings[key])}
                multiline={key === "prompt"}
                onChange={(value) => set(key, value)}
              />
            </Field>
          )}
        </div>
      ))}
      {(
        [
          ["enabled", "Enabled"],
          ["paused", "Paused"],
          ["userInputRequired", "Require viewer input"],
          ["skipRequestQueue", "Skip request queue"],
        ] as const
      ).map(([key, label]) => (
        <Field
          key={key}
          label={label}
          layout="row"
          xstyle={automationForm.field}
        >
          <Select
            aria-label={`${label} update`}
            value={
              op.settings[key] === undefined
                ? "unchanged"
                : String(op.settings[key])
            }
            options={[
              { value: "unchanged", label: "Unchanged" },
              { value: "true", label: "Yes" },
              { value: "false", label: "No" },
            ]}
            onValueChange={(value) =>
              set(key, value === "unchanged" ? undefined : value === "true")
            }
          />
        </Field>
      ))}
      {error && (
        <Text as="output" tone="danger" size="small">
          {error}
        </Text>
      )}
    </>
  );
}
