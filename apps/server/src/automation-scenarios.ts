import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import * as Effect from "effect/Effect";
import { eq, sql } from "drizzle-orm";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type {
  AutomationDraft,
  AutomationScenario,
  AutomationScenarioContent,
  AutomationScenarioResult,
} from "@stream3/contracts";
import { automationPreviewMockable } from "@stream3/contracts";
import {
  automationPlanEntries,
  debugAutomation,
  type ScriptExecutor,
} from "@stream3/live/automation/engine";
import type { EffectApiHandlersFor } from "@stream3/live/api-router";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
const scenarios = sqliteTable("automation_scenarios", {
  id: text().primaryKey(),
  json: text({ mode: "json" }).$type<AutomationScenario>().notNull(),
});
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
function bindings(
  content: AutomationScenarioContent,
  catalog: readonly AutomationDraft[],
) {
  const seen = new Set<string>();
  const action = catalog.find(
    (draft) => draft.definition.id === content.automationId,
  );
  if (!action) throw new RequestError("Scenario action no longer exists", 404);
  const plan = automationPlanEntries(
    action.definition,
    new Map(catalog.map((draft) => [draft.definition.id, draft.definition])),
  );
  return content.fixtures.map((fixture) => {
    const key = `${fixture.automationId}:${fixture.stepIndex}`;
    if (seen.has(key))
      throw new RequestError("Use one mock per authored step", 400);
    seen.add(key);
    const step = catalog.find(
      (draft) => draft.definition.id === fixture.automationId,
    )?.definition.steps[fixture.stepIndex];
    if (!step)
      throw new RequestError("Mock refers to a missing authored step", 409);
    if (
      !plan.some(
        (entry) =>
          entry.source.automationId === fixture.automationId &&
          entry.source.stepIndex === fixture.stepIndex &&
          automationPreviewMockable(entry.step),
      )
    )
      throw new RequestError(
        "Mocks must target an enabled effect step reachable from this action",
        400,
      );
    return {
      automationId: fixture.automationId,
      stepIndex: fixture.stepIndex,
      hash: hash(step),
    };
  });
}
/** SQL-only authoring data: no deployed work, live adapters, or Studio document mutation. */
export const makeAutomationScenarios = Effect.fn(function* (
  db: EffectSQLiteNodeDatabase,
  catalog: () => Effect.Effect<AutomationDraft[], unknown>,
  executeScript?: ScriptExecutor,
) {
  yield* db.run(
    sql`CREATE TABLE IF NOT EXISTS automation_scenarios(id TEXT PRIMARY KEY,json TEXT NOT NULL)`,
  );
  const all = () =>
    db
      .select()
      .from(scenarios)
      .pipe(Effect.map((rows) => rows.map((row) => row.json)));
  const get = (id: string, expectedRevision: number) =>
    Effect.gen(function* () {
      const scenario = (yield* db
        .select()
        .from(scenarios)
        .where(eq(scenarios.id, id))
        .get())?.json;
      if (!scenario || scenario.revision !== expectedRevision)
        throw new RequestError(
          "Scenario changed. Refresh before continuing.",
          409,
        );
      return scenario;
    });
  return {
    "/api/automation-scenarios/list": ({ automationId }) =>
      workflow(
        Effect.gen(function* () {
          const currentHash = hash(yield* catalog());
          return {
            scenarios: (yield* all())
              .filter((s) => s.content.automationId === automationId)
              .map((scenario) => ({
                scenario,
                stale:
                  !!scenario.lastResult &&
                  (scenario.lastResult.status === "stale" ||
                    scenario.lastResult.catalogHash !== currentHash),
              })),
          };
        }),
      ),
    "/api/automation-scenarios/save": ({
      content,
      expectedRevision,
      expectedActionRevision,
    }) =>
      workflow(
        db.transaction(() =>
          Effect.gen(function* () {
            const current = yield* all();
            const previous = current.find((s) => s.content.id === content.id);
            if ((previous?.revision ?? 0) !== expectedRevision)
              throw new RequestError(
                "Scenario changed. Refresh before saving.",
                409,
              );
            if (
              previous &&
              previous.content.automationId !== content.automationId
            )
              throw new RequestError(
                "A scenario cannot move to another action",
                400,
              );
            if (
              !previous &&
              (current.length >= 64 ||
                current.filter(
                  (s) => s.content.automationId === content.automationId,
                ).length >= 16)
            )
              throw new RequestError(
                "Use at most 16 scenarios per action and 64 total",
                409,
              );
            const definitions = yield* catalog();
            const draft = definitions.find(
              (d) => d.definition.id === content.automationId,
            );
            if (!draft || draft.revision !== expectedActionRevision)
              throw new RequestError(
                "Action changed. Save and refresh before binding a scenario.",
                409,
              );
            const scenario: AutomationScenario = {
              content,
              revision: expectedRevision + 1,
              bindings: bindings(content, definitions),
            };
            yield* db
              .insert(scenarios)
              .values({ id: content.id, json: scenario })
              .onConflictDoUpdate({
                target: scenarios.id,
                set: { json: scenario },
              });
            return scenario;
          }),
        ),
      ),
    "/api/automation-scenarios/delete": ({ id, expectedRevision }) =>
      workflow(
        db.transaction(() =>
          Effect.gen(function* () {
            yield* get(id, expectedRevision);
            yield* db.delete(scenarios).where(eq(scenarios.id, id));
            return {};
          }),
        ),
      ),
    "/api/automation-scenarios/run": ({ id, expectedRevision }) =>
      workflow(
        Effect.gen(function* () {
          const snapshot = yield* db.transaction(() =>
            Effect.gen(function* () {
              return {
                scenario: yield* get(id, expectedRevision),
                definitions: yield* catalog(),
              };
            }),
          );
          const { scenario, definitions } = snapshot;
          const draft = definitions.find(
            (d) => d.definition.id === scenario.content.automationId,
          );
          if (!draft)
            throw new RequestError("Scenario action no longer exists", 404);
          const common = {
            scenarioId: id,
            scenarioRevision: scenario.revision,
            actionRevision: draft.revision,
            catalogHash: hash(definitions),
            testedAt: Date.now(),
          };
          const changed = scenario.bindings.some(
            (binding) =>
              hash(
                definitions.find(
                  (d) => d.definition.id === binding.automationId,
                )?.definition.steps[binding.stepIndex] ?? null,
              ) !== binding.hash,
          );
          let result: AutomationScenarioResult;
          if (changed)
            result = {
              ...common,
              status: "stale",
              checks: [
                {
                  passed: false,
                  message:
                    "Mocked steps changed. Review and save the scenario to rebind its mocks.",
                },
              ],
            };
          else {
            const debug = yield* debugAutomation(
              {
                id: draft.definition.id,
                expectedRevision: draft.revision,
                seed: scenario.content.seed,
                startedAt: scenario.content.startedAt,
                fields: scenario.content.fields,
                arguments: scenario.content.arguments,
                fixtures: scenario.content.fixtures,
                from: 0,
                limit: 256,
                breakpoints: [],
              },
              definitions,
              executeScript,
            );
            const checks = scenario.content.expectations.map((expectation) =>
              expectation.type === "completion"
                ? {
                    passed: debug.type === expectation.outcome,
                    message: `Expected ${expectation.outcome}; observed ${debug.type}${debug.type === "failed" ? `: ${debug.message.slice(0, 500)}` : ""}`,
                  }
                : {
                    passed:
                      Object.hasOwn(debug.fields, expectation.field) &&
                      isDeepStrictEqual(
                        debug.fields[expectation.field],
                        expectation.value,
                      ),
                    message: `${expectation.field}: expected ${JSON.stringify(expectation.value).slice(0, 500)}; observed ${Object.hasOwn(debug.fields, expectation.field) ? JSON.stringify(debug.fields[expectation.field]).slice(0, 500) : "missing"}`,
                  },
            );
            if (debug.type === "paused")
              checks.push({
                passed: false,
                message:
                  "Scenario paused: supply all required mocks before testing.",
              });
            result = {
              ...common,
              status: checks.every((c) => c.passed) ? "passed" : "failed",
              checks,
            };
          }
          return yield* db.transaction(() =>
            Effect.gen(function* () {
              const latest = yield* get(id, expectedRevision);
              if (hash(yield* catalog()) !== result.catalogHash)
                result = {
                  ...result,
                  status: "stale",
                  checks: [
                    ...result.checks.slice(0, 64),
                    {
                      passed: false,
                      message: "Saved actions changed while this scenario ran.",
                    },
                  ],
                };
              yield* db
                .update(scenarios)
                .set({ json: { ...latest, lastResult: result } })
                .where(eq(scenarios.id, id));
              return result;
            }),
          );
        }),
      ),
  } satisfies EffectApiHandlersFor<"/api/automation-scenarios/">;
});
