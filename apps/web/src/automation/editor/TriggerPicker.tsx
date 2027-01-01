import {
  triggerConnection,
  withTriggerConnection,
} from "../obs/ObsConnectionSelect";
import type { ReactElement } from "react";
import { AutomationIcon } from "../appearance";
import {
  automationTriggerChoices,
  type AutomationDefinition,
  type ApiOutput,
} from "@stream3/contracts";
import { AutomationPicker } from "./AutomationPicker";
import { useAutomationAvailability } from "../AutomationCatalogContext";
type Trigger = AutomationDefinition["triggers"][number];
export function TriggerPicker({
  catalog,
  trigger,
  label,
  actionTrigger,
  disabled,
  onSelect,
}: {
  catalog: ApiOutput<"/api/automations/catalog"> | null;
  trigger?: Trigger;
  label: string;
  actionTrigger?: ReactElement;
  disabled?: boolean;
  onSelect: (trigger: Trigger) => void;
}) {
  const available = useAutomationAvailability();
  const choices = automationTriggerChoices(catalog?.events ?? []);
  const selected = trigger && choices.find((choice) => choice.matches(trigger));
  return (
    <AutomationPicker
      kind="trigger"
      label={label}
      actionTrigger={actionTrigger}
      disabled={disabled}
      value={selected || undefined}
      fallback={
        trigger?.type === "event"
          ? `${trigger.source} › ${trigger.event}`
          : (trigger?.type ?? "Choose trigger")
      }
      icon={
        trigger && (
          <AutomationIcon kind={{ entity: "trigger", type: trigger.type }} />
        )
      }
      optionIcon={(choice) => (
        <AutomationIcon
          kind={{ entity: "trigger", type: choice.create().type }}
        />
      )}
      options={choices.filter(available)}
      onSelect={(choice) => {
        if (!selected || choice.key !== selected.key)
          onSelect({
            ...withTriggerConnection(
              choice.create(),
              trigger && triggerConnection(trigger),
            ),
            triggerId: crypto.randomUUID(),
            ...(trigger?.enabled === undefined
              ? {}
              : { enabled: trigger.enabled }),
          });
      }}
    />
  );
}
