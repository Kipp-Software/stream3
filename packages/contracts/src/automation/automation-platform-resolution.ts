import { AutomationValueError } from "./automation-value";
import { platformActionCatalog } from "./automation-platform-catalog";
import type { AutomationPlatformOperation } from "./automation-platform";
/** Resolve only explicitly registered normalization rules; ordinary inputs stay unchanged. */
export function resolvePlatformOperation(
  operation: AutomationPlatformOperation,
) {
  const definition = platformActionCatalog[operation.type];
  if (!("normalize" in definition)) return operation;
  const normalize = definition.normalize as (
    operation: AutomationPlatformOperation,
  ) => AutomationPlatformOperation;
  try {
    return normalize(operation);
  } catch (error) {
    throw new AutomationValueError(
      error instanceof Error ? error.message : "Invalid platform operation",
      { cause: error },
    );
  }
}
