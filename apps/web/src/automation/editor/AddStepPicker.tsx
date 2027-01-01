import { isElgatoSetupOperation } from "@stream3/contracts";
import type { AutomationStep } from "@stream3/contracts";
import { Plus } from "lucide-react";
import { AutomationPicker } from "./AutomationPicker";
import { useAutomationAvailability } from "../AutomationCatalogContext";
import { Button } from "../../ui/Button";
import { insertAutomationStep } from "./authoring";
import { stepCatalog } from "./step-catalog";
import { AutomationIcon } from "../appearance";

export function AddStepPicker({
  steps,
  index,
  addElse = false,
  label = "Add step",
  compact = false,
  change,
}: {
  steps: readonly AutomationStep[];
  index: number;
  addElse?: boolean;
  label?: string;
  compact?: boolean;
  change: (steps: AutomationStep[], index: number) => void;
}) {
  // Variants of a step type have the same structural cost. Check each type once.
  const isAvailable = useAutomationAvailability();
  const available = new Map<AutomationStep["type"], boolean>();
  const options = stepCatalog.filter((item) => {
    if (!isAvailable(item)) return false;
    const step = item.create();
    if (step.type === "elgato" && isElgatoSetupOperation(step.operation.type))
      return false;
    if (!available.has(step.type))
      available.set(
        step.type,
        insertAutomationStep(steps, index, step, addElse) !== null,
      );
    return available.get(step.type);
  });
  return (
    <AutomationPicker
      kind="action"
      label={label}
      fallback="Add step"
      options={options}
      optionIcon={(choice) => (
        <AutomationIcon kind={{ entity: "step", type: choice.create().type }} />
      )}
      disabled={options.length === 0}
      actionTrigger={
        <Button
          data-no-drag
          size={compact ? "icon" : "small"}
          variant="quiet"
          title={label}
        >
          <Plus size={13} />
          {!compact && "Add step"}
        </Button>
      }
      onSelect={(item) => {
        const next = insertAutomationStep(steps, index, item.create(), addElse);
        if (next) change(next.steps, next.index);
      }}
    />
  );
}
