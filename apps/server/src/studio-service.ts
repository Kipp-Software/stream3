import { makeManagedCompanions } from "./managed-companion.ts";
import { communityCompanions } from "./community-companion.ts";
import { communityMedia } from "./community-media.ts";
import {
  makeCommunityApps,
  prepareCommunityActivation,
} from "./community-apps.ts";
import * as Effect from "effect/Effect";
import { ApiError, Stream3Client } from "@stream3/client";
import {
  communityGrantName,
  reviewedCommandBindings,
  isApiPath,
  api,
  referencesSound,
  type ApiInput,
  type ApiOutput,
  type ApiPath,
  type AutomationSaved,
  type Overlay,
  type Snapshot,
  type SyncCursor,
} from "@stream3/contracts";
import { effectApiRouter, type RouteHandlers } from "@stream3/live/api-router";
import { publicationClient } from "@stream3/live/publication-client";
import {
  external,
  workflow,
  superviseConsumer,
  type Workflow,
} from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { notifyStudioChange, type Store } from "./store.ts";
import { designAssets } from "./assets.ts";
import { designService } from "./design-service.ts";
import { makePublicationTransfer } from "./publication-transfer.ts";
import {
  actionClosure,
  automationDrafts,
  makeAutomationAuthoring,
} from "./automation-authoring.ts";
import { executeScript } from "@stream3/live/automation/script-process";
import { makeAutomationDeploymentRequests } from "./automation-deployment-requests.ts";
import { makeAutomationTransfer } from "./automation-transfer.ts";

const usesPlugins = (overlay: Overlay) =>
  overlay.layers.some((layer) => layer.kind === "plugin");

/** Studio owns editing and transfer scopes. Live commands and show projections
 * cross the authenticated protocol; releasing this service never stops live. */
export const makeStudioService = Effect.fn(function* (options: {
  store: Store;
  live: { url: string; token: string };
  changed: () => void;
}) {
  const { store } = options;
  const changed = () => notifyStudioChange(options.changed);
  const client = new Stream3Client({ ...options.live, name: "Studio" });
  const forward = <P extends ApiPath>(path: P, input: unknown) =>
    external(async (signal) => {
      try {
        return await client.forward(path, input, {
          signal,
        });
      } catch (error) {
        throw error instanceof ApiError
          ? new RequestError(error.message, error.status)
          : new RequestError(
              "Live request interrupted. Refresh state before retrying an action.",
              503,
            );
      }
    });
  const live: <P extends ApiPath>(
    path: P,
    input: ApiInput<P>,
  ) => Workflow<ApiOutput<P>> = forward;
  const initial = yield* live("/api/live/state", {});
  if (initial.hostId !== store.state.hostId)
    return yield* Effect.fail(
      new RequestError("Live engine belongs to another installation", 409),
    );
  const assets = designAssets(store, {
    read: (hash) => live("/api/community-assets/read", { hash }),
    restore: (assets) => live("/api/community-assets/restore", { assets }),
  });
  const prepareActions = (actions: readonly AutomationSaved[]) =>
    prepareCommunityActivation(store.orm, actions, (appId) =>
      live("/api/community-settings/read", { appId }),
    );
  const authoring = yield* makeAutomationAuthoring(
    store.orm,
    (input) => live("/api/automations/preview", input),
    executeScript,
    (drafts) =>
      prepareActions(
        drafts.map((draft) => ({ ...draft, enabled: false })),
      ).pipe(
        Effect.map((items) =>
          items.map(({ definition, revision }) => ({ definition, revision })),
        ),
      ),
  );
  const automationDeployment = yield* makeAutomationDeploymentRequests(
    store.orm,
    prepareActions,
  );
  yield* makeAutomationTransfer({
    requests: automationDeployment,
    deploy: (request) => live("/api/automations/deploy", request),
    changed,
  });
  const publisher = publicationClient(options.live);
  yield* makePublicationTransfer({
    store,
    changed,
    asset: (id) => assets.read(id).pipe(Effect.map(({ bytes }) => bytes)),
    client: publisher,
  });
  let cursor: SyncCursor | undefined;
  let connected = false;
  yield* Effect.forkScoped(
    Effect.forever(
      Effect.gen(function* () {
        const packet = yield* live("/api/live/sync", { cursor, waitMs: 10000 });
        // Draft data is fetched separately. Output-only plugin changes need
        // no Studio snapshot when no draft consumes a component.
        const fields = Object.keys(packet.patch);
        if (
          !connected ||
          packet.reset ||
          fields.some((field) => field !== "pluginRevision") ||
          (packet.patch.pluginRevision !== undefined &&
            store.state.documents.some(({ overlay }) => usesPlugins(overlay)))
        )
          changed();
        connected = true;
        cursor = { epoch: packet.epoch, sequence: packet.sequence };
      }).pipe(
        Effect.catch(() =>
          Effect.gen(function* () {
            if (connected) changed();
            connected = false;
            cursor = undefined;
            yield* Effect.sleep(1000);
          }),
        ),
      ),
    ).pipe(superviseConsumer("Studio Live subscription")),
  );

  const snapshot = (overlayId?: string) =>
    workflow(
      Effect.gen(function* () {
        const id = store.requireDocument(overlayId).overlay.id;
        const show = yield* live("/api/live/state", { overlayId: id });
        const state = store.state;
        const document = store.requireDocument(id);
        const deployment = yield* store.publicationRequests.status(id);
        const outputs = new Map(
          show.outputs.map((output) => [output.id, output]),
        );
        const versions = yield* store.versionSummaries();
        const overlays = state.documents.map((document) => {
          const output = outputs.get(document.overlay.id);
          return {
            id: document.overlay.id,
            revision: document.revision,
            name: document.overlay.name,
            pinned: document.pinned,
            template: document.template,
            archived: document.status === "archived",
            trashed: document.status === "trashed",
            publishedVersion: output?.version ?? 0,
            publishedAlerts: output?.publishedAlerts ?? [],
            versions: versions.get(document.overlay.id) ?? [],
          };
        });
        const history = yield* store.versionPage(id);
        return {
          hostId: state.hostId,
          hostName: show.hostName,
          pluginData: usesPlugins(document.overlay)
            ? yield* live("/api/plugins/data", { overlay: document.overlay })
            : {},
          revision: document.revision,
          overlay: document.overlay,
          output: {
            published: show.publication?.overlay ?? null,
            revision: show.publication?.revision ?? 0,
            version: show.publication?.version ?? 0,
            deployment,
          },
          history: history.items,
          historyNextCursor: history.nextCursor,
          overlays,
          assets: yield* assets.list(id),
          activity: [...show.activity],
          widgetControls: show.widgetControls,
          metrics: show.metrics,
          accounts: show.accounts,
          twitchBot: show.twitchBot,
          kickBot: show.kickBot,
          youtubeBot: show.youtubeBot,
          alertPlayback: show.alertPlayback,
          obs: show.obs,
          multistream: show.multistream,
          devices: show.devices,
          remote: show.remote,
        } satisfies Snapshot;
      }),
    );
  // Commit selected draft revisions and their immutable live transfer together. A failed
  // revision check or a pending transfer leaves the editor's save untouched.
  const saveAndApply = <A>(
    save: Workflow<A>,
    selectedIds: (result: A) => readonly string[],
    enablement?: { id: string; enabled: boolean },
  ) =>
    workflow(
      Effect.gen(function* () {
        const liveDeployment = yield* live("/api/automations/deployment", {});
        return yield* store.orm.transaction(() =>
          Effect.gen(function* () {
            const local =
              yield* automationDeployment.handlers[
                "/api/automation-drafts/deployment"
              ]();
            const base =
              local.status === "active" &&
              local.receipt.generation >
                (liveDeployment?.receipt.generation ?? 0)
                ? local
                : liveDeployment;
            const result = yield* save;
            const { drafts } =
              yield* authoring["/api/automation-drafts/list"]();
            const selection = actionClosure(drafts, selectedIds(result));
            if (!selection.length) return result;
            const selected = new Set(
              selection.map((draft) => draft.definition.id),
            );
            const retained = new Map(
              (base?.request.definitions ?? [])
                .filter((item) => !selected.has(item.definition.id))
                .map((item) => [item.definition.id, item]),
            );
            const previous = new Map(
              (base?.request.definitions ?? []).map((item) => [
                item.definition.id,
                item,
              ]),
            );
            const applying = [];
            for (const { definition, revision } of selection) {
              const id = definition.id;
              const active = previous.get(id);
              const bindings = reviewedCommandBindings(definition, active);
              if (!bindings)
                return yield* Effect.fail(
                  new RequestError(
                    "This action has remapped or disabled commands. Deactivate it in Apps before changing the original commands, then review its deployment again.",
                    409,
                  ),
                );
              const enabled =
                enablement?.id === id
                  ? enablement.enabled
                  : (active?.enabled ?? false);
              applying.push({
                id,
                expectedRevision: revision,
                enabled,
                expectedSettingsRevision: enabled
                  ? active?.communityRevision
                  : undefined,
                bindings: bindings.map(({ trigger, commands }) => ({
                  trigger,
                  commands: [...commands],
                })),
              });
            }
            yield* automationDeployment.stage(
              {
                expectedGeneration: base?.receipt.generation ?? 0,
                retained: [...retained.values()],
                drafts: applying,
              },
              previous,
            );
            return result;
          }),
        );
      }),
    );
  const assertStoppedExtensions = (actionIds: readonly string[]) =>
    workflow(
      Effect.gen(function* () {
        const ids = new Set(actionIds);
        const current = yield* live("/api/community-extensions/list", {});
        if (
          current.extensions.some(
            (item) =>
              (item.status === "running" || item.status === "stopping") &&
              ids.has(item.definition.actionId),
          )
        )
          return yield* Effect.fail(
            new RequestError(
              "Stop this app's managed extensions before updating or removing it.",
              409,
            ),
          );
      }),
    );
  const assertActionsIdle = (actionIds: readonly string[]) =>
    workflow(
      Effect.gen(function* () {
        yield* assertStoppedExtensions(actionIds);
        const ids = new Set(actionIds);
        const staged =
          yield* automationDeployment.handlers[
            "/api/automation-drafts/deployment"
          ]();
        if (
          (staged.status === "pending" || staged.status === "failed") &&
          staged.request.definitions.some((item) => ids.has(item.definition.id))
        )
          return yield* Effect.fail(
            new RequestError(
              "Resolve the pending or failed deployment containing this app before removal or migration.",
              409,
            ),
          );
        const deployed = yield* live("/api/automations/deployment", {});
        if (
          deployed?.request.definitions.some((item) =>
            ids.has(item.definition.id),
          )
        )
          return yield* Effect.fail(
            new RequestError(
              "Undeploy this app's actions before removing them.",
              409,
            ),
          );
        const runtime = yield* live("/api/automations/list", {});
        for (const summary of runtime.runs) {
          if (!["queued", "running", "waiting"].includes(summary.status))
            continue;
          if (ids.has(summary.automationId))
            return yield* Effect.fail(
              new RequestError(
                "Wait for or cancel this app's active runs before removing or migrating it.",
                409,
              ),
            );
          if (!ids.size) continue;
          const run = yield* live("/api/automations/inspect", {
            id: summary.id,
          });
          if (
            ["queued", "running", "waiting"].includes(run.status) &&
            run.dependencies.some((dependency) =>
              ids.has(dependency.definition.definition.id),
            )
          )
            return yield* Effect.fail(
              new RequestError(
                "An active run still uses this app. Wait for or cancel that run first.",
                409,
              ),
            );
        }
      }),
    );
  const assertRuntimeIdle = (
    actionIds: readonly string[],
    pluginIds: readonly string[],
  ) =>
    workflow(
      Effect.gen(function* () {
        yield* assertActionsIdle(actionIds);
        const pendingPublications = yield* store.publicationRequests.pending();
        if (
          pendingPublications.some((request) =>
            request.publication?.overlay.layers.some(
              (layer) =>
                layer.kind === "plugin" &&
                pluginIds.includes(layer.plugin.manifest.id),
            ),
          )
        )
          return yield* Effect.fail(
            new RequestError(
              "Resolve the pending publication using this app before changing its runtime configuration.",
              409,
            ),
          );
        if (
          store.state.documents.some((document) =>
            document.publication?.overlay.layers.some(
              (layer) =>
                layer.kind === "plugin" &&
                pluginIds.includes(layer.plugin.manifest.id),
            ),
          )
        )
          return yield* Effect.fail(
            new RequestError(
              "Unpublish this app's components before changing its runtime configuration.",
              409,
            ),
          );
      }),
    );
  const managed = yield* makeManagedCompanions(
    store.directory,
    () => live("/api/developer/grants", {}),
    (id) => live("/api/developer/revoke-grant", { id }),
    (id) => live("/api/developer/test-companion", { id }),
  );
  const communityApps = yield* makeCommunityApps(
    store.orm,
    authoring["/api/automation-drafts/import"],
    live,
    {
      companions: communityCompanions(live, managed),
      readSettings: (appId) => live("/api/community-settings/read", { appId }),
      changeDeployment: (actionIds, activate, commandApproval) =>
        workflow(
          Effect.gen(function* () {
            yield* assertStoppedExtensions(actionIds);
            const ids = new Set(actionIds);
            const liveDeployment = yield* live(
              "/api/automations/deployment",
              {},
            );
            return yield* store.orm.transaction(() =>
              Effect.gen(function* () {
                const local =
                  yield* automationDeployment.handlers[
                    "/api/automation-drafts/deployment"
                  ]();
                if (local.status === "pending")
                  return yield* Effect.fail(
                    new RequestError(
                      "An automation deployment is still pending",
                      409,
                    ),
                  );
                const base =
                  local.status === "active" &&
                  local.receipt.generation >
                    (liveDeployment?.receipt.generation ?? 0)
                    ? local
                    : liveDeployment;
                const retained = (base?.request.definitions ?? []).filter(
                  (item) => !ids.has(item.definition.id),
                );
                if (activate)
                  return yield* automationDeployment.stage({
                    expectedGeneration: base?.receipt.generation ?? 0,
                    drafts: activate,
                    commandApproval,
                    retained,
                  });
                // A failed first deployment can still be retried. Explicit
                // deactivation supersedes it with the acknowledged catalog.
                const failed =
                  local.status === "failed" &&
                  local.request.definitions.some((item) =>
                    ids.has(item.definition.id),
                  );
                if (!base && !failed) return { status: "none" as const };
                if (
                  !failed &&
                  base &&
                  retained.length === base.request.definitions.length
                )
                  return {
                    status: "active" as const,
                    request: base.request,
                    receipt: base.receipt,
                  };
                if (
                  retained.some((item) =>
                    item.definition.steps.some(
                      (step) =>
                        (step.type === "call" || step.type === "enqueue") &&
                        ids.has(step.automationId),
                    ),
                  )
                )
                  return yield* Effect.fail(
                    new RequestError(
                      "Other deployed actions call this app. Deactivate those callers first.",
                      409,
                    ),
                  );
                return yield* automationDeployment.stage({
                  expectedGeneration: base?.receipt.generation ?? 0,
                  drafts: [],
                  retained,
                });
              }),
            );
          }),
        ),
      assertUpdateAllowed: assertStoppedExtensions,
      assertRuntimeIdle,
      configureAssets: (app) => {
        const hashes = new Set(
          app.plugins.flatMap((plugin) =>
            plugin.components.flatMap((component) =>
              component.html !== undefined
                ? (component.assets?.map((asset) => asset.hash) ?? [])
                : [],
            ),
          ),
        );
        return live("/api/community-assets/configure", {
          appId: app.manifest.metadata.id,
          componentHashes: [...hashes],
          assets: (app.assets ?? []).filter(
            (asset) =>
              hashes.has(asset.hash) || asset.mime.startsWith("audio/"),
          ),
        }).pipe(Effect.asVoid);
      },
      configureExtensions: (app, actionMap) =>
        live("/api/community-extensions/configure", {
          appId: app.manifest.metadata.id,
          extensions: (app.manifest.extensions ?? []).map((extension) => ({
            ...extension,
            actionId: actionMap[extension.actionId],
          })),
        }).pipe(Effect.asVoid),
      registerConfiguration: (app, context) =>
        live("/api/community-runtime/configure", {
          appId: app.manifest.metadata.id,
          preflight: context.preflight,
          actionMap: context.actionMap,
          pluginIds: app.plugins.map((plugin) => plugin.id),
          requiresIdle: context.requiresIdle,
          resources: app.manifest.resources ?? {
            collections: [],
            jobNamespaces: [],
          },
          fields: (app.manifest.settings ?? []).map((field) =>
            field.type === "observe"
              ? { ...field, actionId: context.actionMap[field.actionId] }
              : field,
          ),
          requests: app.manifest.requests ?? [],
          pollAuthorizations: app.plugins.flatMap((plugin) =>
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
          schemaVersion: app.manifest.settingsVersion ?? 1,
          migrations: app.manifest.settingsMigrations ?? [],
        }).pipe(Effect.asVoid),
      removeConfiguration: (appId) =>
        live("/api/community-extensions/remove", { appId }).pipe(
          Effect.andThen(live("/api/community-settings/remove", { appId })),
          Effect.andThen(live("/api/community-assets/remove", { appId })),
          Effect.asVoid,
        ),
      removePlugin: (input) => live("/api/plugins/remove", input),
      assertRemovable: (actionIds, pluginIds) =>
        workflow(
          Effect.gen(function* () {
            yield* assertActionsIdle(actionIds);
            const ids = new Set(actionIds);
            const local = yield* authoring["/api/automation-drafts/list"]();
            if (
              local.drafts.some(
                (item) =>
                  !ids.has(item.definition.id) &&
                  item.definition.steps.some(
                    (step) =>
                      (step.type === "call" || step.type === "enqueue") &&
                      ids.has(step.automationId),
                  ),
              )
            )
              return yield* Effect.fail(
                new RequestError(
                  "Other action drafts reference this app. Remove those references first.",
                  409,
                ),
              );
            if (
              store.state.documents.some((document) =>
                [document.overlay, document.publication?.overlay].some(
                  (overlay) =>
                    overlay?.layers.some(
                      (layer) =>
                        layer.kind === "plugin" &&
                        pluginIds.includes(layer.plugin.manifest.id),
                    ),
                ),
              )
            )
              return yield* Effect.fail(
                new RequestError(
                  "Remove this app's components from overlay drafts and publications first.",
                  409,
                ),
              );
          }),
        ),
    },
  );
  const editing = effectApiRouter({
    ...communityApps,
    ...communityMedia(
      store,
      assets,
      communityApps["/api/community-apps/review"],
    ),
    ...authoring,
    ...automationDeployment.handlers,
    "/api/automation-drafts/save": (input) =>
      saveAndApply(
        authoring["/api/automation-drafts/save"](input),
        (result) => [result.definition.id],
        input.enabled === undefined
          ? undefined
          : { id: input.definition.id, enabled: input.enabled },
      ),
    "/api/automation-drafts/import": (input) =>
      saveAndApply(
        authoring["/api/automation-drafts/import"](input),
        (result) => result.drafts.map((draft) => draft.definition.id),
      ),
    ...designService(
      store,
      assets,
      (overlayId) => live("/api/obs/overlay-references", { overlayId }),
      publisher.release,
      changed,
    ),
    "/api/audio/archive": ({ id }) =>
      workflow(
        Effect.gen(function* () {
          const drafts = yield* store.orm.select().from(automationDrafts);
          if (
            drafts.some((draft) => referencesSound(draft.json.definition, id))
          )
            return yield* Effect.fail(
              new RequestError(
                "This sound is used by a saved action. Remove its references before archiving it.",
                409,
              ),
            );
          return yield* live("/api/audio/archive", { id });
        }),
      ),
    "/api/state": ({ overlayId }) => snapshot(overlayId),
  } satisfies RouteHandlers<"studioQuery" | "studioCommand" | "audioArchive">);
  return {
    snapshot,
    readAsset: assets.read,
    request: (path: string, input: unknown, token: string) =>
      workflow(
        Effect.gen(function* () {
          if (!store.isAdministrator(token))
            return yield* Effect.fail(
              new RequestError("Studio administration is local only", 403),
            );
          if (!isApiPath(path))
            return yield* Effect.fail(new RequestError("Not found", 404));
          // Only the reviewed app lifecycle may mutate the Live catalog,
          // resource ownership and installed configuration.
          switch (path) {
            case "/api/developer/revoke-grant": {
              const result = yield* forward(path, input);
              if (
                input &&
                typeof input === "object" &&
                "id" in input &&
                typeof input.id === "string"
              )
                yield* managed.stopGrant(input.id);
              return result;
            }
            case "/api/developer/create-grant":
              if (
                input &&
                typeof input === "object" &&
                ("companion" in input ||
                  ("name" in input &&
                    typeof input.name === "string" &&
                    input.name.trim().startsWith(communityGrantName(""))))
              )
                return yield* Effect.fail(
                  new RequestError(
                    "This name is reserved for companion pairing. Choose a different grant name.",
                    409,
                  ),
                );
              break;
            case "/api/plugins/install":
            case "/api/plugins/remove":
            case "/api/community-runtime/configure":
            case "/api/community-settings/remove":
            case "/api/community-assets/configure":
            case "/api/community-assets/remove":
            case "/api/community-assets/read":
            case "/api/community-assets/restore":
            case "/api/community-extensions/configure":
            case "/api/community-extensions/remove":
              return yield* Effect.fail(
                new RequestError("Manage installed plugins in Apps.", 403),
              );
          }
          const owner = api[path].owner;
          if (
            owner === "studioCommand" ||
            owner === "studioQuery" ||
            owner === "audioArchive"
          ) {
            const result = yield* editing.request(path, input);
            if (owner !== "studioQuery") changed();
            return result;
          }
          // The client validates both boundaries. It never retries mutations, and
          // the original command identity reaches the live command journal intact.
          return yield* forward(path, input);
        }),
      ),
  };
});
