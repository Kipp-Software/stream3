import type { PublicationActivation } from "./publication";
import type { AutomationActivation } from "../automation/automation";

/** Object field order is not deployment content; schema decoding may reorder it. */
export function deploymentContent(
  request: PublicationActivation | AutomationActivation,
): string {
  // Retry authorization is transport metadata, not immutable deployment content.
  const content = { ...request };
  if ("preparationAttempt" in content) delete content.preparationAttempt;
  return JSON.stringify(content, (_key, value: unknown) => {
    if (value === null || typeof value !== "object" || Array.isArray(value))
      return value;
    const object = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(object)
        .sort()
        .map((key) => [key, object[key]]),
    );
  });
}
