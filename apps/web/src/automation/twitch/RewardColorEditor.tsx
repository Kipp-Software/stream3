import { useRef } from "react";
import type { TwitchRewardColorOperation } from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
export function RewardColorEditor({
  color,
  change,
}: {
  color: TwitchRewardColorOperation["color"];
  change: (color: TwitchRewardColorOperation["color"]) => void;
}) {
  const previousHex = useRef(color.type === "hex" ? color.value : "#9146FF");
  return (
    <>
      <Field label="Color mode" layout="row" xstyle={automationForm.field}>
        <Select
          value={color.type}
          options={[
            { value: "hex", label: "Hex color" },
            { value: "random", label: "Random" },
          ]}
          onValueChange={(type) => {
            if (type === "random") {
              if (color.type === "hex") previousHex.current = color.value;
              change({ type: "random" });
            } else change({ type: "hex", value: previousHex.current });
          }}
        />
      </Field>
      {color.type === "hex" && (
        <Field label="Color" layout="row" xstyle={automationForm.field}>
          <TemplateInput
            label="Color"
            value={color.value}
            onChange={(value) => change({ type: "hex", value })}
          />
        </Field>
      )}
    </>
  );
}
