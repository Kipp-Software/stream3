import {
  platformActionCatalog,
  type PlatformExecutionMode,
} from "./automation-platform-catalog";
import type { AutomationPlatformOperation } from "./automation-platform";
type Catalog = typeof platformActionCatalog;
export type PreparedPlatformOperation = {
  [K in keyof Catalog]: {
    [
      P in keyof Catalog[K]["execution"]
    ]: Catalog[K]["execution"][P] extends "prepared"
      ? Extract<AutomationPlatformOperation, { type: K }> & { provider: P }
      : never;
  }[keyof Catalog[K]["execution"]];
}[keyof Catalog];

/** Every schema-supported pair must declare a mode. Fail closed if a caller bypasses validation. */
export function platformExecutionMode(
  operation: AutomationPlatformOperation,
): PlatformExecutionMode {
  if (!Object.hasOwn(platformActionCatalog, operation.type))
    throw new Error("Unsupported platform operation.");
  const modes: Readonly<Record<string, PlatformExecutionMode>> =
    platformActionCatalog[operation.type].execution;
  if (!Object.hasOwn(modes, operation.provider))
    throw new Error("Unsupported platform operation.");
  return modes[operation.provider];
}

export function isPreparedPlatformOperation(
  operation: AutomationPlatformOperation,
): operation is PreparedPlatformOperation {
  return platformExecutionMode(operation) === "prepared";
}
