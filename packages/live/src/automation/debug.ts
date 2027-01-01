import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import * as Deferred from "effect/Deferred";
import {
  automationPreviewMockable,
  type AutomationDebugRequest,
  type AutomationDebugResult,
  type AutomationDebugCatalog,
  type AutomationRun,
  type AutomationRuntimeFields,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { actionArguments } from "./arguments.ts";
import { automationPlanEntries } from "./plan.ts";
import { executeAutomation } from "./runner.ts";
import type { ScriptExecutor } from "./script-protocol.ts";

/** Bounded prefix replay using the production interpreter and an in-memory
 * journal. Only the host can supply an isolated TypeScript executor. */
export function debugAutomation(
  input: AutomationDebugRequest,
  catalog: AutomationDebugCatalog,
  executeScript?: ScriptExecutor,
) {
  return workflow(
    Effect.gen(function* () {
      const catalogHash = createHash("sha256")
        .update(JSON.stringify(catalog))
        .digest("hex");
      if (input.catalogHash && input.catalogHash !== catalogHash)
        return yield* Effect.fail(
          new RequestError("Saved actions changed. Restart the preview.", 409),
        );
      const draft = catalog.find((entry) => entry.definition.id === input.id);
      if (!draft || draft.revision !== input.expectedRevision)
        return yield* Effect.fail(
          new RequestError(
            "Action changed. Save and restart the preview.",
            409,
          ),
        );
      const args = yield* actionArguments(
        draft.definition.argumentSchema,
        input.arguments,
      );
      const plan = automationPlanEntries(
        draft.definition,
        new Map(
          catalog.map((entry) => [entry.definition.id, entry.definition]),
        ),
      );
      let run: AutomationRun = {
        id: input.seed,
        automationId: input.id,
        name: draft.definition.name,
        revision: draft.revision,
        queue: draft.definition.queue,
        createdAt: input.startedAt,
        updatedAt: input.startedAt,
        startedAt: input.startedAt,
        status: "running",
        dryRun: true,
        cancelRequested: false,
        dependencies: [],
        steps: plan.map((entry) => entry.step),
        sources: plan.map((entry) => entry.source),
        log: [],
        previewValues: input.fields,
        ...(args && { arguments: args }),
        input: {
          id: input.seed,
          type: "manual",
          source: "preview-debugger",
          event: "manual",
          userId: "",
          fields: {},
        },
      };
      const fixtureKeys = input.fixtures.map(
        (fixture) => `${fixture.automationId}:${fixture.stepIndex}`,
      );
      if (new Set(fixtureKeys).size !== fixtureKeys.length)
        return yield* Effect.fail(
          new RequestError("Use one mock per authored step", 400),
        );
      const fixtures = new Map(
        input.fixtures.map((fixture, index) => [
          fixtureKeys[index],
          fixture.outcome,
        ]),
      );
      const outcome = (index: number) => {
        const source = plan[index].source;
        return fixtures.get(`${source.automationId}:${source.stepIndex}`);
      };
      let executed = 0;
      let fields: AutomationRuntimeFields = input.fields;
      let paused:
        | Extract<AutomationDebugResult, { type: "paused" }>
        | undefined;
      const forbidden = () =>
        workflow(
          Effect.fail(
            new RequestError("Live operation reached preview boundary", 500),
          ),
        );
      const signal = yield* Deferred.make<void>();
      yield* executeAutomation(run, signal, {
        actions: { execute: forbidden },
        executeScript,
        quoteActions: { execute: forbidden },
        savedValues: {
          currentBroadcast: () => undefined,
          list: () => workflow(Effect.die("Preview cannot read stored values")),
          versioned: forbidden,
          batch: forbidden,
          withMutation: () =>
            workflow(Effect.die("Preview cannot mutate stored values")),
          fields: forbidden,
          update: forbidden,
          compareAndSet: forbidden,
        },
        enqueue: forbidden,
        preview: {
          outcome,
          beforeStep: (index, visible) => {
            fields = visible;
            const { step, source } = plan[index];
            const reason =
              executed >= input.limit
                ? "step"
                : executed >= input.from &&
                    !(input.catalogHash && executed === input.from) &&
                    input.breakpoints.some(
                      (point) =>
                        point.automationId === source.automationId &&
                        point.stepIndex === source.stepIndex,
                    )
                  ? "breakpoint"
                  : automationPreviewMockable(step) &&
                      "output" in step &&
                      step.output &&
                      !outcome(index)
                    ? "fixture"
                    : undefined;
            if (reason) {
              paused = {
                type: "paused",
                reason,
                nextIndex: index,
                source,
                catalogHash,
                executed,
                fields,
                run,
              };
              return false;
            }
            executed++;
            return true;
          },
        },
        runStore: {
          getRun: () => Effect.succeed(run),
          cancelled: () => workflow(Effect.succeed(false)),
          logStep: (_id, index, type, status, message, details) =>
            workflow(
              Effect.sync(() => {
                const row = {
                  index,
                  type,
                  status,
                  message,
                  at: input.startedAt,
                  ...details,
                };
                run = {
                  ...run,
                  log: [
                    ...run.log.filter((entry) => entry.index !== index),
                    row,
                  ],
                };
              }),
            ),
          finish: (_id, status, error, completionReason, result) =>
            workflow(
              Effect.sync(() => {
                const common = {
                  ...run,
                  completionReason,
                  result,
                  finishedAt: input.startedAt,
                };
                run =
                  status === "failed" || status === "interrupted"
                    ? { ...common, status, error: error ?? "Preview failed" }
                    : { ...common, status };
                fields = {
                  ...fields,
                  ...Object.fromEntries(
                    Object.entries(result ?? {}).map(([key, value]) => [
                      `local.${key}`,
                      value,
                    ]),
                  ),
                };
              }),
            ),
        },
      });
      if (paused)
        return { ...paused, run, fields } satisfies AutomationDebugResult;
      const finalRun = ((): AutomationRun => run)();
      if (finalRun.status === "failed" || finalRun.status === "interrupted")
        return {
          type: "failed",
          message: finalRun.error,
          catalogHash,
          executed,
          fields,
          run,
        } satisfies AutomationDebugResult;
      return {
        type: "completed",
        catalogHash,
        executed,
        fields,
        run,
      } satisfies AutomationDebugResult;
    }),
  );
}
