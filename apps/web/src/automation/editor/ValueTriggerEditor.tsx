import {
  automationValueTarget,
  type AutomationDefinition,
  type AutomationValueTarget,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { NumberField } from "../../ui/NumberField";
import { automationForm } from "../form.styles";
type Trigger = Extract<
  AutomationDefinition["triggers"][number],
  { type: "value" }
>;
export function ValueTriggerEditor({
  trigger,
  change,
}: {
  trigger: Trigger;
  change: (value: Trigger) => void;
}) {
  const target = automationValueTarget(trigger.scope);
  const setTarget = (scope: AutomationValueTarget) =>
    change({ ...trigger, scope });
  return (
    <>
      <Field label="Scope" layout="row" xstyle={automationForm.field}>
        <Select
          aria-label="Variable scope"
          value={target.type}
          options={[
            { value: "global", label: "Global" },
            { value: "viewer", label: "Viewer" },
          ]}
          onValueChange={(type) =>
            setTarget(
              type === "viewer"
                ? {
                    type: "viewer",
                    persistence: target.persistence,
                    platform: "any",
                    userId: "",
                    userLogin: "",
                  }
                : {
                    type: "global",
                    persistence:
                      target.persistence === "broadcast"
                        ? "saved"
                        : target.persistence,
                  },
            )
          }
        />
      </Field>
      <Field label="Storage" layout="row" xstyle={automationForm.field}>
        <Select
          aria-label="Variable storage"
          value={target.persistence}
          options={[
            ...(target.type === "viewer" && target.platform !== "joysticktv"
              ? [{ value: "broadcast", label: "This stream" }]
              : []),
            { value: "either", label: "Saved or temporary" },
            { value: "saved", label: "Saved" },
            { value: "temporary", label: "Temporary" },
          ]}
          onValueChange={(persistence) =>
            target.type === "viewer" && persistence === "broadcast"
              ? setTarget({ ...target, persistence })
              : (persistence === "saved" ||
                  persistence === "temporary" ||
                  persistence === "either") &&
                setTarget({ ...target, persistence })
          }
        />
      </Field>
      {target.type === "viewer" && (
        <>
          <Field label="Platform" layout="row" xstyle={automationForm.field}>
            <Select
              aria-label="Viewer platform"
              value={target.platform}
              options={[
                { value: "any", label: "Any platform" },
                { value: "twitch", label: "Twitch" },
                { value: "youtube", label: "YouTube" },
                { value: "kick", label: "Kick" },
                ...(target.persistence === "broadcast"
                  ? []
                  : [{ value: "joysticktv", label: "JoystickTV" }]),
              ]}
              onValueChange={(platform) =>
                setTarget({
                  ...target,
                  platform: platform as typeof target.platform,
                })
              }
            />
          </Field>
          <Field label="User ID" layout="row" xstyle={automationForm.field}>
            <Input
              aria-label="Viewer user ID"
              value={target.userId}
              placeholder="Any viewer"
              maxLength={200}
              onChange={(e) => setTarget({ ...target, userId: e.target.value })}
            />
          </Field>
          <Field label="Login" layout="row" xstyle={automationForm.field}>
            <Input
              aria-label="Viewer login"
              value={target.userLogin}
              placeholder="Any login"
              maxLength={200}
              onChange={(e) =>
                setTarget({ ...target, userLogin: e.target.value })
              }
            />
          </Field>
        </>
      )}
      <Field label="Key" layout="row" xstyle={automationForm.field}>
        <Input
          aria-label="Variable key"
          value={trigger.key}
          placeholder="Any variable"
          maxLength={100}
          onChange={(e) => change({ ...trigger, key: e.target.value })}
        />
      </Field>
      <Field label="When" layout="row" xstyle={automationForm.field}>
        <Select
          aria-label="Variable change"
          value={
            trigger.match.type === "crosses"
              ? trigger.match.direction
              : trigger.match.type
          }
          options={[
            { value: "changed", label: "Any change" },
            { value: "created", label: "Created" },
            { value: "updated", label: "Updated" },
            { value: "deleted", label: "Deleted" },
            { value: "above", label: "Crosses above" },
            { value: "below", label: "Crosses below" },
          ]}
          onValueChange={(value) =>
            change({
              ...trigger,
              match:
                value === "above" || value === "below"
                  ? {
                      type: "crosses",
                      direction: value,
                      threshold:
                        trigger.match.type === "crosses"
                          ? trigger.match.threshold
                          : 0,
                    }
                  : {
                      type: value as
                        | "changed"
                        | "created"
                        | "updated"
                        | "deleted",
                    },
            })
          }
        />
      </Field>
      {trigger.match.type === "crosses" && (
        <NumberField
          xstyle={automationForm.number}
          label="Threshold"
          min={-Number.MAX_SAFE_INTEGER}
          max={Number.MAX_SAFE_INTEGER}
          unit=""
          value={trigger.match.threshold}
          step={1}
          change={(threshold) => {
            if (trigger.match.type === "crosses")
              change({ ...trigger, match: { ...trigger.match, threshold } });
          }}
        />
      )}
    </>
  );
}
