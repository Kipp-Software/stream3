import { makeAutomationScenarios } from "./automation-scenarios.ts";
import {
  debugAutomation,
  automationPlan,
  matchAutomationInput,
  type ScriptExecutor,
} from "@stream3/live/automation/engine";
import * as Effect from "effect/Effect";
import { asc, eq, sql } from "drizzle-orm";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { randomUUID } from "node:crypto";
import type {
  AutomationDraft,
  AutomationDefinition,
  AutomationRuntimeFields,
  ApiInput,
} from "@stream3/contracts";
import {
  automationHostCatalogLimits,
  automationImportSelection,
  automationObsTriggerTarget,
  productionAccessId,
} from "@stream3/contracts";
import type { EffectApiHandlersFor } from "@stream3/live/api-router";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";

export const automationDrafts = sqliteTable("automation_drafts", {
  id: text().primaryKey(),
  json: text({ mode: "json" }).$type<AutomationDraft>().notNull(),
});

/** Preview and activation must resolve the same reusable action closure. */
export function actionClosure(
  drafts: readonly AutomationDraft[],
  ids: readonly string[],
) {
  const available = new Map(
    drafts.map((draft) => [draft.definition.id, draft]),
  );
  const selected = new Set(ids);
  const pending = [...selected];
  while (pending.length) {
    const draft = available.get(pending.pop()!);
    if (!draft)
      throw new RequestError("Selected action draft was removed", 409);
    for (const step of draft.definition.steps) {
      if (
        (step.type === "call" || step.type === "enqueue") &&
        !selected.has(step.automationId)
      ) {
        selected.add(step.automationId);
        pending.push(step.automationId);
      }
    }
  }
  return [...selected].map((id) => available.get(id)!);
}

/** Authoring never writes a deployed plan, admits work, or changes live enablement. */
export const makeAutomationAuthoring = Effect.fn(function* (
  db: EffectSQLiteNodeDatabase,
  preview: (
    input: ApiInput<"/api/automations/preview">,
  ) => Workflow<{ runId: string | null }>,
  executeScript?: ScriptExecutor,
  resolveBindings: (
    drafts: AutomationDraft[],
  ) => Workflow<AutomationDraft[]> = Effect.succeed,
) {
  yield* db.run(
    sql`CREATE TABLE IF NOT EXISTS automation_drafts(id TEXT PRIMARY KEY,json TEXT NOT NULL)`,
  );
  const all = () =>
    db
      .select()
      .from(automationDrafts)
      .orderBy(asc(automationDrafts.id))
      .pipe(Effect.map((rows) => rows.map((row) => row.json)));
  const validate = (definitions: readonly AutomationDefinition[]) => {
    if (definitions.length > automationHostCatalogLimits.definitions)
      throw new RequestError(
        `Use at most ${automationHostCatalogLimits.definitions} automations`,
        409,
      );
    if (
      new Set(definitions.map((definition) => definition.queue)).size >
      automationHostCatalogLimits.queues
    )
      throw new RequestError(
        `Use at most ${automationHostCatalogLimits.queues} queues`,
        409,
      );
    if (
      definitions.some((definition) =>
        definition.triggers.some(
          (t) => t.type === "chat" && t.commandBindings !== undefined,
        ),
      )
    )
      throw new RequestError(
        "Review command bindings at deployment. Remove them from the draft.",
        400,
      );
    const catalog = new Map(
      definitions.map((definition) => [definition.id, definition]),
    );
    for (const definition of definitions) automationPlan(definition, catalog);
  };
  const scenarioHandlers = yield* makeAutomationScenarios(
    db,
    all,
    executeScript,
  );
  // The first draft is the action being tested. Resolve only examples that
  // reference one of its triggers, preserving explicit test IDs verbatim.
  const resolveSample = (
    drafts: AutomationDraft[],
    fields: AutomationRuntimeFields,
  ) =>
    resolveBindings(drafts).pipe(
      Effect.map((definitions) => {
        const id = fields.obs_connection_id;
        if (typeof id !== "string" || !id.startsWith("$"))
          return { definitions, fields };
        const index = drafts[0].definition.triggers.findIndex(
          (trigger) => automationObsTriggerTarget(trigger) === id,
        );
        if (index === -1) return { definitions, fields };
        const target = automationObsTriggerTarget(
          definitions[0].definition.triggers[index],
        );
        // Built-in steps omit the target ID, but their events identify stream3.
        return {
          definitions,
          fields: {
            ...fields,
            obs_connection_id: target ?? productionAccessId,
            ...(!target ? { obs_connection_name: "stream3" } : {}),
          },
        };
      }),
    );
  return {
    ...scenarioHandlers,
    "/api/automation-drafts/debug": (input) =>
      workflow(
        all().pipe(
          Effect.flatMap((drafts) =>
            resolveSample(actionClosure(drafts, [input.id]), input.fields),
          ),
          Effect.flatMap(({ definitions, fields }) =>
            debugAutomation({ ...input, fields }, definitions, executeScript),
          ),
        ),
      ),
    "/api/automation-drafts/simulate": ({ id, expectedRevision, input }) =>
      workflow(
        Effect.gen(function* () {
          const draft = (yield* db
            .select()
            .from(automationDrafts)
            .where(eq(automationDrafts.id, id))
            .get())?.json;
          if (!draft || draft.revision !== expectedRevision)
            return yield* Effect.fail(
              new RequestError(
                "Automation draft changed. Refresh before checking its trigger.",
                409,
              ),
            );
          const {
            definitions: [resolved],
            fields,
          } = yield* resolveSample([draft], input.fields);
          const match = matchAutomationInput(
            resolved.definition,
            { ...input, fields },
            {},
            "simulate",
          );
          return {
            matches: match.matched,
            reason: match.matched ? "matched-draft" : match.reason,
            fields: match.matched ? match.input.fields : fields,
            triggerIndex: match.matched ? match.triggerIndex : null,
          };
        }),
      ),
    "/api/automation-drafts/preview": ({
      id,
      expectedRevision,
      requestId,
      fields,
      arguments: args,
    }) =>
      workflow(
        db
          .transaction(() =>
            Effect.gen(function* () {
              const definitions = yield* all();
              const draft = definitions.find(
                (item) => item.definition.id === id,
              );
              if (!draft || draft.revision !== expectedRevision)
                return yield* Effect.fail(
                  new RequestError(
                    "Automation draft changed. Refresh before previewing.",
                    409,
                  ),
                );
              return {
                id,
                requestId,
                definitions: actionClosure(definitions, [id]),
                fields,
                arguments: args,
              };
            }),
          )
          .pipe(
            Effect.flatMap((input) =>
              resolveSample(input.definitions, input.fields).pipe(
                Effect.flatMap((sample) => preview({ ...input, ...sample })),
              ),
            ),
          ),
      ),
    "/api/automation-drafts/list": () =>
      workflow(all().pipe(Effect.map((drafts) => ({ drafts })))),
    "/api/automation-drafts/save": ({ definition, expectedRevision }) =>
      workflow(
        db.transaction(() =>
          Effect.gen(function* () {
            const current = yield* all();
            const previous = current.find(
              (draft) => draft.definition.id === definition.id,
            );
            if ((previous?.revision ?? 0) !== expectedRevision)
              return yield* Effect.fail(
                new RequestError(
                  "Automation draft changed. Refresh before saving.",
                  409,
                ),
              );
            validate([
              ...current
                .filter((draft) => draft !== previous)
                .map((draft) => draft.definition),
              definition,
            ]);
            const draft: AutomationDraft = {
              definition,
              revision: expectedRevision + 1,
            };
            yield* db
              .insert(automationDrafts)
              .values({ id: definition.id, json: draft })
              .onConflictDoUpdate({
                target: automationDrafts.id,
                set: { json: draft },
              });
            return draft;
          }),
        ),
      ),
    "/api/automation-drafts/import": (bundle) =>
      workflow(
        db.transaction(() =>
          Effect.gen(function* () {
            const current = yield* all();
            let selected: AutomationDefinition[];
            try {
              selected = automationImportSelection(
                bundle.definitions,
                bundle.selection,
              );
            } catch (error) {
              throw new RequestError(
                error instanceof Error
                  ? error.message
                  : "Invalid action package",
                400,
              );
            }
            const mode = bundle.duplicates ?? "copy";
            const existing = new Map(
              current.map((draft) => [draft.definition.id, draft]),
            );
            const remap = new Map(
              selected.map((definition) => [
                definition.id,
                mode === "copy" ? randomUUID() : definition.id,
              ]),
            );
            const imported = selected
              .filter(
                (definition) => mode !== "skip" || !existing.has(definition.id),
              )
              .map((definition) => ({
                ...definition,
                id: remap.get(definition.id)!,
                steps: definition.steps.map((step) =>
                  step.type === "call" || step.type === "enqueue"
                    ? { ...step, automationId: remap.get(step.automationId)! }
                    : step,
                ),
              }));
            if (mode === "replace")
              for (const definition of imported) {
                const previous = existing.get(definition.id);
                if (
                  previous &&
                  bundle.expectedRevisions?.[definition.id] !==
                    previous.revision
                )
                  throw new RequestError(
                    "An action changed. Refresh before replacing drafts.",
                    409,
                  );
              }
            // Validate the complete selection first so existing drafts cannot satisfy a missing package dependency.
            validate(selected);
            const replaced = new Set(imported.map((item) => item.id));
            validate([
              ...current
                .filter((draft) => !replaced.has(draft.definition.id))
                .map((draft) => draft.definition),
              ...imported,
            ]);
            const drafts = imported.map((definition): AutomationDraft => ({
              definition,
              revision: (existing.get(definition.id)?.revision ?? 0) + 1,
            }));
            for (const draft of drafts)
              yield* db
                .insert(automationDrafts)
                .values({ id: draft.definition.id, json: draft })
                .onConflictDoUpdate({
                  target: automationDrafts.id,
                  set: { json: draft },
                });
            return { drafts };
          }),
        ),
      ),
  } satisfies Omit<
    EffectApiHandlersFor<"/api/automation-drafts/">,
    | "/api/automation-drafts/deploy"
    | "/api/automation-drafts/deployment"
    | "/api/automation-drafts/retry"
  >;
});
