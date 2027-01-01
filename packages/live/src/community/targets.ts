import { publishedTriggerId } from "../automation/trigger-identity.ts";
import { createHash } from "node:crypto";
import type {
  CommunityConfiguration,
  AutomationRuntimeFields,
  CommunitySetting,
  AutomationRun,
} from "@stream3/contracts";
import {
  isCallableManualTrigger,
  validateCommunitySetting,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import type { automationDefinitions } from "../event-schema.ts";
type Row = typeof automationDefinitions.$inferSelect;
type Choice = NonNullable<CommunityConfiguration["targets"]>[number];
export type Target = { choice: Choice; id: string; triggerId: string };
export type Slot = Extract<CommunitySetting, { type: "action" | "timer" }>;
export type Selection = Pick<
  NonNullable<AutomationRun["communityCall"]>,
  "caller" | "callerRevision" | "appId" | "slot"
>;
export const changedTarget = () =>
  new RequestError(
    "The selected action, timer or calling app changed. Review the target in Apps and save settings again.",
    409,
  );

export function validateParameters(
  slot: Slot,
  parameters: AutomationRuntimeFields,
) {
  if (slot.type !== "action") throw changedTarget();
  for (const key of Object.keys(parameters))
    if (!slot.parameters.some((p) => p.key === key))
      throw new RequestError("Unknown action parameter", 422);
  for (const field of slot.parameters) {
    const value = parameters[field.key];
    if (value === undefined && !field.required) continue;
    try {
      if (
        typeof value !== "string" &&
        typeof value !== "number" &&
        typeof value !== "boolean"
      )
        throw changedTarget();
      validateCommunitySetting(field, value);
    } catch {
      throw new RequestError("Check the action parameter " + field.label, 422);
    }
  }
}

// Review only operator-created deployments. App-owned actions can require an
// owner confirmation, pairing or special authority, none of which can transfer.
// Include queued dependencies in the review and reject a path back into an app.
export function targetCatalog(
  rows: readonly Row[],
  owners: ReadonlyMap<string, string>,
) {
  const result: Target[] = [];
  const definitions = new Map(rows.map((r) => [r.id, r]));
  const hashes = new Map<string, string>();
  for (const row of rows) {
    const definition = row.json.definition;
    if (!row.json.enabled || !row.deployed || owners.has(row.id)) continue;
    if (
      !definition.triggers.some(
        (t) =>
          t.type === "timer" || t.type === "cron" || isCallableManualTrigger(t),
      )
    )
      continue;
    const seen = new Set<string>(),
      effects = new Set<string>(),
      stack = new Set<string>();
    function visit(item: Row | undefined): boolean {
      if (
        !item?.deployed ||
        !item.json.enabled ||
        owners.has(item.id) ||
        stack.has(item.id) ||
        stack.size >= 8
      )
        return false;
      if (seen.has(item.id)) return true;
      if (seen.size > 100) return false;
      seen.add(item.id);
      stack.add(item.id);
      for (const { step, source } of item.deployed) {
        if (owners.has(source.automationId)) return false;
        if (
          step.type === "enqueue" &&
          !visit(definitions.get(step.automationId))
        )
          return false;
        if (step.type === "script") {
          effects.add("Script");
          for (const grant of step.capabilities.operations)
            effects.add(grant.id);
          for (const grant of step.capabilities.variables)
            effects.add(
              (grant.write ? "Write " : "Read ") +
                grant.scope +
                " " +
                grant.keyPrefix,
            );
        } else if (
          "operation" in step &&
          typeof step.operation === "object" &&
          step.operation &&
          "type" in step.operation
        )
          effects.add(step.type + "." + String(step.operation.type));
        else effects.add(step.type);
      }
      stack.delete(item.id);
      if (!hashes.has(item.id))
        hashes.set(
          item.id,
          createHash("sha256")
            .update(
              JSON.stringify([item.id, item.json.revision, item.deployed]),
            )
            .digest("hex"),
        );
      return true;
    }
    if (!visit(row)) continue;
    const dependencies = [...seen].map((id) => hashes.get(id));
    const add = (type: Choice["type"], index: number, description: string) => {
      if (result.length >= 2048) return;
      const triggerId =
        type === "timer" ? publishedTriggerId(definition.triggers[index]) : "";
      const value = createHash("sha256")
        .update(JSON.stringify([type, triggerId, dependencies]))
        .digest("hex");
      const summary = [...effects].sort();
      if (summary.length > 40)
        summary.splice(
          40,
          summary.length,
          "Review remaining steps in Automations",
        );
      result.push({
        id: row.id,
        triggerId,
        choice: {
          type,
          value,
          name: definition.name + " · " + description + " · " + row.id,
          queue: definition.queue,
          revision: row.json.revision,
          effects: summary,
        },
      });
    };
    if (definition.triggers.some(isCallableManualTrigger))
      add("action", -1, "Manual");
    for (const [index, t] of definition.triggers.entries()) {
      if (t.type === "timer")
        add("timer", index, "Timer " + (index + 1) + " · " + t.seconds + "s");
      if (t.type === "cron")
        add(
          "timer",
          index,
          "Schedule " + (index + 1) + " · " + t.expression + " " + t.timezone,
        );
    }
  }
  return result;
}
