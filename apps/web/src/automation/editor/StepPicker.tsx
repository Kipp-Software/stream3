import {
  isElgatoSetupOperation,
  automationStepChoice,
  changeAutomationStepChoice,
  stepCatalog,
  type AutomationStep,
} from "@stream3/contracts";
import { AutomationPicker } from "./AutomationPicker";
import { useAutomationAvailability } from "../AutomationCatalogContext";
import {
  isAutomationBlock,
  isAutomationMarker,
  replaceAutomationStep,
} from "./authoring";
import { AutomationIcon, stepAppearance } from "../appearance";
export function StepPicker({
  step,
  steps,
  index,
  change,
}: {
  step: AutomationStep;
  steps: readonly AutomationStep[];
  index: number;
  change: (steps: AutomationStep[]) => void;
}) {
  const available = useAutomationAvailability();
  const selected = automationStepChoice(step);
  const appearance = stepAppearance[step.type];
  const structural = new Map<AutomationStep["type"], boolean>();
  const options = stepCatalog.filter((item) => {
    if (!available(item)) return false;
    const candidate = item.create();
    if (
      candidate.type === "elgato" &&
      isElgatoSetupOperation(candidate.operation.type)
    )
      return false;
    if (!structural.has(candidate.type))
      structural.set(
        candidate.type,
        replaceAutomationStep(steps, index, candidate) !== null,
      );
    return structural.get(candidate.type);
  });
  return (
    <AutomationPicker
      kind="action"
      label={`Step ${index + 1} action`}
      value={selected}
      fallback={appearance.label}
      icon={<AutomationIcon kind={{ entity: "step", type: step.type }} />}
      optionIcon={(choice) => (
        <AutomationIcon kind={{ entity: "step", type: choice.create().type }} />
      )}
      disabled={isAutomationBlock(step.type) || isAutomationMarker(step.type)}
      options={options}
      onSelect={(item) => {
        if (item.key === selected?.key) return;
        const next = replaceAutomationStep(
          steps,
          index,
          changeAutomationStepChoice(step, item),
        );
        if (next) change(next);
      }}
    />
  );
}
