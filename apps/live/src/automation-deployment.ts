import {
  bindAutomationIds,
  changedTimerClocks,
} from "@stream3/live/automation/trigger-identity";
import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import { eq, inArray } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type {
  AutomationSaved,
  AutomationActivation,
  AutomationActivationReceipt,
} from "@stream3/contracts";
import {
  automationHostCatalogLimits,
  automationDeploymentBytes,
  deploymentContent,
} from "@stream3/contracts";
import { automationDefinitions } from "@stream3/live/event-schema";
import { publishCatalogChanges } from "@stream3/live/developer/catalog";
import { retireChangedCompanions } from "@stream3/live/developer/companion";
import { automationClocks } from "@stream3/live/automation/schema";
import { automationPlanEntries } from "@stream3/live/automation/engine";
import { retireChangedCommands } from "@stream3/live/automation/command-controls";
import { retainedCommandConflict } from "@stream3/live/automation/catalog-reader";
import type { EffectApiHandlersFor } from "@stream3/live/api-router";
import {
  type DatabaseConnection,
  projectionWriter,
  workflow,
  type Workflow,
} from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";

export const automationDeployment = sqliteTable("automation_deployment", {
  id: integer().primaryKey(),
  request: text({ mode: "json" }).$type<AutomationActivation>().notNull(),
  receipt: text({ mode: "json" })
    .$type<AutomationActivationReceipt>()
    .notNull(),
});

/** One immutable catalog is activated with its receipt in the admission database.
 * Accepted runs/intents are not cancelled or rewritten by deployment. */
export function automationDeploymentHandlers(
  db: DatabaseConnection["Service"],
  changed: (
    definitions: readonly AutomationSaved[],
    generation: number,
  ) => void,
  assertReady?: (
    actionIds: readonly string[],
    revisions: ReadonlyMap<string, number>,
  ) => Workflow<void>,
  retireSockets: Workflow<void> = Effect.void,
) {
  const current = () =>
    db
      .select()
      .from(automationDeployment)
      .where(eq(automationDeployment.id, 1))
      .get();
  const writer = projectionWriter(db, "Automation deployment");
  const activate = Effect.fn(function* (request: AutomationActivation) {
    const serialized = deploymentContent(request);
    if (Buffer.byteLength(serialized) > automationDeploymentBytes)
      return yield* Effect.fail(
        new RequestError("Automation deployment exceeds 16 MiB", 413),
      );
    const contentHash = createHash("sha256").update(serialized).digest("hex");
    const previous = yield* current();
    if (previous?.receipt.operationId === request.operationId) {
      if (previous.receipt.contentHash !== contentHash)
        return yield* Effect.fail(
          new RequestError(
            "Deployment identity was reused with different content",
            409,
          ),
        );
      return { receipt: previous.receipt, activated: false };
    }
    if ((previous?.receipt.generation ?? 0) !== request.expectedGeneration)
      return yield* Effect.fail(
        new RequestError(
          "Automation deployment changed. Refresh before deploying.",
          409,
        ),
      );
    const prior = yield* db.select().from(automationDefinitions);
    const byId = new Map(prior.map((row) => [row.id, row]));
    const published = new Map(
      previous?.request.definitions.map((item) => [
        item.definition.id,
        item.definition,
      ]),
    );
    const deployment = request.definitions.map((item) => ({
      ...item,
      definition: bindAutomationIds(
        item.definition,
        byId.get(item.definition.id)?.json,
        published.get(item.definition.id),
      ),
    }));
    const catalog = new Map(
      deployment.map(({ definition }) => [definition.id, definition]),
    );
    if (catalog.size !== deployment.length)
      return yield* Effect.fail(
        new RequestError("Duplicate automation IDs in deployment", 400),
      );
    if (
      catalog.size > automationHostCatalogLimits.definitions ||
      new Set([...catalog.values()].map((d) => d.queue)).size >
        automationHostCatalogLimits.queues
    )
      return yield* Effect.fail(
        new RequestError(
          `Use at most ${automationHostCatalogLimits.definitions} automations and ${automationHostCatalogLimits.queues} queues`,
          409,
        ),
      );
    // Compile all definitions before changing authority, including disabled
    // reusable actions. Dependencies cannot be satisfied by an old deployment.
    const plans = new Map(
      [...catalog].map(([id, definition]) => [
        id,
        automationPlanEntries(definition, catalog),
      ]),
    );

    if (assertReady) {
      const selected = new Set<string>();
      for (const { definition, enabled } of deployment) {
        if (!enabled) continue;
        const old = byId.get(definition.id);
        const plan = plans.get(definition.id)!;
        if (
          old?.json.enabled &&
          JSON.stringify(old.json.definition) === JSON.stringify(definition) &&
          JSON.stringify(old.deployed) === JSON.stringify(plan)
        )
          continue;
        selected.add(definition.id);
        for (const entry of plan) selected.add(entry.source.automationId);
      }
      const revisions = new Map<string, number>();
      for (const item of deployment) {
        if (item.communityRevision === undefined) continue;
        const old = byId.get(item.definition.id);
        if (
          selected.has(item.definition.id) ||
          !old ||
          JSON.stringify(old.json.definition) !==
            JSON.stringify(item.definition)
        )
          revisions.set(item.definition.id, item.communityRevision);
      }
      yield* assertReady([...selected], revisions);
    }
    const clock = yield* db
      .select()
      .from(automationClocks)
      .where(eq(automationClocks.id, "revision"))
      .get();
    const revision = (clock?.time ?? 0) + 1;
    const retained = new Map<string, AutomationSaved>();
    const now = Date.now();
    for (const old of prior) {
      if (catalog.has(old.id)) continue;
      yield* retireChangedCommands(db, old.json.definition, undefined);
      yield* db
        .delete(automationDefinitions)
        .where(eq(automationDefinitions.id, old.id));
      const { remove: timers } = changedTimerClocks(
        old.json.definition,
        undefined,
        now,
      );
      if (timers.length)
        yield* db
          .delete(automationClocks)
          .where(inArray(automationClocks.id, timers));
    }
    for (const item of deployment) {
      const old = byId.get(item.definition.id);
      const plan = plans.get(item.definition.id)!;
      if (
        old &&
        old.json.enabled === item.enabled &&
        JSON.stringify(old.json.definition) ===
          JSON.stringify(item.definition) &&
        JSON.stringify(old.deployed) === JSON.stringify(plan)
      ) {
        retained.set(old.id, old.json);
        continue;
      }
      if (old)
        yield* retireChangedCommands(db, old.json.definition, item.definition);
      const json = {
        definition: item.definition,
        enabled: item.enabled,
        revision,
      };
      yield* db
        .insert(automationDefinitions)
        .values({ id: item.definition.id, json, deployed: plan })
        .onConflictDoUpdate({
          target: automationDefinitions.id,
          set: { json, deployed: plan },
        });
      // Preserve the phase and once-only completion of unchanged timers through reorders.
      const timers = changedTimerClocks(
        old?.json.definition,
        item.definition,
        now,
      );
      if (timers.remove.length)
        yield* db
          .delete(automationClocks)
          .where(inArray(automationClocks.id, timers.remove));
      if (timers.start.length)
        yield* db.insert(automationClocks).values(timers.start);
    }
    yield* publishCatalogChanges(db, revision, [
      ...prior
        .filter((row) => !catalog.has(row.id))
        .map((row) => ({ before: row.json })),
      ...deployment
        .filter((item) => !retained.has(item.definition.id))
        .map((item) => ({
          before: byId.get(item.definition.id)?.json,
          after: item,
        })),
    ]);
    const conflict = yield* retainedCommandConflict(db, deployment, retained);
    if (conflict)
      return yield* Effect.fail(
        new RequestError(
          "Shared chat command " +
            conflict.command +
            " is enabled by a Live override. Disable that override or remap the command, then review the deployment in Studio.",
          409,
        ),
      );
    yield* retireChangedCompanions(db, retained);
    yield* db
      .insert(automationClocks)
      .values({ id: "revision", time: revision })
      .onConflictDoUpdate({
        target: automationClocks.id,
        set: { time: revision },
      });
    const receipt: AutomationActivationReceipt = {
      operationId: request.operationId,
      generation: request.expectedGeneration + 1,
      contentHash,
      activatedAt: now,
    };
    yield* db
      .insert(automationDeployment)
      .values({ id: 1, request, receipt })
      .onConflictDoUpdate({
        target: automationDeployment.id,
        set: { request, receipt },
      });
    return { receipt, activated: true };
  });

  const deploy = (request: AutomationActivation) =>
    writer.exclusive((commit) => {
      // The client can disconnect after SQLite commits but before the transaction
      // returns. Record the commit itself, independently of the request's exit.
      let committed = false;
      return commit(({ project }) =>
        Effect.gen(function* () {
          const { receipt, activated } = yield* activate(request);
          yield* project(() => {
            committed = true;
            if (activated) changed(request.definitions, receipt.generation);
          });
          return receipt;
        }),
      ).pipe(
        // A receipt replay retries cleanup without publishing demand again.
        Effect.onExit(() => (committed ? retireSockets : Effect.void)),
      );
    });

  return {
    "/api/automations/deployment": () =>
      workflow(
        current().pipe(
          Effect.map((row) =>
            row ? { request: row.request, receipt: row.receipt } : null,
          ),
        ),
      ),
    "/api/automations/deploy": (request: AutomationActivation) =>
      workflow(deploy(request)),
  } satisfies Pick<
    EffectApiHandlersFor<"/api/automations/">,
    "/api/automations/deploy" | "/api/automations/deployment"
  >;
}
