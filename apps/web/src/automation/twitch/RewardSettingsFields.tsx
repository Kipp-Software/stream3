import type { TwitchRewardBaselineSettings } from "@stream3/contracts";
import { CheckboxField } from "../../ui/Checkbox";
import { Field, Input } from "../../ui/Field";
import { NumberField } from "../../ui/NumberField";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";

export const defaultTwitchRewardSettings: TwitchRewardBaselineSettings = {
  title: "New reward",
  prompt: "",
  cost: 500,
  background_color: "#9147FF",
  is_enabled: true,
  is_user_input_required: false,
  is_paused: false,
  should_redemptions_skip_request_queue: false,
  is_max_per_stream_enabled: false,
  max_per_stream: 0,
  is_max_per_user_per_stream_enabled: false,
  max_per_user_per_stream: 0,
  is_global_cooldown_enabled: false,
  global_cooldown_seconds: 0,
};

export function RewardSettingsFields({
  value,
  change,
  additionalOnly = false,
}: {
  value: TwitchRewardBaselineSettings;
  change: (value: TwitchRewardBaselineSettings) => void;
  additionalOnly?: boolean;
}) {
  return (
    <>
      {!additionalOnly && (
        <>
          <Field label="Title" layout="row" xstyle={automationForm.field}>
            <TemplateInput
              label="Reward settings title"
              value={value.title}
              onChange={(title) => change({ ...value, title })}
            />
          </Field>
          <Field label="Prompt" layout="row" xstyle={automationForm.field}>
            <TemplateInput
              label="Reward settings prompt"
              multiline
              value={value.prompt}
              onChange={(prompt) => change({ ...value, prompt })}
            />
          </Field>
          <NumberField
            label="Cost"
            unit="points"
            min={1}
            max={Number.MAX_SAFE_INTEGER}
            step={1}
            value={value.cost}
            change={(cost) => change({ ...value, cost })}
            xstyle={automationForm.number}
          />
        </>
      )}
      <Field label="Background" layout="row" xstyle={automationForm.field}>
        <Input
          aria-label="Reward background color"
          maxLength={7}
          value={value.background_color}
          onChange={(event) =>
            change({ ...value, background_color: event.target.value })
          }
        />
      </Field>
      {(
        [
          ["is_enabled", "Enabled"],
          ["is_paused", "Paused"],
          ["is_user_input_required", "Require viewer input"],
          [
            "should_redemptions_skip_request_queue",
            "Automatically fulfill in Twitch",
          ],
        ] as const
      )
        .filter(
          ([key]) =>
            !additionalOnly || (key !== "is_enabled" && key !== "is_paused"),
        )
        .map(([key, label]) => (
          <CheckboxField
            key={key}
            label={label}
            checked={value[key]}
            onCheckedChange={(checked) => change({ ...value, [key]: checked })}
          />
        ))}
      {(
        [
          [
            "is_max_per_stream_enabled",
            "max_per_stream",
            "Limit redemptions per stream",
            "Per stream",
            "redemptions",
            Number.MAX_SAFE_INTEGER,
          ],
          [
            "is_max_per_user_per_stream_enabled",
            "max_per_user_per_stream",
            "Limit redemptions per viewer",
            "Per viewer",
            "redemptions",
            Number.MAX_SAFE_INTEGER,
          ],
          [
            "is_global_cooldown_enabled",
            "global_cooldown_seconds",
            "Use global cooldown",
            "Cooldown",
            "seconds",
            604800,
          ],
        ] as const
      ).map(([flag, key, label, numberLabel, unit, max]) => (
        <div key={flag}>
          <CheckboxField
            label={label}
            checked={value[flag]}
            onCheckedChange={(checked) =>
              change({
                ...value,
                [flag]: checked,
                [key]: checked
                  ? Math.max(1, Math.min(max, value[key]))
                  : value[key],
              })
            }
          />
          <NumberField
            label={numberLabel}
            unit={unit}
            min={value[flag] ? 1 : 0}
            max={value[flag] ? max : Number.MAX_SAFE_INTEGER}
            step={1}
            value={value[key]}
            change={(amount) => change({ ...value, [key]: amount })}
            xstyle={automationForm.number}
          />
        </div>
      ))}
    </>
  );
}
