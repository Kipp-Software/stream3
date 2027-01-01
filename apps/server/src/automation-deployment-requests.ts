import { createHash, randomUUID } from "node:crypto";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import { eq, sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { DatabaseConnection } from "@stream3/workflows";
import {
  automationHostCatalogLimits,
  deploymentContent,
  bindCommands,
  commandOverlaps,
  commandApproval,
  automationDeploymentBytes,
  type ApiInput,
  type AutomationActivation,
  type AutomationActivationReceipt,
  type AutomationDeploymentStatus,
  type AutomationSaved,
} from "@stream3/contracts";
import { automationPlan } from "@stream3/live/automation/engine";
import type { EffectApiHandlersFor } from "@stream3/live/api-router";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { automationDrafts } from "./automation-authoring.ts";

const requests = sqliteTable("automation_deployment_request", {
  id: integer().primaryKey(),
  json: text({ mode: "json" })
    .$type<Exclude<AutomationDeploymentStatus, { status: "none" }>>()
    .notNull(),
});

/** A single outstanding catalog replacement bounds retained transfer state.
 * Draft edits can continue while this exact request waits for acknowledgement. */
export const makeAutomationDeploymentRequests = Effect.fn(function* (
  db: DatabaseConnection["Service"],
  prepareSelected?: (
    actions: readonly AutomationSaved[],
  ) => Workflow<AutomationActivation["definitions"]>,
) {
  yield* db.run(
    sql`CREATE TABLE IF NOT EXISTS automation_deployment_request(id INTEGER PRIMARY KEY CHECK(id=1),json TEXT NOT NULL)`,
  );
  const wakes = yield* Queue.make<void>({ capacity: 1, strategy: "sliding" });
  const state = () =>
    workflow(
      db
        .select()
        .from(requests)
        .where(eq(requests.id, 1))
        .get()
        .pipe(
          Effect.map(
            (row): AutomationDeploymentStatus =>
              row?.json ?? { status: "none" },
          ),
        ),
    );
  const write = (json: typeof requests.$inferInsert.json) =>
    db
      .insert(requests)
      .values({ id: 1, json })
      .onConflictDoUpdate({ target: requests.id, set: { json } });
  // A committed request must wake the worker even if its caller disconnected.
  const enqueue = Effect.fn(function* (request: AutomationActivation) {
    const pending = { status: "pending" as const, request };
    yield* write(pending);
    yield* db.$client.afterCommit(
      Queue.offer(wakes, undefined).pipe(Effect.asVoid),
    );
    return pending;
  });
  const settle = (
    request: AutomationActivation,
    next: typeof requests.$inferInsert.json,
  ) =>
    workflow(
      db.transaction(() =>
        Effect.gen(function* () {
          const current = yield* state();
          if (
            current.status !== "pending" ||
            current.request.operationId !== request.operationId
          )
            return yield* Effect.fail(
              new RequestError("Automation deployment request changed", 409),
            );
          yield* write(next);
        }),
      ),
    );
  // Draft edits and their deployment share the caller's transaction.
  const stage = (
    {
      expectedGeneration,
      drafts,
      retained = [],
      commandApproval: approval,
    }: ApiInput<"/api/automation-drafts/deploy"> & {
      retained?: readonly AutomationSaved[];
    },
    previous?: ReadonlyMap<string, AutomationActivation["definitions"][number]>,
  ) =>
    workflow(
      Effect.gen(function* () {
        if ((yield* state()).status === "pending")
          return yield* Effect.fail(
            new RequestError("An automation deployment is still pending", 409),
          );
        const ids = [
          ...drafts.map((draft) => draft.id),
          ...retained.map((item) => item.definition.id),
        ];
        if (new Set(ids).size !== ids.length)
          return yield* Effect.fail(
            new RequestError("Duplicate automation IDs in deployment", 400),
          );
        const stored = new Map(
          (yield* db.select().from(automationDrafts)).map((row) => [
            row.id,
            row.json,
          ]),
        );
        const selectedDefinitions: AutomationSaved[] = [];
        for (const selected of drafts) {
          const draft = stored.get(selected.id);
          if (!draft || draft.revision !== selected.expectedRevision)
            return yield* Effect.fail(
              new RequestError(
                "Automation draft changed. Refresh before deploying.",
                409,
              ),
            );
          try {
            selectedDefinitions.push({
              ...draft,
              definition: bindCommands(
                draft.definition,
                selected.bindings ?? [],
              ),
              enabled: selected.enabled,
            });
          } catch (error) {
            return yield* Effect.fail(
              new RequestError(
                error instanceof Error
                  ? error.message
                  : "Invalid command bindings",
                400,
              ),
            );
          }
        }
        const definitions: AutomationActivation["definitions"] = [
          ...retained,
          ...(prepareSelected
            ? yield* prepareSelected(selectedDefinitions)
            : selectedDefinitions),
        ];
        if (
          definitions.length > automationHostCatalogLimits.definitions ||
          new Set(definitions.map((item) => item.definition.queue)).size >
            automationHostCatalogLimits.queues
        )
          return yield* Effect.fail(
            new RequestError(
              `Deployment supports at most ${automationHostCatalogLimits.definitions} actions and ${automationHostCatalogLimits.queues} queues`,
              409,
            ),
          );
        for (const [index, draft] of drafts.entries()) {
          if (
            draft.expectedSettingsRevision !== undefined &&
            draft.expectedSettingsRevision !==
              definitions[retained.length + index].communityRevision
          )
            return yield* Effect.fail(
              new RequestError(
                "App settings changed. Review the account and command bindings again.",
                409,
              ),
            );
        }
        // Editor saves also select dependencies. Reuse a reviewed pair only
        // for the exact enabled revisions and settings we carried forward.
        const changed = new Set(drafts.map(({ id }) => id));
        if (previous) {
          for (const item of definitions) {
            const prior = previous.get(item.definition.id);
            if (
              prior?.enabled &&
              item.enabled &&
              prior.revision === item.revision &&
              prior.communityRevision === item.communityRevision
            )
              changed.delete(item.definition.id);
          }
        }
        const overlaps = commandOverlaps(definitions, changed);
        if (
          overlaps.length &&
          (!approval ||
            approval !==
              (yield* Effect.promise(() => commandApproval(overlaps))))
        )
          return yield* Effect.fail(
            new RequestError(
              "Shared chat command " +
                overlaps[0]!.command +
                (previous
                  ? ". Disable or remap one action before editing. Review shared commands in Apps after saving."
                  : ". Review, remap or approve the overlapping actions before deploying."),
              409,
            ),
          );
        const catalog = new Map(
          definitions.map((item) => [item.definition.id, item.definition]),
        );
        for (const definition of catalog.values())
          automationPlan(definition, catalog);
        const request: AutomationActivation = {
          operationId: randomUUID(),
          expectedGeneration,
          definitions,
        };
        if (
          Buffer.byteLength(JSON.stringify(request)) > automationDeploymentBytes
        )
          return yield* Effect.fail(
            new RequestError("Automation deployment exceeds 16 MiB", 413),
          );
        return yield* enqueue(request);
      }),
    );
  const handlers = {
    "/api/automation-drafts/deployment": () => state(),
    "/api/automation-drafts/deploy": (input) =>
      workflow(db.transaction(() => stage(input))),
    "/api/automation-drafts/retry": ({ operationId }) =>
      workflow(
        db.transaction(() =>
          Effect.gen(function* () {
            const current = yield* state();
            if (
              current.status !== "failed" ||
              current.request.operationId !== operationId
            )
              return yield* Effect.fail(
                new RequestError(
                  "Failed automation deployment changed. Refresh before retrying.",
                  409,
                ),
              );
            return yield* enqueue(current.request);
          }),
        ),
      ),
  } satisfies Pick<
    EffectApiHandlersFor<"/api/automation-drafts/">,
    | "/api/automation-drafts/deployment"
    | "/api/automation-drafts/deploy"
    | "/api/automation-drafts/retry"
  >;
  return {
    handlers,
    stage,
    pending: () =>
      state().pipe(
        Effect.map((current) =>
          current.status === "pending" ? current.request : null,
        ),
      ),
    wait: Queue.take(wakes),
    acknowledge: (
      request: AutomationActivation,
      receipt: AutomationActivationReceipt,
    ) =>
      workflow(
        Effect.gen(function* () {
          const hash = createHash("sha256")
            .update(deploymentContent(request))
            .digest("hex");
          if (
            receipt.operationId !== request.operationId ||
            receipt.generation !== request.expectedGeneration + 1 ||
            receipt.contentHash !== hash
          )
            return yield* Effect.fail(
              new RequestError(
                "Live returned a different automation deployment receipt",
                409,
              ),
            );
          yield* settle(request, { status: "active", request, receipt });
        }),
      ),
    failed: (request: AutomationActivation, error: string) =>
      settle(request, {
        status: "failed",
        request,
        error: error.slice(0, 2000),
      }),
  };
});
