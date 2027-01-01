import type { AutomationRun } from "@stream3/contracts";
import type { automationDefinitions } from "../event-schema.ts";
import { RequestError } from "@stream3/workflows/errors";

type Definition = typeof automationDefinitions.$inferSelect;

/** Freeze the reachable queued-call graph inside the admission transaction.
 * Inline calls are already expanded in each deployed plan. Store each queued
 * dependency once, including disabled targets, so later deployment cannot alter it. */
export function pinQueuedDependencies(
  plan: NonNullable<Definition["deployed"]>,
  catalog: readonly Definition[],
): AutomationRun["dependencies"] {
  const result: AutomationRun["dependencies"] = [];
  const seen = new Set<string>();
  const visit = (entries: NonNullable<Definition["deployed"]>) => {
    for (const { step } of entries) {
      if (step.type !== "enqueue" || seen.has(step.automationId)) continue;
      seen.add(step.automationId);
      const child = catalog.find((item) => item.id === step.automationId);
      if (!child)
        throw new RequestError("Missing queued action in deployment", 409);
      result.push({ definition: child.json, plan: child.deployed });
      if (child.deployed) visit(child.deployed);
    }
  };
  visit(plan);
  if (
    result.length > 100 ||
    Buffer.byteLength(JSON.stringify(result)) > 2 * 1024 * 1024
  )
    throw new RequestError(
      "Queued action dependencies exceed admission limits",
      422,
    );
  return result;
}
