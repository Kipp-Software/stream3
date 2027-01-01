import {
  createVariableEvaluator,
  defaultVariables,
  type MetricReading,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { asc, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import type { EventResources } from "../event-resources.ts";
import { metricSources, metrics, variables } from "../event-schema.ts";

export const readSources = (db: EventResources["orm"]) =>
  workflow(
    db
      .select()
      .from(metricSources)
      .orderBy(asc(metricSources.id))
      .all()
      .pipe(Effect.map((rows) => rows.map((row) => row.json))),
  );

export function loadSnapshot(
  db: EventResources["orm"],
  at: number,
  evaluateVariables = createVariableEvaluator(),
) {
  return workflow(
    Effect.gen(function* () {
      let until = Infinity;
      const sources = yield* readSources(db);
      const readings: Record<string, MetricReading> = Object.create(null);
      for (const row of yield* db.select().from(metrics).all()) {
        const metric = row.json;
        const source = sources.find((s) => s.id === metric.sourceId);
        metric.status =
          metric.value === null
            ? "unavailable"
            : metric.origin === "manual"
              ? "fresh"
              : source?.status !== "connected" ||
                  at - metric.receivedAt > metric.staleAfterMs
                ? "stale"
                : "fresh";
        if (metric.status === "fresh" && metric.origin !== "manual")
          until = Math.min(until, metric.receivedAt + metric.staleAfterMs + 1);
        readings[metric.key] = metric;
      }
      const definitions =
        (yield* db.select().from(variables).where(eq(variables.id, 1)).get())
          ?.json ?? defaultVariables;
      const snapshot = {
        sources,
        metrics: readings,
        definitions,
        variables: evaluateVariables(definitions, readings),
      };

      return { snapshot, until };
    }),
  );
}
