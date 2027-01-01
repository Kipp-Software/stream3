import * as Effect from "effect/Effect";
import { inArray } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type { AutomationRun } from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  automationDefinitions,
  automationEventIntents,
} from "@stream3/live/event-schema";
import { automationRuns } from "@stream3/live/automation/schema";
import { livePublications, publicationPreparations } from "./persistence.ts";

/** Called under the settings admission lock and configuration transaction. */
export const assertCommunityRuntimeIdle = (
  db: EffectSQLiteNodeDatabase,
  actions: readonly string[],
  plugins: readonly string[],
) =>
  workflow(
    Effect.gen(function* () {
      const actionIds = new Set(actions);
      const pluginIds = new Set(plugins);
      const dependencyUses = (dependencies: AutomationRun["dependencies"]) =>
        dependencies.some(
          (dependency) =>
            actionIds.has(dependency.definition.definition.id) ||
            dependency.plan?.some((entry) =>
              actionIds.has(entry.source.automationId),
            ),
        );
      const definitions = yield* db.select().from(automationDefinitions);
      if (
        definitions.some(
          (row) =>
            actionIds.has(row.id) ||
            row.deployed?.some(
              (entry) =>
                actionIds.has(entry.source.automationId) ||
                (entry.step.type === "enqueue" &&
                  actionIds.has(entry.step.automationId)),
            ),
        )
      )
        throw new RequestError(
          "Undeploy app actions and their callers before changing runtime configuration",
          409,
        );
      const runs = yield* db
        .select()
        .from(automationRuns)
        .where(
          inArray(automationRuns.status, ["queued", "running", "waiting"]),
        );
      if (
        runs.some(
          (row) =>
            actionIds.has(row.json.automationId) ||
            (!!row.json.communityCall &&
              actionIds.has(row.json.communityCall.caller)) ||
            row.json.sources?.some((source) =>
              actionIds.has(source.automationId),
            ) ||
            dependencyUses(row.json.dependencies),
        )
      )
        throw new RequestError(
          "Wait for app actions and their callers to finish before changing runtime configuration",
          409,
        );
      const intents = yield* db.select().from(automationEventIntents);
      if (
        intents.some(
          (row) =>
            actionIds.has(row.payload.definition.definition.id) ||
            row.payload.plan.some((entry) =>
              actionIds.has(entry.source.automationId),
            ) ||
            dependencyUses(row.payload.dependencies),
        )
      )
        throw new RequestError(
          "Wait for accepted app events before changing runtime configuration",
          409,
        );
      if (pluginIds.size) {
        const pendingPublications = yield* db
          .select()
          .from(publicationPreparations);
        if (
          pendingPublications.some(
            (row) =>
              row.outcome.status === "inspecting" ||
              row.outcome.status === "started",
          )
        )
          throw new RequestError(
            "Finish pending publication before changing runtime configuration",
            409,
          );
      }
      const publications = yield* db.select().from(livePublications);
      if (
        publications.some((row) =>
          row.publication?.overlay.layers.some(
            (layer) => layer.plugin && pluginIds.has(layer.plugin.manifest.id),
          ),
        )
      )
        throw new RequestError(
          "Unpublish app components before changing runtime configuration",
          409,
        );
    }),
  );
