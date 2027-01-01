import * as Effect from "effect/Effect";
import { eq, inArray } from "drizzle-orm";
import {
  evaluateVariables,
  type AutomationRuntimeFields,
} from "@stream3/contracts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { metrics, variables } from "../event-schema.ts";
import { automationValues } from "./schema.ts";

/** Read only requested namespaces, inside the caller's admission transaction.
 * Missing values remain absent; provider input cannot impersonate stored values. */
export const readConditionFields = Effect.fn(function* (
  orm: EffectSQLiteNodeDatabase,
  keys: readonly string[],
  current: AutomationRuntimeFields = {},
) {
  const fields: Record<string, AutomationRuntimeFields[string]> = {};
  const globals = keys
    .filter((key) => key.startsWith("global."))
    .map((key) => key.slice(7));
  if (globals.length) {
    const rows = yield* orm
      .select()
      .from(automationValues)
      .where(eq(automationValues.scope, "global"));
    for (const row of rows)
      if (globals.includes(row.key)) fields[`global.${row.key}`] = row.value;
  }
  const metricKeys = keys
    .filter((key) => key.startsWith("metric."))
    .map((key) => key.slice(7));
  const variableKeys = keys
    .filter((key) => key.startsWith("variable."))
    .map((key) => key.slice(9));
  if (metricKeys.length || variableKeys.length) {
    const rows = yield* orm
      .select()
      .from(metrics)
      .where(
        variableKeys.length ? undefined : inArray(metrics.key, metricKeys),
      );
    const readings = Object.fromEntries(rows.map((row) => [row.key, row.json]));
    for (const key of metricKeys)
      if (readings[key]) fields[`metric.${key}`] = readings[key].value;
    if (variableKeys.length) {
      const definitions = yield* orm
        .select()
        .from(variables)
        .where(eq(variables.id, 1))
        .get();
      const values = evaluateVariables(definitions?.json ?? [], readings);
      for (const key of variableKeys)
        if (values[key]) fields[`variable.${key}`] = values[key].value;
    }
  }
  for (const key of keys)
    if (key.startsWith("obs.") && Object.hasOwn(current, key))
      fields[key] = current[key];
  return fields;
});
