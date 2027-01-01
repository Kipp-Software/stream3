import {
  supportsCompanion,
  type communityCompanions,
} from "./community-companion.ts";
import { automationDrafts } from "./automation-authoring.ts";
import { assertManagedSource } from "./managed-companion.ts";
import { publisherReleases, samePublisher } from "./community-releases.ts";
import { randomUUID, createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import * as Option from "effect/Option";
import { asc, count, eq, sql } from "drizzle-orm";
import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  type CompiledCommunityApp,
  type AutomationDefinition,
  type AutomationDeploymentStatus,
  type AutomationDraft,
  type AutomationSaved,
  type CommunityConfiguration,
  parseAutomation,
  resolveCommunityBindings,
  communityPermissions,
  type CommunityAppInstallation,
  type CommunityUpgradePlan,
  type ApiInput,
  type ApiOutput,
} from "@stream3/contracts";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { pluginDigest } from "@stream3/live/plugins/catalog";
import type { EffectApiHandlersFor } from "@stream3/live/api-router";

const installations = sqliteTable("community_app_installations", {
  requestId: text("request_id").primaryKey(),
  json: text({ mode: "json" }).$type<InstallationRecord>().notNull(),
});
/** Draft activation must not cross an incomplete app lifecycle transition. */
export const prepareCommunityActivation = (
  db: EffectSQLiteNodeDatabase,
  actions: readonly AutomationSaved[],
  readSettings: (appId: string) => Workflow<CommunityConfiguration>,
): Workflow<readonly AutomationSaved[]> =>
  workflow(
    Effect.gen(function* () {
      if (!actions.length) return actions;
      const selected = new Set(actions.map((item) => item.definition.id));
      const all = yield* db
        .select({
          ids: sql<string>`json_extract(${installations.json}, '$.progress.actionIds')`,
          appId: sql<string>`json_extract(${installations.json}, '$.app.manifest.metadata.id')`,
          phase: sql<string>`json_extract(${installations.json}, '$.phase')`,
        })
        .from(installations)
        .where(
          sql`json_extract(${installations.json}, '$.phase') != 'removed'`,
        );
      const resolved = new Map<string, CommunityConfiguration>();
      for (const row of all) {
        const ids = (JSON.parse(row.ids) as string[]).filter((id) =>
          selected.has(id),
        );
        if (!ids.length) continue;
        if (row.phase !== "complete")
          throw new RequestError(
            "Finish the community app installation or update before activating its actions.",
            409,
          );
        const config = yield* readSettings(row.appId);
        if (
          config.missing?.length &&
          actions.some(
            (item) => ids.includes(item.definition.id) && item.enabled,
          )
        )
          throw new RequestError(
            `Finish setup for ${row.appId} before activating its actions. Configure ${config.missing.join(", ")}.`,
            409,
          );
        for (const id of ids) resolved.set(id, config);
      }
      return yield* Effect.try({
        try: () =>
          actions.map((item) => {
            const settings = resolved.get(item.definition.id);
            // Save and deployment share a transaction. A standalone action
            // has no installation that can supply a setting reference.
            if (!settings) {
              parseAutomation(item.definition);
              return item;
            }
            return {
              ...item,
              communityRevision: settings.revision,
              definition: resolveCommunityBindings(
                item.definition,
                settings.fields,
                settings.values,
              ),
            };
          }),
        catch: (error) =>
          new RequestError(
            error instanceof Error
              ? error.message
              : "Check connection bindings",
            409,
          ),
      });
    }),
  );
type CompleteInstallation = Extract<
  CommunityAppInstallation,
  { status: "complete" }
>;
type Progress = Pick<
  CommunityAppInstallation,
  | "requestId"
  | "installationId"
  | "revision"
  | "digest"
  | "actionIds"
  | "upgradePlanId"
>;
type InstalledPlugin = CompleteInstallation["plugins"][number];
type InstallationData = {
  previous?: CompiledCommunityApp;
  app: CompiledCommunityApp;
  expectedPluginRevisions: Record<string, number>;
  requiresIdle: boolean;
  runtimePluginIds: readonly string[];
  ownedDrafts: readonly AutomationDraft[];
  actionMap: Record<string, string>;
  retiredPlugins: readonly {
    id: string;
    revision: number;
    digest: string;
    origin: string;
  }[];
};
function reviewPermissions(
  app: CompiledCommunityApp,
  approved: readonly string[] = [],
) {
  assertManagedSource(app);
  if (
    app.manifest.host.requires?.includes("companion") &&
    !supportsCompanion(app.manifest.companion)
  )
    throw new RequestError(
      "This app requires a companion that does not support this computer.",
      409,
    );
  if (app.plugins.some((plugin) => plugin.id !== app.manifest.metadata.id))
    throw new RequestError("Component catalog must belong to this app.", 409);
  if (JSON.stringify(approved) !== JSON.stringify(communityPermissions(app)))
    throw new RequestError(
      "Review and approve this app’s current permissions before installing.",
      409,
    );
}
type PendingProgress = Progress & {
  operation: "install" | "update";
  plugins: CommunityAppInstallation["plugins"];
  error: string | null;
};
type InstallationState =
  | { phase: "importing"; progress: PendingProgress }
  | { phase: "installing"; progress: PendingProgress }
  | {
      phase: "prepared";
      progress: Progress & {
        operation: "update";
        plugins: readonly InstalledPlugin[];
        upgradePlanId: string;
        error: null;
      };
    }
  | {
      phase: "removing";
      progress: Progress & {
        operation: "remove";
        plugins: readonly InstalledPlugin[];
        error: string | null;
      };
    }
  | {
      phase: "complete";
      progress: Omit<
        CompleteInstallation,
        "appId" | "name" | "version" | "status"
      >;
    }
  | {
      phase: "removed";
      progress: Progress & {
        operation: "remove";
        plugins: readonly [];
        error: null;
      };
    };
type InstallationRecord = InstallationData & InstallationState;
type ImportingRecord = Extract<InstallationRecord, { phase: "importing" }>;
type InstallingRecord = Extract<InstallationRecord, { phase: "installing" }>;
type RemovingRecord = Extract<InstallationRecord, { phase: "removing" }>;
type PreparedRecord = Extract<InstallationRecord, { phase: "prepared" }>;

function installationView(
  record: InstallationState & {
    app: {
      manifest: { metadata: CompiledCommunityApp["manifest"]["metadata"] };
    };
  },
): CommunityAppInstallation {
  const { id: appId, name, version } = record.app.manifest.metadata;
  const metadata = { appId, name, version };
  switch (record.phase) {
    case "complete":
      return { ...metadata, ...record.progress, status: "complete" };
    case "removed":
      return { ...metadata, ...record.progress, status: "removed" };
    case "importing":
    case "installing":
    case "prepared":
    case "removing":
      return { ...metadata, ...record.progress, status: "pending" };
  }
}
type PluginPath = "/api/plugins/list" | "/api/plugins/install";

export type CommunityAppLifecycle = {
  readSettings: (appId: string) => Workflow<CommunityConfiguration>;
  companions?: ReturnType<typeof communityCompanions>;
  assertRuntimeIdle: (
    actionIds: readonly string[],
    pluginIds: readonly string[],
  ) => Workflow<void>;
  changeDeployment: (
    actionIds: readonly string[],
    activate?: ApiInput<"/api/community-apps/activate">["drafts"],
    commandApproval?: string,
  ) => Workflow<AutomationDeploymentStatus>;
  configureAssets: (app: CompiledCommunityApp) => Workflow<void>;
  assertUpdateAllowed: (actionIds: readonly string[]) => Workflow<void>;
  assertRemovable: (
    actionIds: readonly string[],
    pluginIds: readonly string[],
  ) => Workflow<void>;
  removePlugin: (
    input: ApiInput<"/api/plugins/remove">,
  ) => Workflow<ApiOutput<"/api/plugins/remove">>;
  configureExtensions: (
    app: CompiledCommunityApp,
    actionMap: Readonly<Record<string, string>>,
  ) => Workflow<void>;
  registerConfiguration: (
    app: CompiledCommunityApp,
    context: {
      actionMap: Readonly<Record<string, string>>;
      requiresIdle: boolean;
      preflight?: boolean;
    },
  ) => Workflow<void>;
  removeConfiguration: (appId: string) => Workflow<void>;
};

function runtimeConfiguration(app: CompiledCommunityApp) {
  return {
    // Live owns the same action and plugin ID set. Detect changes before
    // replacing any drafts and let the owner recheck at commit.
    actions: Object.keys(app.manifest.actions ?? {}).sort(),
    plugins: app.plugins.map((plugin) => plugin.id),
    settings: app.manifest.settings ?? [],
    requests: app.manifest.requests ?? [],
    settingsVersion: app.manifest.settingsVersion ?? 1,
    resources: app.manifest.resources ?? { collections: [], jobNamespaces: [] },
    polls: app.plugins.flatMap((plugin) =>
      plugin.sources.flatMap((source) =>
        source.kind === "poll" && source.auth
          ? [
              {
                pluginId: plugin.id,
                sourceId: source.id,
                url: source.url,
                ...source.auth,
              },
            ]
          : [],
      ),
    ),
  };
}
type UpgradePlanRecord = {
  planId: string;
  revision: number;
  digest: string;
  status: "pending" | "complete";
  requestIds: readonly string[];
};
const removals = sqliteTable("community_app_removals", {
  requestId: text("request_id").primaryKey(),
  removedAt: integer("removed_at").notNull(),
  receipt: text({ mode: "json" })
    .$type<Extract<CommunityAppInstallation, { status: "removed" }>>()
    .notNull(),
});
const upgradePlans = sqliteTable("community_app_upgrade_plans", {
  planId: text("plan_id").primaryKey(),
  createdAt: integer("created_at").notNull(),
  json: text({ mode: "json" }).$type<UpgradePlanRecord>().notNull(),
});

function mapDefinition(
  definition: AutomationDefinition,
  ids: Readonly<Record<string, string>>,
) {
  return {
    ...definition,
    id: ids[definition.id],
    steps: definition.steps.map((step) =>
      step.type === "call" || step.type === "enqueue"
        ? { ...step, automationId: ids[step.automationId] }
        : step,
    ),
  };
}
/** Studio commits drafts and progress together. Live plugin installation is a
 * separately acknowledged stage; interrupted responses reconcile by digest. */
export const makeCommunityApps = Effect.fn(function* (
  db: EffectSQLiteNodeDatabase,
  importActions: (
    input: ApiInput<"/api/automation-drafts/import">,
  ) => Workflow<ApiOutput<"/api/automation-drafts/import">>,
  live: <P extends PluginPath>(
    path: P,
    input: ApiInput<P>,
  ) => Workflow<ApiOutput<P>>,
  lifecycle: CommunityAppLifecycle,
) {
  yield* db.run(
    sql`CREATE TABLE IF NOT EXISTS community_app_installations(request_id TEXT PRIMARY KEY,json TEXT NOT NULL)`,
  );
  yield* db.run(
    sql`CREATE TABLE IF NOT EXISTS community_app_upgrade_plans(plan_id TEXT PRIMARY KEY,created_at INTEGER NOT NULL,json TEXT NOT NULL)`,
  );
  yield* db.run(
    sql`CREATE TABLE IF NOT EXISTS community_app_removals(request_id TEXT PRIMARY KEY,removed_at INTEGER NOT NULL,receipt TEXT NOT NULL)`,
  );
  const receiptCutoff = () => Date.now() - 30 * 86_400_000;
  yield* db.run(
    sql`DELETE FROM community_app_removals WHERE removed_at < ${receiptCutoff()}`,
  );
  const removedReceipt = (requestId: string) =>
    db
      .select()
      .from(removals)
      .where(eq(removals.requestId, requestId))
      .get()
      .pipe(
        Effect.map((row) =>
          row && row.removedAt >= receiptCutoff() ? row.receipt : undefined,
        ),
      );
  const finishRemoval = (record: RemovingRecord) =>
    db.transaction(() =>
      Effect.gen(function* () {
        const removed: InstallationRecord = {
          ...record,
          phase: "removed",
          progress: {
            ...record.progress,
            revision: record.progress.revision + 1,
            actionIds: [],
            plugins: [],
            error: null,
          },
        };
        const receipt = installationView(removed);
        if (receipt.status !== "removed")
          throw new RequestError("Unexpected removal status", 500);
        const requestId = receipt.requestId;
        yield* db
          .insert(removals)
          .values({ requestId, removedAt: Date.now(), receipt })
          .onConflictDoUpdate({
            target: removals.requestId,
            set: { removedAt: Date.now(), receipt },
          });
        yield* db
          .delete(installations)
          .where(eq(installations.requestId, requestId));
        // A completed plan is no longer replayable once a member was removed.
        yield* db.run(sql`DELETE FROM community_app_upgrade_plans
      WHERE json_extract(json,'$.status')='complete'
        AND EXISTS(SELECT 1 FROM json_each(json,'$.requestIds') WHERE value=${requestId})`);
        yield* db.run(sql`DELETE FROM community_app_removals WHERE removed_at < ${receiptCutoff()}
      OR request_id IN (SELECT request_id FROM community_app_removals ORDER BY removed_at DESC, rowid DESC LIMIT -1 OFFSET 256)`);
        return removed;
      }),
    );
  const lock = yield* Semaphore.make(1);
  const bounded = <A>(effect: Workflow<A>): Workflow<A> =>
    lock
      .withPermitsIfAvailable(1)(effect)
      .pipe(
        Effect.flatMap((result) =>
          Option.isSome(result)
            ? Effect.succeed(result.value)
            : Effect.fail(
                new RequestError(
                  "A community app installation is in progress. Retry shortly.",
                  409,
                ),
              ),
        ),
      );
  const revokeCompanion = (
    record: InstallationRecord,
    requireDrained = false,
  ) =>
    record.app.manifest.companion &&
    record.progress.installationId &&
    lifecycle.companions
      ? lifecycle.companions.revoke(
          record.progress.installationId,
          requireDrained,
        )
      : Effect.void;
  const read = (requestId: string) =>
    db
      .select()
      .from(installations)
      .where(eq(installations.requestId, requestId))
      .get()
      .pipe(Effect.map((row) => row?.json));
  const manageHelper = (
    input:
      | ApiInput<"/api/community-apps/helper">
      | ApiInput<"/api/community-apps/helper-status">,
  ) =>
    bounded(
      workflow(
        Effect.gen(function* () {
          const record = yield* read(input.requestId);
          if (
            record?.phase !== "complete" ||
            record.progress.revision !== input.expectedRevision ||
            !record.progress.installationId ||
            !lifecycle.companions
          )
            throw new RequestError(
              "Review the current companion before continuing.",
              409,
            );
          return yield* lifecycle.companions.helper(
            record.progress.installationId,
            record.app,
            record.actionMap,
            "command" in input ? input.command : undefined,
          );
        }),
      ),
    );
  const save = <R extends InstallationRecord>(record: R) => {
    const next = {
      ...record,
      progress: {
        ...record.progress,
        revision: record.progress.revision + 1,
      },
    };
    return db
      .update(installations)
      .set({ json: next })
      .where(eq(installations.requestId, next.progress.requestId))
      .run()
      .pipe(Effect.as(next));
  };
  const publisher = publisherReleases();
  const releaseTarget = Effect.fn(function* ({
    requestId,
    expectedRevision,
  }: ApiInput<"/api/community-apps/releases">) {
    const row = yield* read(requestId);
    if (
      row?.phase !== "complete" ||
      row.progress.revision !== expectedRevision ||
      !row.app.manifest.updates
    )
      throw new RequestError(
        "Refresh Apps and review the installed publisher.",
        409,
      );
    return row.app;
  });
  const dependencyRecords = () =>
    db
      .select({
        requestId: installations.requestId,
        status: sql<
          InstallationRecord["phase"]
        >`json_extract(${installations.json}, '$.phase')`,
        appId: sql<string>`json_extract(${installations.json}, '$.app.manifest.metadata.id')`,
        name: sql<string>`json_extract(${installations.json}, '$.app.manifest.metadata.name')`,
        version: sql<string>`json_extract(${installations.json}, '$.app.manifest.metadata.version')`,
        dependencies: sql<string>`coalesce(json_extract(${installations.json}, '$.app.manifest.dependencies'), '[]')`,
      })
      .from(installations)
      .pipe(
        Effect.map((rows) =>
          rows.map((row) => ({
            ...row,
            dependencies: JSON.parse(row.dependencies) as NonNullable<
              CompiledCommunityApp["manifest"]["dependencies"]
            >,
          })),
        ),
      );
  const assertDependencies = (app: CompiledCommunityApp, requestId: string) =>
    Effect.gen(function* () {
      const records = yield* dependencyRecords();
      for (const dependency of app.manifest.dependencies ?? []) {
        if (
          !records.some(
            (row) =>
              row.requestId !== requestId &&
              row.status === "complete" &&
              row.appId === dependency.id &&
              row.version === dependency.version,
          )
        )
          return yield* Effect.fail(
            new RequestError(
              `Install dependency ${dependency.id} ${dependency.version} first.`,
              409,
            ),
          );
      }
      for (const row of records) {
        if (row.requestId === requestId || row.status === "removed") continue;
        const dependency = row.dependencies.find(
          (item) => item.id === app.manifest.metadata.id,
        );
        if (dependency && dependency.version !== app.manifest.metadata.version)
          return yield* Effect.fail(
            new RequestError(
              `${row.name} requires ${dependency.id} ${dependency.version}. Update its dependency declaration first.`,
              409,
            ),
          );
      }
    });
  const assertNoDependents = (requestId: string, appId: string) =>
    Effect.gen(function* () {
      const records = yield* dependencyRecords();
      const dependent = records.find(
        (row) =>
          row.requestId !== requestId &&
          row.status !== "removed" &&
          row.dependencies.some((dependency) => dependency.id === appId),
      );
      if (dependent)
        return yield* Effect.fail(
          new RequestError(
            `${dependent.name} depends on this app. Remove it first.`,
            409,
          ),
        );
    });
  const readOwnedDrafts = (
    record: InstallationRecord,
    reviewed?: ReadonlyMap<string, number>,
  ) =>
    Effect.gen(function* () {
      const snapshots: AutomationDraft[] = [];
      for (const draft of record.ownedDrafts) {
        const current = (yield* db
          .select()
          .from(automationDrafts)
          .where(eq(automationDrafts.id, draft.definition.id))
          .get())?.json;
        if (
          !current ||
          (reviewed
            ? reviewed.get(draft.definition.id) !== current.revision
            : JSON.stringify(current.definition) !==
              JSON.stringify(draft.definition))
        )
          return yield* Effect.fail(
            new RequestError(
              reviewed
                ? "An app action changed. Review your drafts again."
                : "An app action was edited or removed. Make your own copy before updating or removing the app.",
              409,
            ),
          );
        snapshots.push(current);
      }
      return snapshots;
    });
  const assertDraftsOwned = (record: InstallationRecord) =>
    readOwnedDrafts(record);
  const removeRetired = <R extends InstallationRecord>(record: R) =>
    Effect.gen(function* () {
      let current = record;
      for (const plugin of record.retiredPlugins) {
        const installed = (yield* live("/api/plugins/list", {})).plugins.find(
          (item) => item.manifest.id === plugin.id,
        );
        if (installed) {
          if (
            installed.revision !== plugin.revision ||
            installed.digest !== plugin.digest ||
            installed.origin !== plugin.origin
          )
            return yield* Effect.fail(
              new RequestError(
                "An app integration changed. Review it before removal.",
                409,
              ),
            );
          yield* lifecycle.assertRemovable([], [plugin.id]);
          yield* lifecycle.removePlugin({
            id: plugin.id,
            expectedRevision: installed.revision,
          });
        }
        current = yield* save({
          ...current,
          retiredPlugins: current.retiredPlugins.filter(
            (item) => item.id !== plugin.id,
          ),
        });
      }
      return current;
    });
  const resume = (requestId: string): Workflow<InstallationRecord> =>
    workflow(
      Effect.gen(function* () {
        const initial = yield* read(requestId);
        if (!initial)
          return yield* Effect.fail(
            new RequestError("Community app installation not found", 404),
          );
        if (
          initial.phase === "prepared" ||
          initial.phase === "complete" ||
          initial.phase === "removed"
        )
          return initial;
        const advance = workflow(
          Effect.gen(function* () {
            if (initial.phase === "removing") {
              let record: RemovingRecord = initial;
              yield* assertNoDependents(
                requestId,
                record.app.manifest.metadata.id,
              );
              yield* lifecycle.assertRemovable(
                record.progress.actionIds,
                record.app.plugins.map((plugin) => plugin.id),
              );
              yield* revokeCompanion(record);
              record = yield* removeRetired(record);
              record = yield* db.transaction(() =>
                Effect.gen(function* () {
                  yield* lifecycle.assertRemovable(
                    record.progress.actionIds,
                    record.app.plugins.map((plugin) => plugin.id),
                  );
                  yield* assertDraftsOwned(record);
                  for (const id of record.ownedDrafts.map(
                    (draft) => draft.definition.id,
                  ))
                    yield* db
                      .delete(automationDrafts)
                      .where(eq(automationDrafts.id, id))
                      .run();
                  return yield* save({
                    ...record,
                    ownedDrafts: [],
                    progress: {
                      ...record.progress,
                      plugins: [],
                      error: null,
                    },
                  });
                }),
              );
              yield* lifecycle.removeConfiguration(
                record.app.manifest.metadata.id,
              );
              if (record.progress.installationId && lifecycle.companions)
                yield* lifecycle.companions.purge(
                  record.progress.installationId,
                );
              return yield* finishRemoval(record);
            }
            let record: ImportingRecord | InstallingRecord = initial;
            if (record.progress.operation === "update")
              yield* lifecycle.assertUpdateAllowed(record.progress.actionIds);
            if (record.requiresIdle)
              yield* lifecycle.assertRuntimeIdle(
                record.progress.actionIds,
                record.runtimePluginIds,
              );
            if (!record.progress.upgradePlanId)
              yield* assertDependencies(record.app, requestId);
            yield* lifecycle.configureAssets(record.app);
            record = yield* removeRetired(record);
            if (record.phase === "importing") {
              record = yield* db.transaction(() =>
                Effect.gen(function* () {
                  const current = record;
                  const ids = current.actionMap;
                  const ownedDrafts = yield* assertDraftsOwned(current);
                  {
                    const retained = new Set(Object.values(ids));
                    for (const draft of ownedDrafts)
                      if (!retained.has(draft.definition.id))
                        yield* db
                          .delete(automationDrafts)
                          .where(eq(automationDrafts.id, draft.definition.id))
                          .run();
                  }
                  const imported = current.app.automations
                    ? yield* importActions({
                        ...current.app.automations,
                        definitions: current.app.automations.definitions.map(
                          (definition) => mapDefinition(definition, ids),
                        ),
                        duplicates: "replace",
                        expectedRevisions: Object.fromEntries(
                          ownedDrafts.map((draft) => [
                            draft.definition.id,
                            draft.revision,
                          ]),
                        ),
                      })
                    : { drafts: [] };
                  const next: InstallingRecord = {
                    ...current,
                    phase: "installing",
                    ownedDrafts: imported.drafts,
                    progress: {
                      ...current.progress,
                      actionIds: imported.drafts.map(
                        (draft) => draft.definition.id,
                      ),
                      error: null,
                    },
                  };
                  return yield* save(next);
                }),
              );
            }
            const installedPlugins: InstalledPlugin[] = [];
            for (const source of record.app.plugins) {
              const ids: Record<string, string> = record.actionMap;
              const manifest: CompiledCommunityApp["plugins"][number] =
                source.controls
                  ? {
                      ...source,
                      controls: source.controls.map((control) => ({
                        ...control,
                        actionId: ids[control.actionId],
                      })),
                    }
                  : source;
              const progress = record.progress.plugins.find(
                (item) => item.id === manifest.id,
              )!;
              const digest = pluginDigest(manifest);
              const origin = `community-app:${record.progress.installationId}:${record.progress.digest}`;
              const current = (yield* live(
                "/api/plugins/list",
                {},
              )).plugins.find((item) => item.manifest.id === manifest.id);
              if (
                current &&
                !current.origin.startsWith(
                  `community-app:${record.progress.installationId}:`,
                )
              )
                throw new RequestError(
                  "Another installation owns this plugin catalog entry.",
                  409,
                );
              if (progress.status === "installed") {
                if (
                  !current ||
                  current.revision !== progress.revision ||
                  current.digest !== digest ||
                  current.origin !== origin
                )
                  throw new RequestError(
                    "This installation's catalog entry changed. Review the package again.",
                    409,
                  );
                installedPlugins.push(progress);
                continue;
              }
              // The origin pins this exact request's intended content. A lost reply may
              // be acknowledged without replacing a later unrelated plugin edit.
              const installed =
                current?.digest === digest && current.origin === origin
                  ? current
                  : yield* live("/api/plugins/install", {
                      preview: { manifest, digest, origin },
                      expectedRevision:
                        record.expectedPluginRevisions[manifest.id],
                    });
              const acknowledged: InstalledPlugin = {
                id: manifest.id,
                status: "installed",
                revision: installed.revision,
              };
              installedPlugins.push(acknowledged);
              record = {
                ...record,
                progress: {
                  ...record.progress,
                  error: null,
                  plugins: record.progress.plugins.map((item) =>
                    item.id === manifest.id ? acknowledged : item,
                  ),
                },
              };
              record = yield* save(record);
            }
            if (record.requiresIdle)
              yield* lifecycle.assertRuntimeIdle(
                record.progress.actionIds,
                record.runtimePluginIds,
              );
            yield* lifecycle.configureExtensions(record.app, record.actionMap);
            yield* lifecycle.registerConfiguration(record.app, {
              actionMap: record.actionMap,
              requiresIdle: record.requiresIdle,
            });
            const progress = {
              ...record.progress,
              plugins: installedPlugins,
              error: null,
            };
            const data = {
              ...record,
              runtimePluginIds: record.app.plugins.map((plugin) => plugin.id),
            };
            return yield* save(
              progress.upgradePlanId
                ? {
                    ...data,
                    phase: "prepared",
                    progress: {
                      ...progress,
                      upgradePlanId: progress.upgradePlanId,
                      operation: "update",
                    },
                  }
                : {
                    ...data,
                    phase: "complete",
                    requiresIdle: false,
                    progress: { ...progress },
                  },
            );
          }),
        );
        return yield* advance.pipe(
          Effect.catch((error) =>
            workflow(
              Effect.gen(function* () {
                // A failed checkpoint may follow a committed Live install. Preserve the
                // last durable stage; resume checks Live before repeating that mutation.
                // The owner holds its lifecycle lock; only pending checkpoints can precede a failed advance.
                const [row] = yield* db
                  .update(installations)
                  .set({
                    json: sql`json_set(${installations.json}, '$.progress.error', ${error.message.slice(0, 1000) || "Installation failed"}, '$.progress.revision', json_extract(${installations.json}, '$.progress.revision') + 1)`,
                  })
                  .where(eq(installations.requestId, requestId))
                  .returning();
                return row.json;
              }),
            ),
          ),
        );
      }),
    );
  const readPlan = (planId: string) =>
    db
      .select()
      .from(upgradePlans)
      .where(eq(upgradePlans.planId, planId))
      .get()
      .pipe(Effect.map((row) => row?.json));
  const prepareUpdate = (
    {
      requestId,
      expectedRevision,
      app: input,
      expectedPluginRevisions,
      approvedPermissions,
    }: ApiInput<"/api/community-apps/update">,
    planId?: string,
  ): Workflow<InstallationRecord> =>
    workflow(
      Effect.gen(function* () {
        const app = input;
        reviewPermissions(app, approvedPermissions);
        const digest = createHash("sha256")
          .update(JSON.stringify(app))
          .digest("hex");
        const current = yield* read(requestId);
        if (!current)
          return yield* Effect.fail(
            new RequestError("Community app installation not found", 404),
          );
        if (
          current.progress.upgradePlanId &&
          current.progress.upgradePlanId !== planId
        ) {
          const plan = yield* readPlan(current.progress.upgradePlanId);
          if (plan?.status === "pending")
            return yield* Effect.fail(
              new RequestError(
                "Review this app together with its pending upgrade plan.",
                409,
              ),
            );
        }
        if (
          !planId &&
          current.progress.operation === "update" &&
          current.progress.digest === digest &&
          current.progress.revision > expectedRevision
        )
          return current;
        if (
          current.phase === "removed" ||
          current.progress.operation === "remove" ||
          current.progress.revision !== expectedRevision ||
          !samePublisher(current.app, app)
        )
          return yield* Effect.fail(
            new RequestError("App changed. Review the update again.", 409),
          );
        if (
          JSON.stringify(Object.keys(expectedPluginRevisions).sort()) !==
          JSON.stringify(app.plugins.map((plugin) => plugin.id).sort())
        )
          return yield* Effect.fail(
            new RequestError("Review every plugin revision before updating."),
          );
        yield* lifecycle.assertUpdateAllowed(current.progress.actionIds);
        if (!planId) yield* assertDependencies(app, requestId);
        const plugins = (yield* live("/api/plugins/list", {})).plugins;
        const removedPlugins = current.app.plugins.filter(
          (plugin) => !app.plugins.some((next) => next.id === plugin.id),
        );
        const retiredPlugins = removedPlugins.flatMap((plugin) => {
          const installed = plugins.find(
            (item) => item.manifest.id === plugin.id,
          );
          const owned = current.progress.plugins.find(
            (item) => item.id === plugin.id,
          );
          const acknowledged =
            installed?.origin ===
            `community-app:${current.progress.installationId}:${current.progress.digest}`;
          if (owned?.status !== "installed" && !acknowledged) return [];
          if (
            !installed ||
            (!acknowledged && installed.revision !== owned?.revision)
          )
            throw new RequestError(
              "An app integration changed. Review it before updating.",
              409,
            );
          return [
            {
              id: plugin.id,
              revision: installed.revision,
              digest: installed.digest,
              origin: installed.origin,
            },
          ];
        });
        if (retiredPlugins.length)
          yield* lifecycle.assertRemovable(
            [],
            retiredPlugins.map((plugin) => plugin.id),
          );
        const requiresIdle =
          !!planId ||
          current.requiresIdle ||
          JSON.stringify(runtimeConfiguration(current.app)) !==
            JSON.stringify(runtimeConfiguration(app));
        const runtimePluginIds = [
          ...new Set([
            ...current.runtimePluginIds,
            ...current.app.plugins.map((plugin) => plugin.id),
            ...app.plugins.map((plugin) => plugin.id),
          ]),
        ];
        if (requiresIdle) {
          yield* lifecycle.assertRuntimeIdle(
            current.progress.actionIds,
            runtimePluginIds,
          );
        }
        const previousIds = current.actionMap;
        const removedActions = (current.app.automations?.definitions ?? [])
          .filter(
            (definition) =>
              !app.automations?.definitions.some(
                (next) => next.id === definition.id,
              ),
          )
          .map((definition) => previousIds[definition.id]);
        if (removedActions.length) {
          yield* lifecycle.assertRemovable(current.progress.actionIds, []);
        }
        const ids = Object.fromEntries(
          (app.automations?.definitions ?? []).map((definition) => [
            definition.id,
            previousIds[definition.id] ?? randomUUID(),
          ]),
        );
        if (requiresIdle)
          yield* lifecycle.registerConfiguration(app, {
            preflight: true,
            actionMap: ids,
            requiresIdle,
          });
        return yield* db.transaction(() =>
          Effect.gen(function* () {
            const refreshed = yield* read(requestId);
            if (
              !refreshed ||
              refreshed.progress.revision !== current.progress.revision
            )
              return yield* Effect.fail(
                new RequestError("App changed. Review the update again.", 409),
              );
            if (requiresIdle)
              yield* lifecycle.assertRuntimeIdle(
                current.progress.actionIds,
                runtimePluginIds,
              );
            const ownedDrafts = yield* assertDraftsOwned(current);
            yield* revokeCompanion(current, true);
            return yield* save({
              ...current,
              previous:
                current.phase === "complete" ? current.app : current.previous,
              app,
              expectedPluginRevisions,
              actionMap: ids,
              phase: "importing",
              retiredPlugins: [
                ...new Map(
                  [
                    ...current.retiredPlugins.filter(
                      (plugin) =>
                        !app.plugins.some((next) => next.id === plugin.id),
                    ),
                    ...retiredPlugins,
                  ].map((plugin) => [plugin.id, plugin]),
                ).values(),
              ],
              requiresIdle,
              runtimePluginIds,
              ownedDrafts,
              progress: {
                ...current.progress,
                upgradePlanId: planId,
                operation: "update",
                digest,
                error: null,
                plugins: app.plugins.map((plugin) => ({
                  id: plugin.id,
                  status: "pending" as const,
                  revision: null,
                })),
              },
            });
          }),
        );
      }),
    );
  const planView = (plan: UpgradePlanRecord): Workflow<CommunityUpgradePlan> =>
    workflow(
      Effect.gen(function* () {
        const members: CommunityAppInstallation[] = [];
        for (const id of plan.requestIds) {
          const member = (yield* read(id))!;
          members.push(installationView(member));
        }
        return {
          planId: plan.planId,
          revision: plan.revision,
          status: plan.status,
          installations: members,
        };
      }),
    );
  const resumePlan = (planId: string): Workflow<CommunityUpgradePlan> =>
    workflow(
      Effect.gen(function* () {
        let plan = yield* readPlan(planId);
        if (!plan)
          return yield* Effect.fail(
            new RequestError("Upgrade plan not found", 404),
          );
        if (plan.status === "complete") return yield* planView(plan);
        const prepared: PreparedRecord[] = [];
        for (const id of plan.requestIds) {
          const member = yield* resume(id);
          if (member.phase !== "prepared") return yield* planView(plan);
          prepared.push(member);
        }
        plan = yield* db.transaction(() =>
          Effect.gen(function* () {
            const current = (yield* readPlan(planId))!;
            for (const member of prepared) {
              yield* save({
                ...member,
                phase: "complete",
                requiresIdle: false,
                progress: {
                  ...member.progress,
                  error: null,
                },
              });
            }
            const next: UpgradePlanRecord = {
              ...current,
              revision: current.revision + 1,
              status: "complete",
            };
            yield* db
              .update(upgradePlans)
              .set({ json: next })
              .where(eq(upgradePlans.planId, planId))
              .run();
            return next;
          }),
        );
        return yield* planView(plan);
      }),
    );
  const preparePlan = (input: ApiInput<"/api/community-apps/upgrade-plan">) =>
    workflow(
      Effect.gen(function* () {
        if (Buffer.byteLength(JSON.stringify(input)) > 48 * 1024 * 1024)
          return yield* Effect.fail(
            new RequestError("Combined upgrade plan exceeds 48 MiB", 413),
          );
        const digest = createHash("sha256")
          .update(JSON.stringify(input.updates))
          .digest("hex");
        const existing = yield* readPlan(input.planId);
        if (existing?.digest === digest) return;
        if (
          existing &&
          (existing.status === "complete" ||
            existing.revision !== input.expectedRevision)
        )
          return yield* Effect.fail(
            new RequestError("Upgrade plan changed. Review it again.", 409),
          );
        const ids = input.updates.map((update) => update.requestId);
        if (
          new Set(ids).size !== ids.length ||
          new Set(
            input.updates.map((update) => update.app.manifest.metadata.id),
          ).size !== ids.length
        )
          return yield* Effect.fail(
            new RequestError("Upgrade plan contains duplicate apps"),
          );
        if (
          existing &&
          JSON.stringify([...ids].sort()) !==
            JSON.stringify([...existing.requestIds].sort())
        )
          return yield* Effect.fail(
            new RequestError(
              "Repair must include every original plan member",
              409,
            ),
          );
        yield* db.transaction(() =>
          Effect.gen(function* () {
            const plans = yield* db
              .select()
              .from(upgradePlans)
              .orderBy(asc(upgradePlans.createdAt));
            if (
              plans.some(
                (row) =>
                  row.json.status === "pending" && row.planId !== input.planId,
              )
            )
              return yield* Effect.fail(
                new RequestError(
                  "Complete the pending upgrade plan first",
                  409,
                ),
              );
            const records = (yield* dependencyRecords()).filter(
              (row) => row.status !== "removed" && !ids.includes(row.requestId),
            );
            const targets = input.updates.map((update) => ({
              requestId: update.requestId,
              status: "complete" as const,
              appId: update.app.manifest.metadata.id,
              name: update.app.manifest.metadata.name,
              version: update.app.manifest.metadata.version,
              dependencies: update.app.manifest.dependencies ?? [],
            }));
            const graph = [...records, ...targets];
            for (const row of graph)
              for (const dependency of row.dependencies) {
                if (
                  !graph.some(
                    (target) =>
                      target.appId === dependency.id &&
                      target.version === dependency.version &&
                      target.status === "complete",
                  )
                )
                  return yield* Effect.fail(
                    new RequestError(
                      `${row.name} requires ${dependency.id} ${dependency.version} in the completed plan.`,
                      409,
                    ),
                  );
              }
            const visiting = new Set<string>(),
              visited = new Set<string>();
            const visit = (id: string): boolean => {
              if (visiting.has(id)) return false;
              if (visited.has(id)) return true;
              visiting.add(id);
              for (const dependency of graph.find((row) => row.appId === id)
                ?.dependencies ?? [])
                if (!visit(dependency.id)) return false;
              visiting.delete(id);
              visited.add(id);
              return true;
            };
            if (!graph.every((row) => visit(row.appId)))
              return yield* Effect.fail(
                new RequestError(
                  "Community dependency graph contains a cycle",
                  409,
                ),
              );
            for (const update of input.updates)
              yield* prepareUpdate(update, input.planId);
            if (!existing && plans.length >= 32) {
              const oldest = plans[0];
              yield* db
                .delete(upgradePlans)
                .where(eq(upgradePlans.planId, oldest.planId))
                .run();
            }
            const next: UpgradePlanRecord = {
              planId: input.planId,
              revision: (existing?.revision ?? 0) + 1,
              digest,
              status: "pending",
              requestIds: ids,
            };
            yield* db
              .insert(upgradePlans)
              .values({
                planId: input.planId,
                createdAt: Date.now(),
                json: next,
              })
              .onConflictDoUpdate({
                target: upgradePlans.planId,
                set: { json: next },
              })
              .run();
          }),
        );
      }),
    );
  return {
    "/api/community-apps/upgrade-plan": (input) =>
      bounded(
        workflow(
          Effect.gen(function* () {
            yield* preparePlan(input);
            return yield* resumePlan(input.planId);
          }),
        ),
      ),
    "/api/community-apps/resume-upgrade-plan": ({ planId }) =>
      bounded(resumePlan(planId)),
    "/api/community-apps/upgrade-plans": () =>
      workflow(
        Effect.gen(function* () {
          const rows = yield* db
            .select()
            .from(upgradePlans)
            .orderBy(asc(upgradePlans.createdAt));
          const plans: CommunityUpgradePlan[] = [];
          for (const row of rows) plans.push(yield* planView(row.json));
          return { plans };
        }),
      ),
    "/api/community-apps/list": () =>
      workflow(
        db
          .select({
            json: sql<string>`json_object('phase', json_extract(${installations.json}, '$.phase'), 'progress', json_extract(${installations.json}, '$.progress'), 'app', json_object('manifest', json_object('metadata', json_extract(${installations.json}, '$.app.manifest.metadata'))))`.mapWith(
              (value) =>
                JSON.parse(value) as Parameters<typeof installationView>[0],
            ),
          })
          .from(installations)
          .orderBy(asc(installations.requestId))
          .pipe(
            Effect.map((rows) => ({
              installations: rows.map((row) => installationView(row.json)),
            })),
          ),
      ),
    "/api/community-apps/releases": (input) =>
      workflow(
        Effect.gen(function* () {
          const result = yield* publisher.list(yield* releaseTarget(input));
          yield* releaseTarget(input);
          return result;
        }),
      ),
    "/api/community-apps/download": (input) =>
      workflow(
        Effect.gen(function* () {
          const result = yield* publisher.download(
            yield* releaseTarget(input),
            input.release,
          );
          yield* releaseTarget(input);
          return result;
        }),
      ),
    "/api/community-apps/summary": ({ requestId }) =>
      workflow(
        Effect.gen(function* () {
          const record = yield* read(requestId);
          if (!record)
            throw new RequestError("Community app installation not found", 404);
          const { app } = record;
          return {
            installation: installationView(record),
            metadata: app.manifest.metadata,
            ...(record.previous
              ? { previousVersion: record.previous.manifest.metadata.version }
              : {}),
            permissions: communityPermissions(app),
            ...(app.manifest.updates ? { updates: app.manifest.updates } : {}),
            settingsVersion: app.manifest.settingsVersion ?? 1,
            ...(app.samples ? { samples: app.samples } : {}),
            ...(app.readme ? { readme: app.readme } : {}),
            ...(app.manifest.companion
              ? { companion: app.manifest.companion }
              : {}),
            assets: (app.assets ?? []).map(({ path, bytes, mime }) => ({
              path,
              bytes,
              mime,
            })),
            templates: (app.templates ?? []).map(({ id, overlay }) => ({
              id,
              name: overlay.name,
            })),
          };
        }),
      ),
    "/api/community-apps/review": ({ requestId }) =>
      workflow(
        Effect.gen(function* () {
          const current = yield* read(requestId);
          if (!current)
            return yield* Effect.fail(
              new RequestError("Community app installation not found", 404),
            );
          return { app: current.app, installation: installationView(current) };
        }),
      ),
    "/api/community-apps/resume": ({ requestId, review }) =>
      bounded(
        workflow(
          Effect.gen(function* () {
            const removed = yield* removedReceipt(requestId);
            if (removed) return removed;
            const member = yield* read(requestId);
            if (
              member?.progress.upgradePlanId &&
              (yield* readPlan(member.progress.upgradePlanId))?.status ===
                "pending"
            ) {
              const plan = yield* resumePlan(member.progress.upgradePlanId);
              return plan.installations.find(
                (item) => item.requestId === requestId,
              )!;
            }
            if (review)
              yield* db.transaction(() =>
                Effect.gen(function* () {
                  const current = yield* read(requestId);
                  if (
                    !current ||
                    current.progress.revision !== review.expectedRevision ||
                    current.phase === "complete" ||
                    current.phase === "removed"
                  )
                    return yield* Effect.fail(
                      new RequestError(
                        "Installation changed. Review it again before resuming.",
                        409,
                      ),
                    );
                  const pending = current.progress.plugins
                    .filter((plugin) => plugin.status === "pending")
                    .map((plugin) => plugin.id)
                    .sort();
                  if (
                    JSON.stringify(pending) !==
                    JSON.stringify(
                      Object.keys(review.expectedPluginRevisions).sort(),
                    )
                  )
                    return yield* Effect.fail(
                      new RequestError(
                        "Review revisions for exactly the pending plugins.",
                      ),
                    );
                  const next = {
                    ...current,
                    expectedPluginRevisions: {
                      ...current.expectedPluginRevisions,
                      ...review.expectedPluginRevisions,
                    },
                  };
                  next.progress = { ...next.progress, error: null };
                  yield* save(next);
                }),
              );
            return installationView(yield* resume(requestId));
          }),
        ),
      ),
    "/api/community-apps/previous": ({ requestId, expectedRevision }) =>
      workflow(
        Effect.gen(function* () {
          const record = yield* read(requestId);
          if (
            !record?.previous ||
            record.phase !== "complete" ||
            record.progress.revision !== expectedRevision
          )
            throw new RequestError(
              "Refresh Apps to review the previous package.",
              409,
            );
          if (!samePublisher(record.app, record.previous))
            throw new RequestError(
              "The previous package cannot retain the current publisher identity.",
              409,
            );
          assertManagedSource(record.previous);
          return record.previous;
        }),
      ),
    "/api/community-apps/helper": (input) => manageHelper(input),
    "/api/community-apps/helper-status": (input) => manageHelper(input),
    "/api/community-apps/pair": ({ requestId, expectedRevision, days }) =>
      bounded(
        workflow(
          Effect.gen(function* () {
            const record = yield* read(requestId);
            if (
              !record ||
              record.phase !== "complete" ||
              record.progress.revision !== expectedRevision ||
              !record.progress.installationId ||
              !record.app.manifest.companion ||
              !lifecycle.companions
            )
              throw new RequestError(
                "Review the current companion before pairing.",
                409,
              );
            return yield* lifecycle.companions.pair(
              record.progress.installationId,
              record.app.manifest.companion,
              record.actionMap,
              days,
            );
          }),
        ),
      ),
    "/api/community-apps/copy": ({ requestId, expectedRevision, drafts }) =>
      bounded(
        workflow(
          db.transaction(() =>
            Effect.gen(function* () {
              const record = yield* read(requestId);
              const revisions = new Map(
                drafts.map((draft) => [draft.id, draft.expectedRevision]),
              );
              if (
                record?.phase !== "complete" ||
                record.progress.revision !== expectedRevision ||
                !record.app.automations ||
                record.ownedDrafts.length !== drafts.length ||
                revisions.size !== drafts.length
              )
                throw new RequestError(
                  "Review all installed action drafts before copying.",
                  409,
                );
              const originals = yield* readOwnedDrafts(record, revisions);
              const fields = record.app.manifest.settings ?? [];
              const values = fields.length
                ? (yield* lifecycle.readSettings(
                    record.app.manifest.metadata.id,
                  )).values
                : {};
              const definitions = yield* Effect.try({
                try: () =>
                  originals.map(({ definition }) =>
                    resolveCommunityBindings(
                      {
                        ...definition,
                        name: ("My " + definition.name).slice(0, 100),
                      },
                      fields,
                      values,
                    ),
                  ),
                catch: (error) =>
                  new RequestError(
                    error instanceof Error
                      ? error.message
                      : "Check connection settings",
                    409,
                  ),
              });
              // Authoring remaps the full call graph. Both imports share a Studio
              // transaction, with no deployment writes or copied credentials.
              const copies = yield* importActions({
                ...record.app.automations,
                definitions,
                duplicates: "copy",
              });
              yield* importActions({
                ...record.app.automations,
                definitions: record.ownedDrafts.map(
                  (draft) => draft.definition,
                ),
                duplicates: "replace",
                expectedRevisions: Object.fromEntries(revisions),
              });
              return copies;
            }),
          ),
        ),
      ),
    "/api/community-apps/activate": ({
      requestId,
      expectedRevision,
      drafts,
      commandApproval,
    }) =>
      bounded(
        workflow(
          Effect.gen(function* () {
            const record = yield* read(requestId);
            if (
              !record ||
              record.phase !== "complete" ||
              record.progress.revision !== expectedRevision
            )
              throw new RequestError(
                "App changed. Review activation again.",
                409,
              );
            const ids = record.progress.actionIds;
            if (
              !ids.length ||
              JSON.stringify([...ids].sort()) !==
                JSON.stringify(drafts.map((draft) => draft.id).sort())
            )
              throw new RequestError(
                "Review each installed action before activating.",
                409,
              );
            return yield* lifecycle.changeDeployment(
              ids,
              drafts,
              commandApproval,
            );
          }),
        ),
      ),
    "/api/community-apps/cancel": ({ requestId, expectedRevision }) =>
      bounded(
        workflow(
          Effect.gen(function* () {
            const removed = yield* removedReceipt(requestId);
            if (removed) return removed;
            const current = yield* read(requestId);
            if (
              !current ||
              (current.phase !== "importing" &&
                current.phase !== "installing") ||
              current.progress.operation !== "install" ||
              current.progress.revision !== expectedRevision
            )
              throw new RequestError(
                "Only an unfinished new installation can be cancelled.",
                409,
              );
            const ids = current.progress.actionIds;
            const catalog = (yield* live("/api/plugins/list", {})).plugins;
            const retiredPlugins = catalog
              .filter(
                (plugin) =>
                  plugin.origin ===
                    `community-app:${current.progress.installationId}:${current.progress.digest}` &&
                  plugin.manifest.id === current.app.manifest.metadata.id,
              )
              .map(({ manifest, revision, digest, origin }) => ({
                id: manifest.id,
                revision,
                digest,
                origin,
              }));
            yield* lifecycle.assertRemovable(
              ids,
              retiredPlugins.map((plugin) => plugin.id),
            );
            yield* db.transaction(() =>
              Effect.gen(function* () {
                yield* assertDraftsOwned(current);
                yield* save({
                  ...current,
                  phase: "removing",
                  retiredPlugins,
                  progress: {
                    ...current.progress,
                    operation: "remove",
                    plugins: retiredPlugins.map(({ id, revision }) => ({
                      id,
                      revision,
                      status: "installed" as const,
                    })),
                    error: null,
                  },
                });
              }),
            );
            return installationView(yield* resume(requestId));
          }),
        ),
      ),
    "/api/community-apps/deactivate": ({ requestId, expectedRevision }) =>
      bounded(
        workflow(
          Effect.gen(function* () {
            const current = yield* db.transaction(() =>
              Effect.gen(function* () {
                const record = yield* read(requestId);
                if (
                  !record ||
                  record.phase === "removed" ||
                  record.progress.revision !== expectedRevision
                )
                  return yield* Effect.fail(
                    new RequestError(
                      "App changed. Review deactivation again.",
                      409,
                    ),
                  );
                return record;
              }),
            );
            yield* revokeCompanion(current);
            return yield* lifecycle.changeDeployment(
              current.progress.actionIds,
            );
          }),
        ),
      ),
    "/api/community-apps/update": (input) =>
      bounded(
        workflow(
          Effect.gen(function* () {
            yield* prepareUpdate(input);
            return installationView(yield* resume(input.requestId));
          }),
        ),
      ),
    "/api/community-apps/remove": ({ requestId, expectedRevision }) =>
      bounded(
        workflow(
          Effect.gen(function* () {
            const removed = yield* removedReceipt(requestId);
            if (removed) return removed;
            const current = yield* read(requestId);
            if (!current)
              return yield* Effect.fail(
                new RequestError("Community app installation not found", 404),
              );
            if (current.progress.operation === "remove")
              return installationView(yield* resume(requestId));
            if (
              current.phase !== "complete" ||
              current.progress.revision !== expectedRevision
            )
              return yield* Effect.fail(
                new RequestError("App changed. Review removal again.", 409),
              );
            yield* assertNoDependents(
              requestId,
              current.app.manifest.metadata.id,
            );
            yield* lifecycle.assertRemovable(
              current.progress.actionIds,
              current.app.plugins.map((plugin) => plugin.id),
            );
            // Verify Live's durable event intents before retiring the catalog or
            // deleting drafts. The Live owner repeats the check at removal.
            yield* lifecycle.registerConfiguration(current.app, {
              actionMap: current.actionMap,
              requiresIdle: true,
              preflight: true,
            });
            const plugins = (yield* live("/api/plugins/list", {})).plugins;
            const retiredPlugins = current.app.plugins.map((plugin) => {
              const installed = plugins.find(
                (item) => item.manifest.id === plugin.id,
              );
              const owned = current.progress.plugins.find(
                (item) => item.id === plugin.id,
              );
              if (
                !installed ||
                installed.revision !== owned?.revision ||
                installed.origin !==
                  `community-app:${current.progress.installationId}:${current.progress.digest}`
              )
                throw new RequestError(
                  "An app integration changed. Review it before removing.",
                  409,
                );
              return {
                id: plugin.id,
                revision: installed.revision,
                digest: installed.digest,
                origin: installed.origin,
              };
            });
            yield* db.transaction(() =>
              Effect.gen(function* () {
                yield* lifecycle.assertRemovable(
                  current.progress.actionIds,
                  current.app.plugins.map((plugin) => plugin.id),
                );
                yield* assertDraftsOwned(current);
                yield* save({
                  ...current,
                  retiredPlugins,
                  phase: "removing",
                  progress: {
                    ...current.progress,
                    operation: "remove",
                    error: null,
                  },
                });
              }),
            );
            return installationView(yield* resume(requestId));
          }),
        ),
      ),
    "/api/community-apps/install": ({
      requestId,
      app: input,
      expectedPluginRevisions,
      approvedPermissions,
    }) =>
      bounded(
        workflow(
          Effect.gen(function* () {
            const app = input;
            reviewPermissions(app, approvedPermissions);
            const digest = createHash("sha256")
              .update(JSON.stringify(app))
              .digest("hex");
            const removed = yield* removedReceipt(requestId);
            if (removed) {
              if (removed.digest !== digest)
                throw new RequestError(
                  "Installation request ID already belongs to different content.",
                  409,
                );
              return removed;
            }
            const pluginIds = app.plugins.map((plugin) => plugin.id).sort();
            if (
              JSON.stringify(Object.keys(expectedPluginRevisions).sort()) !==
              JSON.stringify(pluginIds)
            )
              return yield* Effect.fail(
                new RequestError(
                  "Review every plugin revision before installing.",
                ),
              );
            yield* db.transaction(() =>
              Effect.gen(function* () {
                const previous = yield* read(requestId);
                if (previous) {
                  if (
                    previous.progress.digest !== digest ||
                    pluginIds.some(
                      (id) =>
                        previous.expectedPluginRevisions[id] !==
                        expectedPluginRevisions[id],
                    )
                  )
                    return yield* Effect.fail(
                      new RequestError(
                        "Installation request ID already belongs to different content.",
                        409,
                      ),
                    );
                  return;
                }
                const existing = yield* dependencyRecords();
                if (
                  existing.some((row) => row.appId === app.manifest.metadata.id)
                )
                  return yield* Effect.fail(
                    new RequestError(
                      "This app is already installed. Update the existing installation.",
                      409,
                    ),
                  );
                yield* assertDependencies(app, requestId);
                if (
                  app.plugins.length &&
                  (yield* live("/api/plugins/list", {})).plugins.some(
                    (item) => item.manifest.id === app.manifest.metadata.id,
                  )
                )
                  throw new RequestError(
                    "Another installation owns this plugin catalog entry.",
                    409,
                  );
                const [total] = yield* db
                  .select({ value: count() })
                  .from(installations);
                if (total.value >= 64)
                  return yield* Effect.fail(
                    new RequestError(
                      "Remove an installed app first (64 active or pending installations maximum).",
                      409,
                    ),
                  );
                const record: InstallationRecord = {
                  app,
                  expectedPluginRevisions,
                  phase: "importing",
                  requiresIdle: false,
                  runtimePluginIds: app.plugins.map((plugin) => plugin.id),
                  ownedDrafts: [],
                  actionMap: Object.fromEntries(
                    (app.automations?.definitions ?? []).map((definition) => [
                      definition.id,
                      randomUUID(),
                    ]),
                  ),
                  retiredPlugins: [],
                  progress: {
                    requestId,
                    installationId: randomUUID(),
                    operation: "install",
                    revision: 1,
                    digest,
                    actionIds: [],
                    plugins: app.plugins.map((plugin) => ({
                      id: plugin.id,
                      status: "pending",
                      revision: null,
                    })),
                    error: null,
                  },
                };
                yield* lifecycle.registerConfiguration(app, {
                  actionMap: record.actionMap,
                  requiresIdle: false,
                  preflight: true,
                });
                yield* db
                  .insert(installations)
                  .values({ requestId, json: record })
                  .run();
              }),
            );
            return installationView(yield* resume(requestId));
          }),
        ),
      ),
  } satisfies Omit<
    EffectApiHandlersFor<"/api/community-apps/">,
    "/api/community-apps/asset" | "/api/community-apps/template"
  >;
});
