import { configureCurrencies } from "../loyalty.ts";
import { observationLoop } from "../observation-loop.ts";
import {
  reserveTwitchCommand,
  type CommandAuthorization,
  type CommandHistory,
} from "./chat-commands.ts";
import { whisperOwner, type WhisperRoom } from "./whisper.ts";
import { hueAccess } from "./hue-access.ts";
import { hueBridge } from "./hue.ts";
import { managedImages, uploadChanges, type MediaProvider } from "./media.ts";
import { communityResources } from "./resources.ts";
import {
  changeDirectories,
  describeDirectories,
  retainedDirectories,
  executeFile,
  namedSound,
  type DirectoryBindings,
} from "./directories.ts";
import type { CoreProcess } from "../automation/core-processes.ts";
import { communityRequestTransport } from "./requests.ts";
import { sharedSnapshotRequests } from "./snapshots.ts";
import {
  credentialChanges,
  describeRequestSetup,
  probeDestination,
  probeResult,
  retainApprovedOrigins,
} from "./request-setup.ts";
import {
  observationReader,
  sourceChoices,
  subscribed,
  initializeObservations,
  updateObservations,
  publishedViews,
} from "./observations.ts";
import { queryCollection } from "../automation/collection-index.ts";
import { randomUUID } from "node:crypto";
import { readAutomationCatalog } from "../automation/catalog-reader.ts";
import {
  targetCatalog,
  changedTarget,
  type Selection,
  type Target,
} from "./targets.ts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Deferred from "effect/Deferred";
import { count, eq, sql } from "drizzle-orm";
import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  directoryAllows,
  productionAccessId,
  usesProductionCapture,
  type AppFileOperation,
  type AppFileResult,
  communityFieldVisible,
  displayCommunitySettings,
  effectiveCommunitySettings,
  communitySettingDefaults,
  requestBindingError,
  hueDeclarationError,
  twitchCommandDeclarationError,
  whisperDeclarationError,
  validLobbyCode,
  resolvedCommunityRequest,
  CommunitySettingValuesSchema,
  migrateCommunitySettings,
  validateCommunitySetting,
  validateCommunitySettings,
  type CommunityConfiguration,
  type CommunityRequest,
  type CommunityRequestInput,
  type ApiInput,
  type CommunityPollAuthorization,
  type Overlay,
} from "@stream3/contracts";
import { external, workflow, type Workflow } from "@stream3/workflows";
import { OperationError, RequestError } from "@stream3/workflows/errors";
import type { EffectApiHandlersFor } from "../api-router.ts";
import {
  systemPluginWebhookVault,
  type PluginWebhookVault,
} from "../plugins/vault.ts";

const validate = <A>(run: () => A) =>
  Effect.try({
    try: run,
    catch: (error) =>
      new RequestError(
        error instanceof Error ? error.message : "Invalid app settings",
        422,
      ),
  });

type Record = {
  publication: string;
  commandHistory?: CommandHistory;
  whisperRoom?: WhisperRoom;
  directories?: DirectoryBindings;
  configuration: CommunityConfiguration;
  references: { [key: string]: string };
  runtime: Pick<
    ApiInput<"/api/community-runtime/configure">,
    "resources" | "actionMap" | "pluginIds"
  >;
  pollAuthorizations: readonly CommunityPollAuthorization[];
  requests: readonly CommunityRequest[];
};

// A key can be reused for a set of reviewed destinations. A new use needs a
// fresh credential. Do not transfer that approval through a settings rename.
function authorizedUses(
  record: Pick<Record, "pollAuthorizations" | "requests">,
  key: string,
) {
  return new Set([
    ...record.pollAuthorizations
      .filter((rule) => rule.settingKey === key)
      .map(({ pluginId, sourceId, url, scheme }) =>
        JSON.stringify(["poll", pluginId, sourceId, url, scheme]),
      ),
    ...record.requests
      .filter((rule) => rule.secret?.settingKey === key)
      .map(
        ({
          id,
          method,
          url,
          secret,
          originSetting,
          query,
          select,
          responseHeaders,
          responseText,
          bodyEncoding,
          setup,
        }) =>
          JSON.stringify([
            "request",
            id,
            method,
            url,
            secret?.location,
            secret?.name,
            secret?.scheme,
            originSetting,
            query,
            select,
            responseHeaders,
            responseText,
            bodyEncoding,
            setup,
          ]),
      ),
  ]);
}
const configurations = sqliteTable("community_configurations", {
  appId: text("app_id").primaryKey(),
  json: text({ mode: "json" }).$type<Record>().notNull(),
});
// Keep migration position when uninstall retains user collections.
const schemaVersions = sqliteTable("community_schema_versions", {
  appId: text("app_id").primaryKey(),
  version: integer().notNull(),
});
// Unreferenced vault entries: reservations before writes, and retired pointers.
const retiredSecrets = sqliteTable("community_retired_secrets", {
  reference: text().primaryKey(),
  appId: text("app_id").notNull(),
});
export const makeCommunitySettings = Effect.fn(function* (
  db: EffectSQLiteNodeDatabase,
  hostId: string,
  accounts: () => readonly {
    accountId: string | null;
    provider: string;
    status: string;
  }[],
  assertRuntimeIdle: (
    actionIds: readonly string[],
    pluginIds: readonly string[],
  ) => Workflow<void>,
  vault: PluginWebhookVault = systemPluginWebhookVault(hostId),
  sendRequest: ReturnType<
    typeof communityRequestTransport
  > = communityRequestTransport(),
  availableConnections: (
    fields: CommunityConfiguration["fields"],
    media: CommunityConfiguration["media"],
  ) => Workflow<NonNullable<CommunityConfiguration["connections"]>> = () =>
    Effect.succeed([]),
  mediaProvider?: MediaProvider,
  hue: ReturnType<typeof hueBridge> | null = hueBridge(),
) {
  yield* initializeObservations(db);
  const managed = managedImages(mediaProvider);
  const request = sharedSnapshotRequests(sendRequest);
  const devices = Semaphore.makeUnsafe(4);
  yield* db.run(
    sql`CREATE TABLE IF NOT EXISTS community_configurations(app_id TEXT PRIMARY KEY,json TEXT NOT NULL)`,
  );
  yield* db.run(
    sql`CREATE TABLE IF NOT EXISTS community_schema_versions(app_id TEXT PRIMARY KEY,version INTEGER NOT NULL)`,
  );
  yield* db.run(
    sql`CREATE TABLE IF NOT EXISTS community_retired_secrets(reference TEXT PRIMARY KEY,app_id TEXT NOT NULL)`,
  );
  // Call inside the pointer transaction, or before dispatching a new vault write.
  const retire = (appId: string, references: readonly string[]) =>
    db.transaction(() =>
      Effect.gen(function* () {
        const backlog =
          (yield* db.select({ total: count() }).from(retiredSecrets).get())
            ?.total ?? 0;
        if (backlog + references.length > 4096)
          throw new RequestError(
            "Secret retirement backlog reached (4096). Retry saving or removing app settings after vault access recovers.",
            409,
          );
        for (const reference of references)
          yield* db
            .insert(retiredSecrets)
            .values({ reference, appId })
            .onConflictDoNothing();
      }),
    );
  const cleanup = (appId?: string, bestEffort = false) =>
    Effect.gen(function* () {
      for (const { reference } of yield* db
        .select()
        .from(retiredSecrets)
        .where(
          appId === undefined ? undefined : eq(retiredSecrets.appId, appId),
        )) {
        const remove = Effect.gen(function* () {
          yield* external(() => vault.remove(reference));
          yield* db
            .delete(retiredSecrets)
            .where(eq(retiredSecrets.reference, reference));
        });
        yield* bestEffort ? remove.pipe(Effect.ignore) : remove;
      }
    });
  // No consumers can admit vault writes before construction finishes. A locked
  // vault must not prevent Live startup; failed entries stay durable for retry.
  yield* cleanup(undefined, true);
  // The display projector consults this synchronous index before and after
  // asynchronous reads. Only this owner writes the configuration table.
  const accountsByApp = new Map<string, CommunityConfiguration["values"]>();
  type Projection = ReturnType<typeof displayCommunitySettings>;
  // A configuration owns its decoded rows until the next save or removal.
  // Bound distinct selections so old overlay snapshots cannot grow the index.
  const displayByApp = new Map<
    string,
    { config: CommunityConfiguration; selections: Map<string, Projection> }
  >();
  const displayValues = (id: string, keys: readonly string[]) => {
    const current = displayByApp.get(id);
    if (!current) return;
    const { config, selections } = current;
    const key = keys.join(",");
    const saved = selections.get(key);
    if (saved) return saved;
    try {
      const value = displayCommunitySettings(
        config.fields,
        config.values,
        keys,
      );
      if (selections.size < 32) selections.set(key, value);
      return value;
    } catch {
      return;
    }
  };
  const ownerByAction = new Map<string, string>();
  const keyByAction = new Map<string, string>();
  const viewsByCollection = new Map<string, Target>();
  const watches = new Map<string, ReturnType<typeof subscribed>>();
  let active: ReturnType<typeof subscribed> = [];
  let cachedSources: { revision: number; choices: Target[] } | undefined;
  const sources = Effect.gen(function* () {
    const { revision, rows } = yield* readAutomationCatalog(db);
    if (cachedSources?.revision !== revision)
      cachedSources = { revision, choices: sourceChoices(rows, ownerByAction) };
    return cachedSources.choices;
  });
  const { runObservers, wakeObservers } = observationLoop(
    () => active.length > 0,
  );
  const observeActions = {
    read: observationReader(db, () => active, sources, ownerByAction),
    run: runObservers,
  };
  let cachedTargets: { revision: number; targets: Target[] } | undefined;
  const deployedTargets = Effect.gen(function* () {
    const { revision, rows } = yield* readAutomationCatalog(db);
    if (!cachedTargets || cachedTargets.revision !== revision)
      cachedTargets = { revision, targets: targetCatalog(rows, ownerByAction) };
    return cachedTargets.targets;
  });
  // Never expose vault references to the display runtime. A fresh identity
  // also distinguishes an uninstall/reinstall at the same settings revision.
  const pollEpochs = new Map<string, symbol>();
  const hueOwner = hueAccess(vault, hue);
  const index = (appId: string, row?: Record) => {
    hueOwner.index(appId, row?.configuration, row?.references);
    cachedTargets = undefined;
    cachedSources = undefined;
    watches.delete(appId);
    for (const [key, target] of viewsByCollection)
      if (target.id === appId) viewsByCollection.delete(key);
    if (row) {
      const bindings = subscribed(row.configuration);
      if (bindings.length) watches.set(appId, bindings);
      const declared = publishedViews(
        appId,
        row.runtime.resources,
        row.publication,
      );
      for (const item of declared)
        viewsByCollection.set(item.choice.collection!, item);
    }
    active = [...watches.values()].flat();
    accountsByApp.delete(appId);
    displayByApp.delete(appId);
    pollEpochs.delete(appId);
    for (const [id, owner] of ownerByAction)
      if (owner === appId) {
        ownerByAction.delete(id);
        keyByAction.delete(id);
      }
    if (!row) return;
    if (row.configuration.fields.some((f) => "display" in f && f.display))
      displayByApp.set(appId, {
        config: row.configuration,
        selections: new Map(),
      });
    if (row.pollAuthorizations.length) pollEpochs.set(appId, Symbol());
    for (const [key, id] of Object.entries(row.runtime.actionMap)) {
      ownerByAction.set(id, appId);
      keyByAction.set(id, key);
    }
    accountsByApp.set(
      appId,
      Object.fromEntries(
        row.configuration.fields.flatMap((field) =>
          field.type === "account"
            ? [[field.key, row.configuration.values[field.key]]]
            : [],
        ),
      ),
    );
    if (active.length) wakeObservers();
  };
  for (const { appId, json } of yield* db.select().from(configurations))
    index(appId, json);
  const boundAccount = (appId: string, key: string) => {
    const value = accountsByApp.get(appId)?.[key];
    return typeof value === "string" ? value : undefined;
  };
  const lock = yield* Semaphore.make(1);
  const images = yield* Semaphore.make(1);
  const sounds = yield* Semaphore.make(2);
  // Only admission and configuration transitions share this lock. Network work
  // owns a revocable lease and never keeps unrelated apps waiting on an HTTP call.
  const leases = new Map<
    symbol,
    { appId: string; revoked: Deferred.Deferred<void> }
  >();
  const mutate = <A, E>(
    appId: string,
    effect: Effect.Effect<A, E>,
    {
      keepLocal = false,
      keepHue = false,
    }: { keepLocal?: boolean; keepHue?: boolean } = {},
  ) =>
    lock.withPermit(
      Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          managed.invalidate(appId, keepLocal);
          // Revoke switch admission before SQL can commit a changed grant.
          // Vault retirement may take time after that commit.
          if (!keepHue) hueOwner.suspend(appId);
          pollEpochs.delete(appId);
          displayByApp.delete(appId);
          for (const lease of leases.values())
            if (lease.appId === appId)
              yield* Deferred.succeed(lease.revoked, undefined);
          // Removal can commit before vault cleanup fails. Invalidate the
          // selection even when acknowledgement of the last step is lost.
          const response = yield* Effect.exit(restore(effect));
          const current = yield* db
            .select()
            .from(configurations)
            .where(eq(configurations.appId, appId))
            .get();
          index(appId, current?.json);
          if (response._tag === "Failure")
            return yield* Effect.failCause(response.cause);
          return response.value;
        }),
      ),
    );

  const read = (appId: string) =>
    workflow(
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(configurations)
          .where(eq(configurations.appId, appId))
          .get();
        if (!row)
          return yield* Effect.fail(
            new RequestError("Community app settings not registered", 404),
          );
        return row.json;
      }),
    );
  const connected = (provider: string, id: unknown) =>
    accounts().some(
      (account) =>
        account.provider === provider &&
        account.accountId === id &&
        account.status === "connected",
    );
  const targetChoices = (configuration: CommunityConfiguration) =>
    workflow(
      Effect.gen(function* () {
        const { fields, appId } = configuration;
        const result: NonNullable<CommunityConfiguration["targets"]>[number][] =
          [];
        if (fields.some((f) => f.type === "action" || f.type === "timer"))
          result.push(...(yield* deployedTargets).map((t) => t.choice));
        if (fields.some((f) => f.type === "observe"))
          result.push(
            ...(yield* sources)
              .filter((t) => ownerByAction.get(t.id) !== appId)
              .map((t) => t.choice),
          );
        for (const f of fields) {
          if (f.type !== "view") continue;
          const item = viewsByCollection.get(f.collection);
          if (
            item &&
            item.id !== appId &&
            item.choice.revision === f.version &&
            !result.includes(item.choice)
          )
            result.push(item.choice);
        }
        if (result.length > 2048)
          throw new RequestError(
            "Too many deployments to select. Reduce active actions.",
            409,
          );
        return result.length ||
          fields.some(
            (f) =>
              f.type === "action" ||
              f.type === "timer" ||
              f.type === "view" ||
              f.type === "observe",
          )
          ? result
          : undefined;
      }),
    );
  const readView = (op: {
    appId: string;
    slot: string;
    limit: number;
    order: "asc" | "desc";
    cursor: string;
  }) =>
    workflow(
      Effect.gen(function* () {
        // Read from the owning transaction, including after grant retirement, never a guest-supplied namespace.
        const { configuration } = yield* read(op.appId);
        const field = configuration.fields.find((f) => f.key === op.slot);
        if (field?.type !== "view") throw changedTarget();
        const selected = configuration.values[op.slot];
        const source = viewsByCollection.get(field.collection);
        if (!source || source.id === op.appId) throw changedTarget();
        const publisher = yield* read(source.id);
        if (
          !publishedViews(
            source.id,
            publisher.runtime.resources,
            publisher.publication,
          ).some(
            (t) =>
              t.choice.value === selected &&
              t.choice.collection === field.collection &&
              t.choice.revision === field.version,
          )
        )
          throw changedTarget();
        const { entries, nextCursor, revision, total } = yield* queryCollection(
          db,
          {
            type: "collection-query",
            collection: field.collection,
            index: "$key",
            order: op.order,
            cursor: op.cursor,
            limit: op.limit,
          },
        );
        return { entries, nextCursor, revision, total };
      }),
    );
  const resolveTarget = (call: Selection) =>
    workflow(
      Effect.gen(function* () {
        const row = yield* read(call.appId);
        const slot = row.configuration.fields.find((f) => f.key === call.slot);
        if (
          !slot ||
          (slot.type !== "action" && slot.type !== "timer") ||
          !Object.values(row.runtime.actionMap).includes(call.caller)
        )
          throw changedTarget();
        const owner = (yield* readAutomationCatalog(db)).rows.find(
          (r) => r.id === call.caller,
        );
        if (!owner?.json.enabled || owner.json.revision !== call.callerRevision)
          throw changedTarget();
        const selected = row.configuration.values[call.slot];
        const target = (yield* deployedTargets).find(
          (t) => t.choice.type === slot.type && t.choice.value === selected,
        );
        if (!target) throw changedTarget();
        return {
          target,
          slot,
          actionIds: Object.values(row.runtime.actionMap),
        };
      }),
    );
  const connectionsFor = (configuration: CommunityConfiguration) =>
    configuration.fields.some((field) => field.type === "connection")
      ? availableConnections(configuration.fields, configuration.media)
      : Effect.succeed(undefined);
  function available(
    field: CommunityConfiguration["fields"][number],
    { values, media }: Pick<CommunityConfiguration, "values" | "media">,
    connections: CommunityConfiguration["connections"],
    targets?: CommunityConfiguration["targets"],
  ) {
    const value = values[field.key];
    if (field.type === "view")
      return !!targets?.some(
        (t) =>
          t.type === "view" &&
          t.collection === field.collection &&
          t.revision === field.version &&
          t.value === value,
      );
    if (
      field.type === "action" ||
      field.type === "timer" ||
      field.type === "observe"
    )
      return !!targets?.some((t) => t.type === field.type && t.value === value);
    if (field.type === "account") return connected(field.provider, value);
    if (field.type === "connection") {
      if (
        usesProductionCapture(media, field.key) &&
        value !== productionAccessId
      )
        return false;
      return connections?.some(
        (item) => item.provider === field.provider && item.id === value,
      );
    }
    if (field.type === "scene")
      return connections?.some(
        (item) =>
          item.provider === "obs" &&
          item.id === values[field.connection] &&
          typeof value === "string" &&
          item.scenes?.includes(value),
      );
    return true;
  }
  const status = (configuration: CommunityConfiguration) =>
    workflow(
      Effect.gen(function* () {
        const connections = yield* connectionsFor(configuration);
        const targets = yield* targetChoices(configuration);
        const missing = configuration.fields.flatMap((field) => {
          if (!communityFieldVisible(field, configuration.values)) return [];
          const value = configuration.values[field.key];
          if (field.type === "secret")
            return field.required && !configuration.secrets.includes(field.key)
              ? [field.key]
              : [];
          if (value === undefined || value === "")
            return field.required || (field.type === "repeat" && field.minRows)
              ? [field.key]
              : [];
          return available(field, configuration, connections, targets)
            ? []
            : [field.key];
        });
        return {
          ...configuration,
          ...(targets ? { targets } : {}),
          ...(connections ? { connections } : {}),
          ...(missing.length ? { missing } : {}),
        };
      }),
    );
  const assertReady = (
    actionIds: readonly string[],
    revisions?: ReadonlyMap<string, number>,
  ) =>
    workflow(
      Effect.gen(function* () {
        const owners = new Set(actionIds.map((id) => ownerByAction.get(id)));
        const activated = new Map<string, number>();
        for (const [id, revision] of revisions ?? []) {
          const owner = ownerByAction.get(id);
          if (
            !owner ||
            (activated.has(owner) && activated.get(owner) !== revision)
          )
            throw new RequestError(
              "App bindings changed. Review activation again.",
              409,
            );
          activated.set(owner, revision);
        }
        for (const owner of new Set([...owners, ...activated.keys()])) {
          if (!owner) continue;
          const { configuration } = yield* read(owner);
          if (
            activated.has(owner) &&
            activated.get(owner) !== configuration.revision
          )
            throw new RequestError(
              "App settings changed. Review activation again.",
              409,
            );
          if (!owners.has(owner)) continue;
          const config = yield* status(configuration);
          if (config.missing?.length)
            throw new RequestError(
              `Finish setup for ${owner} before activating its actions. Configure ${config.missing.join(", ")}.`,
              409,
            );
        }
      }),
    );
  const assertPublicationReady = (overlay: Overlay) =>
    workflow(
      Effect.gen(function* () {
        const checked = new Map<string, Record>();
        for (const layer of overlay.layers) {
          if (layer.kind !== "plugin") continue;
          const { id, sources } = layer.plugin.manifest;
          for (const source of sources) {
            if (source.kind === "settings" && !displayValues(id, source.keys))
              throw new RequestError(
                "Review the displayed settings for " +
                  id +
                  " before publishing.",
                409,
              );
            if (
              source.kind === "connected" &&
              source.account &&
              !connected(source.provider, boundAccount(id, source.account))
            )
              throw new RequestError(
                `Choose a connected ${source.provider} account for ${id} before publishing.`,
                409,
              );
            if (source.kind !== "poll" || !source.auth) continue;
            const { appId, settingKey, scheme } = source.auth;
            const row = checked.get(appId) ?? (yield* read(appId));
            checked.set(appId, row);
            if (
              !row.references[settingKey] ||
              !row.pollAuthorizations.some(
                (rule) =>
                  rule.pluginId === id &&
                  rule.sourceId === source.id &&
                  rule.url === source.url &&
                  rule.settingKey === settingKey &&
                  rule.scheme === scheme,
              )
            )
              throw new RequestError(
                `Configure ${settingKey} in ${appId} before publishing.`,
                409,
              );
          }
        }
      }),
    );
  const withAuthorization = <T, A, E>(
    appId: string,
    authorize: (row: Record) => Workflow<T>,
    use: (authorization: T, revoked: () => boolean) => Effect.Effect<A, E>,
  ) =>
    workflow(
      Effect.acquireUseRelease(
        lock.withPermit(
          Effect.gen(function* () {
            if (
              leases.size >= 32 ||
              [...leases.values()].filter((lease) => lease.appId === appId)
                .length >= 4
            )
              return yield* Effect.fail(
                new RequestError("Community request capacity reached", 429),
              );
            const authorization = yield* authorize(yield* read(appId));
            const token = Symbol();
            const revoked = yield* Deferred.make<void>();
            leases.set(token, { appId, revoked });
            return { token, revoked, authorization };
          }),
        ),
        (lease) => {
          const revoked = Effect.fail(
            new RequestError("Community authorization changed", 403),
          );
          return Effect.raceFirst(
            Effect.suspend<A, E | RequestError, never>(() =>
              Deferred.isDoneUnsafe(lease.revoked)
                ? revoked
                : use(lease.authorization, () =>
                    Deferred.isDoneUnsafe(lease.revoked),
                  ),
            ),
            Deferred.await(lease.revoked).pipe(Effect.andThen(revoked)),
          );
        },
        (lease) =>
          lock.withPermit(
            Effect.sync(() => {
              leases.delete(lease.token);
            }),
          ),
      ),
    );
  const configure = ({
    appId,
    preflight,
    fields,
    pollAuthorizations = [],
    requests = [],
    schemaVersion = 1,
    migrations = [],
    resources,
    actionMap,
    pluginIds,
    requiresIdle,
  }: ApiInput<"/api/community-runtime/configure">) => {
    const actionIds = Object.values(actionMap);
    const write = Effect.gen(function* () {
      const previous = yield* db
        .select()
        .from(configurations)
        .where(eq(configurations.appId, appId))
        .get();
      if (
        fields.some(
          (f) => f.type === "observe" && !actionIds.includes(f.actionId),
        )
      )
        throw changedTarget();
      const runtime = {
        resources,
        actionMap: Object.fromEntries(
          Object.entries(actionMap).sort(([a], [b]) => a.localeCompare(b)),
        ),
        pluginIds: [...pluginIds].sort(),
      };
      const unchanged =
        previous &&
        (previous.json.configuration.schemaVersion ?? 1) === schemaVersion &&
        JSON.stringify(previous.json.configuration.fields) ===
          JSON.stringify(fields) &&
        JSON.stringify(previous.json.pollAuthorizations) ===
          JSON.stringify(pollAuthorizations) &&
        JSON.stringify(previous.json.requests) === JSON.stringify(requests) &&
        JSON.stringify(previous.json.runtime) === JSON.stringify(runtime);
      if (requiresIdle || !unchanged)
        yield* assertRuntimeIdle(
          [
            ...actionIds,
            ...Object.values(previous?.json.runtime.actionMap ?? {}),
          ],
          [...pluginIds, ...(previous?.json.runtime.pluginIds ?? [])],
        );
      if (unchanged) return previous.json.configuration;
      if (!previous) {
        const [total] = yield* db
          .select({ value: count() })
          .from(configurations);
        if (total.value >= 64)
          return yield* Effect.fail(
            new RequestError("Community configuration limit reached", 409),
          );
      }
      if (
        pollAuthorizations.some(
          (rule) =>
            !fields.some(
              (field) =>
                field.type === "secret" && field.key === rule.settingKey,
            ),
        )
      )
        return yield* Effect.fail(
          new RequestError(
            "Poll authorization requires a declared secret setting",
            422,
          ),
        );
      const declaration = resources.hue;
      const invalidCommands = twitchCommandDeclarationError(
        resources.twitchCommands,
        fields,
      );
      if (invalidCommands) throw new RequestError(invalidCommands, 422);
      const rule = resources.whisper;
      const whisperError = whisperDeclarationError(
        rule,
        fields,
        requests,
        declaration?.credential,
      );
      if (whisperError) throw new RequestError(whisperError, 422);
      if (rule && pollAuthorizations.some((p) => p.settingKey === rule.code))
        throw new RequestError(
          "Use a separate credential for the polling source.",
          422,
        );
      const hueError = hueDeclarationError(declaration, fields, requests);
      if (hueError) throw new RequestError(hueError, 422);
      if (
        declaration &&
        pollAuthorizations.some((p) => p.settingKey === declaration.credential)
      )
        throw new RequestError(
          "Use a separate credential for a Hue bridge.",
          422,
        );
      const requestError = requestBindingError(requests, fields);
      if (requestError) throw new RequestError(requestError, 422);
      if (
        requests.some(
          (r) =>
            (r.originSetting || r.secret?.scheme === "telegram-bot") &&
            r.secret &&
            pollAuthorizations.some(
              (p) => p.settingKey === r.secret?.settingKey,
            ),
        )
      )
        throw new RequestError(
          "A configurable origin needs its own credential",
          422,
        );
      const retainedVersion = yield* db
        .select()
        .from(schemaVersions)
        .where(eq(schemaVersions.appId, appId))
        .get();
      const migrated = yield* validate(() =>
        migrateCommunitySettings(
          {
            schemaVersion: previous
              ? (previous.json.configuration.schemaVersion ?? 1)
              : (retainedVersion?.version ?? schemaVersion),
            values: previous?.json.configuration.values ?? {},
            references: previous?.json.references ?? {},
          },
          schemaVersion,
          migrations,
        ),
      );
      const values = retainApprovedOrigins(
        requests,
        yield* validate(() =>
          Schema.decodeUnknownSync(CommunitySettingValuesSchema)({
            ...communitySettingDefaults(fields),
            ...migrated.values,
          }),
        ),
        previous?.json.configuration,
      );
      // New declarations or migrations cannot inherit an opt-in from another setting.
      const commands = resources.twitchCommands;
      if (commands) values[commands.enabled] = false;
      // An author migration must never point a slot at an unreviewed action,
      // including a prior approval for a different parameter contract.
      for (const field of fields) {
        if (
          field.type !== "action" &&
          field.type !== "timer" &&
          field.type !== "observe" &&
          field.type !== "view"
        )
          continue;
        const prior = previous?.json.configuration;
        const old = prior?.fields.find((f) => f.key === field.key);
        if (
          !old ||
          JSON.stringify(old) !== JSON.stringify(field) ||
          prior?.values[field.key] !== values[field.key]
        )
          delete values[field.key];
      }
      for (const [key, value] of Object.entries(values)) {
        const field = fields.find((field) => field.key === key);
        if (!field || field.type === "secret")
          return yield* Effect.fail(
            new RequestError(
              `Update would remove configured setting ${key}`,
              409,
            ),
          );
        yield* validate(() => validateCommunitySetting(field, value));
      }
      const references = migrated.references;
      const priorHue = previous?.json.configuration.hue;
      const retainHue =
        priorHue &&
        declaration &&
        priorHue.credential === declaration.credential &&
        priorHue.requestId === declaration.requestId &&
        priorHue.binding &&
        references[declaration.credential] ===
          previous?.json.references[declaration.credential];

      if (previous) {
        for (const [key, reference] of Object.entries(references)) {
          const oldKey = Object.keys(previous.json.references).find(
            (k) => previous.json.references[k] === reference,
          );
          const permitted = authorizedUses(previous.json, oldKey ?? key);
          if (
            rule?.code === key ||
            (previous.json.runtime.resources.whisper?.code === oldKey &&
              !!oldKey) ||
            ((declaration?.credential === key ||
              (priorHue && priorHue.credential === oldKey)) &&
              (!retainHue || oldKey !== key)) ||
            requests.some(
              (rule) =>
                rule.secret?.settingKey === key &&
                rule.originSetting &&
                !values[rule.originSetting],
            ) ||
            !fields.some(
              (field) => field.key === key && field.type === "secret",
            ) ||
            [...authorizedUses({ pollAuthorizations, requests }, key)].some(
              (use) => !permitted.has(use),
            )
          )
            delete references[key];
        }
        const retained = new Set(Object.values(references));
        yield* retire(
          appId,
          Object.values(previous.json.references).filter(
            (ref) => !retained.has(ref),
          ),
        );
      }
      yield* communityResources(db).register({
        appId,
        resources,
        migrationSteps: migrated.collectionSteps,
      });
      yield* db
        .insert(schemaVersions)
        .values({ appId, version: schemaVersion })
        .onConflictDoUpdate({
          target: schemaVersions.appId,
          set: { version: schemaVersion },
        });
      const requestSetup = describeRequestSetup(requests);
      const directories = retainedDirectories(
        resources.directories,
        previous?.json.runtime.resources.directories,
        previous?.json.directories,
      );
      const configuration: CommunityConfiguration = {
        appId,
        ...(declaration ? { hue: retainHue ? priorHue : declaration } : {}),
        ...(resources.media?.length
          ? { media: resources.media, approvedUploads: {} }
          : {}),
        ...(resources.directories
          ? {
              directories: describeDirectories(
                resources.directories,
                directories,
              ),
            }
          : {}),
        ...(requestSetup.length ? { requestSetup } : {}),
        schemaVersion,
        fields,
        values,
        secrets: Object.keys(references),
        revision: (previous?.json.configuration.revision ?? 0) + 1,
      };
      yield* configureCurrencies(
        db,
        appId,
        resources.currencies ?? [],
        effectiveCommunitySettings(fields, values),
      );
      const publication = randomUUID();
      yield* updateObservations(
        db,
        appId,
        configuration,
        previous?.json.configuration,
      );
      yield* db
        .insert(configurations)
        .values({
          appId,
          json: {
            publication,
            runtime,
            directories,
            configuration,
            references,
            pollAuthorizations,
            requests,
          },
        })
        .onConflictDoUpdate({
          target: configurations.appId,
          set: {
            json: {
              ...(resources.twitchCommands
                ? { commandHistory: previous?.json.commandHistory }
                : {}),
              publication,
              runtime,
              directories,
              configuration,
              references,
              pollAuthorizations,
              requests,
            },
          },
        });
      return configuration;
    });
    if (preflight) {
      // Exercise the actual migrations and claim checks but roll back their
      // SQL effects. This path never touches the vault or interrupts leases.
      class Preview {
        constructor(readonly result: CommunityConfiguration) {}
      }
      return workflow(
        lock.withPermit(
          db
            .transaction(() =>
              write.pipe(
                Effect.flatMap((result) => Effect.fail(new Preview(result))),
              ),
            )
            .pipe(
              Effect.catchIf(
                (error) => error instanceof Preview,
                (error) => Effect.succeed(error.result),
              ),
            ),
        ),
      );
    }
    return workflow(
      mutate(
        appId,
        db
          .transaction(() => write)
          .pipe(Effect.tap(() => cleanup(appId, true))),
      ),
    );
  };
  const handlers: EffectApiHandlersFor<"/api/community-settings/"> = {
    "/api/community-settings/images": ({ appId }) =>
      lock.withPermit(read(appId).pipe(Effect.map(() => managed.list(appId)))),
    "/api/community-settings/read": ({ appId }) =>
      read(appId).pipe(Effect.flatMap((row) => status(row.configuration))),
    "/api/community-settings/hue": (input) =>
      withAuthorization(
        input.appId,
        (row) =>
          workflow(
            Effect.sync(() => {
              if (!hue || !row.configuration.hue)
                throw new RequestError("This app has no Hue access.", 403);
              if (row.configuration.revision !== input.expectedRevision)
                throw new RequestError(
                  "Settings changed. Reload before inspecting a device.",
                  409,
                );
              return hue;
            }),
          ),
        (adapter) =>
          devices.withPermits(1)(
            external((signal) => adapter.inspect(input.address, signal)),
          ),
      ),
    "/api/community-settings/hue-discover": (input) =>
      withAuthorization(
        input.appId,
        (row) =>
          workflow(
            Effect.sync(() => {
              if (
                !hue ||
                !row.configuration.hue ||
                row.configuration.revision !== input.expectedRevision
              )
                throw new RequestError("Reload Hue settings.", 409);
              return hue;
            }),
          ),
        (adapter) =>
          devices.withPermits(1)(
            external((signal) => adapter.discover(signal)),
          ),
      ),
    "/api/community-settings/hue-connect": (input) =>
      withAuthorization(
        input.appId,
        (row) =>
          workflow(
            Effect.sync(() => {
              const device = row.configuration.hue;
              if (
                !hue ||
                !device ||
                row.configuration.revision !== input.expectedRevision
              )
                throw new RequestError("Reload Hue settings.", 409);
              if (input.connection.type === "pair")
                return {
                  bridge: input.connection.certificate,
                  reference: undefined,
                };
              const reference = row.references[device.credential];
              if (!device.binding || !reference)
                throw new RequestError(
                  "Approve and pair a Hue bridge first.",
                  403,
                );
              return { bridge: device.binding, reference };
            }),
          ),
        ({ bridge, reference }) =>
          devices.withPermits(1)(
            external((signal) =>
              hueOwner.connect(input, bridge, reference, signal),
            ),
          ),
      ),
    "/api/community-settings/probe": (input) =>
      withAuthorization(
        input.appId,
        (row) =>
          workflow(
            Effect.gen(function* () {
              const configuration = row.configuration;
              if (input.expectedRevision !== configuration.revision)
                throw new RequestError(
                  "Settings changed. Reload before testing.",
                  409,
                );
              const declared = row.requests.find(
                (r) => r.id === input.requestId,
              );
              if (!declared?.setup)
                throw new RequestError(
                  "This request is not approved for setup.",
                  403,
                );
              const rule = yield* validate(() =>
                probeDestination(input, declared, configuration),
              );
              if (!rule.secret && input.secret !== undefined)
                throw new RequestError(
                  "This request does not use a credential.",
                  422,
                );
              const ref = rule.secret && row.references[rule.secret.settingKey];
              const secret =
                input.secret ??
                (ref ? yield* external(() => vault.read(ref)) : undefined);
              if (rule.secret && (!secret || /[\r\n]/.test(secret)))
                throw new RequestError(
                  "Enter a credential before testing.",
                  422,
                );
              return { rule, configuration, secret: secret ?? undefined };
            }),
          ),
        ({ rule, configuration, secret }) =>
          external((signal) =>
            sendRequest(
              rule,
              {
                appId: input.appId,
                requestId: input.requestId,
                parameters: {},
              },
              secret,
              signal,
            ),
          ).pipe(
            Effect.mapError(
              () =>
                new RequestError(
                  "Request failed. Check the provider address and credential.",
                  422,
                ),
            ),
            Effect.flatMap((response) =>
              validate(() => probeResult(rule, configuration, response)),
            ),
          ),
      ),
    "/api/community-settings/save": (input) =>
      workflow(
        mutate(
          input.appId,
          Effect.gen(function* () {
            const previous = yield* read(input.appId);
            if (previous.configuration.revision !== input.expectedRevision)
              return yield* Effect.fail(
                new RequestError(
                  "Settings changed. Reload before saving.",
                  409,
                ),
              );
            const values = effectiveCommunitySettings(
              previous.configuration.fields,
              input.values,
            );
            const before = previous.configuration.values;
            const commands = previous.runtime.resources.twitchCommands;
            if (commands && values[commands.enabled] === true) {
              const sender = values[commands.sender];
              if (
                typeof sender !== "string" ||
                !/^\d{1,64}$/u.test(sender) ||
                sender === values[commands.account]
              )
                throw new RequestError(
                  "Enter a trusted bot’s numeric ID distinct from the broadcaster.",
                  422,
                );
              if (
                before[commands.enabled] === true &&
                (values[commands.account] !== before[commands.account] ||
                  sender !== before[commands.sender])
              )
                throw new RequestError(
                  "Turn off Twitch commands and save before changing the account or trusted sender.",
                  409,
                );
            }
            const revocations = [
              ...Object.values(input.secrets),
              ...Object.values(input.directories ?? {}),
              ...Object.values(input.uploads ?? {}),
              ...(input.hue !== undefined ? [input.hue] : []),
            ];
            const revocationOnly =
              revocations.length > 0 &&
              revocations.every((value) => value === null) &&
              Object.keys(before).length === Object.keys(values).length &&
              Object.entries(values).every(
                ([key, value]) => before[key] === value,
              );
            if (!revocationOnly)
              yield* validate(() =>
                validateCommunitySettings(
                  previous.configuration.fields,
                  values,
                ),
              );
            // Active deployments pin resolved connection IDs. An edit may
            // only change those targets when the user can safely redeploy.
            const targetsChanged =
              Object.values(previous.runtime.actionMap).length &&
              previous.configuration.fields.some(
                (field) =>
                  (field.type === "action" ||
                    field.type === "timer" ||
                    field.type === "view" ||
                    field.type === "observe" ||
                    field.type === "connection" ||
                    field.type === "account" ||
                    field.type === "scene") &&
                  before[field.key] !== values[field.key],
              );
            const connections = revocationOnly
              ? undefined
              : yield* connectionsFor(previous.configuration);
            const approvedUploads = uploadChanges(
              previous.configuration,
              input,
              connections,
            );
            if (!revocationOnly) {
              const targets = yield* targetChoices(previous.configuration);
              const choices = { values, media: previous.configuration.media };
              for (const field of previous.configuration.fields) {
                if (
                  values[field.key] !== undefined &&
                  !available(field, choices, connections, targets)
                )
                  throw new RequestError(
                    field.type === "account"
                      ? `Connect an account for ${field.label}`
                      : `Choose an available ${field.label} before saving.`,
                    409,
                  );
              }
            }
            const changes = yield* validate(() =>
              credentialChanges(input, previous.configuration),
            );
            const nextHue = yield* validate(() =>
              hueOwner.change(previous.configuration, input, changes),
            );
            const declared = previous.runtime.resources.directories;
            const directories = yield* external(() =>
              changeDirectories(
                declared,
                previous.directories,
                input.directories,
              ),
            );
            const references = { ...previous.references };
            const created: string[] = [];
            const retired: string[] = [];
            const save = Effect.gen(function* () {
              yield* cleanup(input.appId, true);
              for (const [key, secret] of Object.entries(changes)) {
                const field = previous.configuration.fields.find(
                  (field) => field.key === key,
                );
                if (!field || field.type !== "secret")
                  return yield* Effect.fail(
                    new RequestError(`Unknown secret setting ${key}`, 422),
                  );
                if (
                  secret !== null &&
                  previous.runtime.resources.whisper?.code === key &&
                  !validLobbyCode(secret)
                )
                  throw new RequestError(
                    "Use 2–24 letters, numbers or hyphens for the private lobby code.",
                    422,
                  );
                if (secret !== null)
                  yield* validate(() =>
                    validateCommunitySetting(field, secret),
                  );
                if (references[key]) retired.push(references[key]);
                if (secret === null) delete references[key];
                else {
                  const reference = `community:${input.appId}:${key}:${randomUUID()}`;
                  yield* retire(input.appId, [reference]);
                  created.push(reference);
                  yield* external(() => vault.write(reference, secret));
                  references[key] = reference;
                }
              }
              const configuration: CommunityConfiguration = {
                ...previous.configuration,
                ...(nextHue ? { hue: nextHue } : {}),
                ...(previous.configuration.media ? { approvedUploads } : {}),
                ...(declared
                  ? { directories: describeDirectories(declared, directories) }
                  : {}),
                revision: input.expectedRevision + 1,
                values: values,
                secrets: Object.keys(references),
              };
              yield* db.transaction(() =>
                Effect.gen(function* () {
                  if (targetsChanged)
                    yield* assertRuntimeIdle(
                      Object.values(previous.runtime.actionMap),
                      [],
                    );
                  if (!revocationOnly) {
                    const targets = yield* targetChoices(
                      previous.configuration,
                    );
                    for (const f of configuration.fields)
                      if (
                        (f.type === "action" ||
                          f.type === "timer" ||
                          f.type === "view" ||
                          f.type === "observe") &&
                        values[f.key] !== undefined &&
                        !available(f, configuration, connections, targets)
                      )
                        throw changedTarget();
                  }
                  yield* updateObservations(
                    db,
                    input.appId,
                    configuration,
                    previous.configuration,
                  );
                  yield* configureCurrencies(
                    db,
                    input.appId,
                    previous.runtime.resources.currencies ?? [],
                    effectiveCommunitySettings(configuration.fields, values),
                  );
                  yield* retire(input.appId, retired);
                  yield* db
                    .update(configurations)
                    .set({
                      json: {
                        directories,
                        configuration,
                        references,
                        publication: previous.publication,
                        commandHistory: previous.commandHistory,
                        runtime: previous.runtime,
                        pollAuthorizations: previous.pollAuthorizations,
                        requests: previous.requests,
                      },
                    })
                    .where(eq(configurations.appId, input.appId));
                  for (const reference of created)
                    yield* db
                      .delete(retiredSecrets)
                      .where(eq(retiredSecrets.reference, reference));
                }),
              );
              return configuration;
            });
            // Vault writes cannot be cancelled after dispatch. Complete their
            // acknowledgement, SQL pointer commit and compensation as one masked
            // transition. An interrupted caller may lose the reply, but must never
            // delete a secret whose pointer has already committed.
            return yield* Effect.uninterruptible(
              Effect.gen(function* () {
                const configuration = yield* save.pipe(
                  Effect.onError(() =>
                    cleanup(input.appId, true).pipe(Effect.ignore),
                  ),
                );
                yield* cleanup(input.appId, true);
                return configuration;
              }),
            );
          }),
          {
            keepHue: input.hue === undefined,
            keepLocal:
              !!input.uploads &&
              !input.directories &&
              Object.values(input.uploads).every((value) => value === null),
          },
        ),
      ).pipe(Effect.flatMap(status)),
    "/api/community-settings/remove": ({ appId }) =>
      workflow(
        mutate(
          appId,
          Effect.uninterruptible(
            Effect.gen(function* () {
              yield* cleanup(appId, true);
              yield* db.transaction(() =>
                Effect.gen(function* () {
                  const row = yield* db
                    .select()
                    .from(configurations)
                    .where(eq(configurations.appId, appId))
                    .get();
                  if (row)
                    yield* assertRuntimeIdle(
                      Object.values(row.json.runtime.actionMap),
                      row.json.runtime.pluginIds,
                    );
                  yield* updateObservations(db, appId);
                  yield* configureCurrencies(db, appId, [], {});
                  yield* communityResources(db).retire(appId);
                  if (!row) return;
                  const references = Object.values(row.json.references);
                  yield* retire(appId, references);
                  yield* db
                    .insert(schemaVersions)
                    .values({
                      appId,
                      version: row.json.configuration.schemaVersion ?? 1,
                    })
                    .onConflictDoNothing();
                  yield* db
                    .delete(configurations)
                    .where(eq(configurations.appId, appId));
                  // Retain migration position for every collection. Active
                  // settings and retained namespaces have their own bounds.
                  yield* db.run(sql`DELETE FROM community_schema_versions
                    WHERE app_id IN (SELECT app_id FROM community_schema_versions
                      WHERE app_id NOT IN (SELECT app_id FROM community_configurations)
                      AND app_id NOT IN (SELECT app_id FROM community_resource_claims WHERE kind='collection')
                      ORDER BY rowid DESC LIMIT -1 OFFSET 256)`);
                }),
              );
              // Each acknowledgement retires one durable cleanup record. Vault failure
              // leaves the remaining references retryable, including after restart.
              yield* cleanup(appId);
              return { ok: true as const };
            }),
          ),
        ),
      ),
  };
  return {
    actionOwner: (id: string) => ownerByAction.get(id),
    actionIdentity: (id: string) => {
      const appId = ownerByAction.get(id);
      const key = keyByAction.get(id);
      return appId && key ? { appId, key } : undefined;
    },
    authorizeCommand: ((appId, run, text, phase) =>
      workflow(
        lock.withPermit(
          db.transaction(() =>
            Effect.gen(function* () {
              const row = yield* read(appId);
              const saved = (yield* readAutomationCatalog(db)).rows.find(
                (item) => item.id === run.automationId,
              );
              if (
                !saved?.json.enabled ||
                saved.json.revision !== run.revision ||
                !Object.values(row.runtime.actionMap).includes(
                  run.automationId,
                ) ||
                !run.input.twitchChatOrigin ||
                !connected("twitch", run.input.twitchChatOrigin.accountId)
              )
                throw new RequestError(
                  "Review and activate the installed Twitch command action first.",
                  403,
                );
              const commandHistory = reserveTwitchCommand(
                row.runtime.resources.twitchCommands,
                row.configuration.values,
                run.input,
                text,
                row.commandHistory,
              );
              if (phase === "check") return;
              yield* db
                .update(configurations)
                .set({ json: { ...row, commandHistory } })
                .where(eq(configurations.appId, appId));
            }),
          ),
        ),
      )) satisfies CommandAuthorization,
    whisper: whisperOwner(
      (appId, { run }, apply) =>
        workflow(
          lock.withPermit(
            db.transaction(() =>
              Effect.gen(function* () {
                const row = yield* read(appId);
                const decl = row.runtime.resources.whisper;
                const saved = (yield* readAutomationCatalog(db)).rows.find(
                  (item) => item.id === run.automationId,
                );
                if (
                  !decl ||
                  !saved?.json.enabled ||
                  saved.json.revision !== run.revision ||
                  !Object.values(row.runtime.actionMap).includes(
                    run.automationId,
                  ) ||
                  !row.runtime.pluginIds.includes(appId)
                )
                  throw new RequestError(
                    "Review and activate this installation's lobby actions first.",
                    403,
                  );
                const values = row.configuration.values;
                const account = values[decl.account];
                const capacity = Number(values[decl.capacity]);
                const reference = row.references[decl.code];
                if (
                  typeof account !== "string" ||
                  !connected("twitch", account) ||
                  !reference ||
                  !Number.isInteger(capacity) ||
                  capacity < 1 ||
                  capacity > 40
                )
                  throw new RequestError(
                    "Choose a connected Twitch broadcaster, capacity and private code.",
                    409,
                  );
                const { room, result } = apply({
                  account,
                  capacity,
                  reference,
                  room: row.whisperRoom,
                });
                if (room)
                  yield* db
                    .update(configurations)
                    .set({ json: { ...row, whisperRoom: room } })
                    .where(eq(configurations.appId, appId));
                return result;
              }),
            ),
          ),
        ),
      (ref) => vault.read(ref),
    ),
    pollEpoch: (appId: string) => pollEpochs.get(appId),
    assertReady,
    resolveTarget,
    readView,
    observeActions,
    assertPublicationReady,
    boundAccount,
    displayValues,
    handlers,
    configure,
    startHue: hueOwner.start,
    close: () => {
      hueOwner.close();
      managed.close();
    },
    image: managed.preview,
    file: (
      op: AppFileOperation,
      snapshot?: Workflow<readonly CoreProcess[]>,
    ): Workflow<AppFileResult> =>
      op.type === "app-sound-play"
        ? withAuthorization(op.appId, Effect.succeed, (row) =>
            workflow(
              Effect.gen(function* () {
                const sound = row.runtime.resources.sounds?.find(
                  (s) => s.id === op.sound,
                );
                const output = sound && row.configuration.values[sound.output];
                if (
                  !mediaProvider?.play ||
                  !sound ||
                  typeof output !== "string" ||
                  !output
                )
                  throw new RequestError(
                    "Choose the approved sound source and output device in Apps.",
                    409,
                  );
                const bytes = yield* sounds.withPermit(
                  external(async (signal) => {
                    if (sound.source === "folder") {
                      const directory = row.runtime.resources.directories?.find(
                        (d) => d.id === sound.binding,
                      );
                      const binding = row.directories?.[sound.binding];
                      if (!directory || !binding)
                        throw new RequestError(
                          "Connect the sound library first.",
                          409,
                        );
                      return namedSound(directory, binding, op.name, signal);
                    }
                    const rule = row.requests.find(
                      (r) => r.id === sound.binding,
                    );
                    if (!rule || rule.method !== "GET" || rule.secret)
                      throw new RequestError(
                        "Only declared public clips can be played.",
                        403,
                      );
                    const destination = resolvedCommunityRequest(
                      rule,
                      row.configuration.values,
                    );
                    let bytes: Buffer | undefined;
                    await sendRequest(
                      destination,
                      {
                        appId: op.appId,
                        requestId: rule.id,
                        parameters: op.name ? { name: op.name } : {},
                      },
                      undefined,
                      signal,
                      (result) => {
                        bytes = result;
                      },
                    );
                    if (!bytes)
                      throw new RequestError("No audio returned.", 409);
                    return bytes;
                  }),
                );
                if (!bytes) return { found: false, completed: false };
                const playback = yield* mediaProvider.play(
                  bytes,
                  "app:" + op.appId + ":" + sound.id,
                  output === "system-default" ? "" : output,
                  op.volume,
                  op.replace,
                  op.wait,
                );
                return { found: true, completed: playback.completed };
              }),
            ),
          )
        : op.type === "app-image-open"
          ? withAuthorization(op.appId, Effect.succeed, (row, revoked) =>
              images.withPermit(managed.open(row, op, revoked)),
            )
          : op.type === "app-image-discord"
            ? managed.send(op)
            : withAuthorization(
                op.appId,
                (row) =>
                  workflow(
                    Effect.sync(() => {
                      const directory = row.runtime.resources.directories?.find(
                        (d) => d.id === op.directory,
                      );
                      const binding = row.directories?.[op.directory];
                      if (!directory || !binding)
                        throw new RequestError(
                          "Connect this folder in app settings.",
                          403,
                        );
                      return { directory, binding };
                    }),
                  ),
                ({ directory, binding }) => {
                  const execute =
                    op.type === "app-file-processes" &&
                    snapshot &&
                    directoryAllows(directory, op.type)
                      ? Effect.flatMap(
                          Effect.mapError(
                            snapshot,
                            () =>
                              new RequestError(
                                "Desktop process list unavailable.",
                                503,
                              ),
                          ),
                          (rows) =>
                            external((signal) =>
                              executeFile(directory, binding, op, signal, rows),
                            ),
                        )
                      : external((signal) =>
                          executeFile(directory, binding, op, signal),
                        );
                  return op.type === "app-image-resize"
                    ? images.withPermit(execute)
                    : execute;
                },
              ),
    request: (input: CommunityRequestInput) =>
      withAuthorization(
        input.appId,
        (row) =>
          workflow(
            Effect.gen(function* () {
              const device = row.configuration.hue;
              if (device && input.requestId === device.requestId) {
                const binding = device.binding;
                const reference = row.references[device.credential];
                if (!hue || !binding || !reference)
                  throw new RequestError(
                    "Approve this Hue bridge and light first.",
                    403,
                  );
                const token = yield* external(() => vault.read(reference));
                if (!token)
                  throw new RequestError("Configure a Hue credential.", 403);
                return { kind: "hue" as const, adapter: hue, binding, token };
              }
              const rule = row.requests.find(
                (rule) => rule.id === input.requestId,
              );
              if (!rule)
                throw new RequestError(
                  "Request is not declared by this app",
                  403,
                );
              const reference = rule.secret
                ? row.references[rule.secret.settingKey]
                : undefined;
              if (rule.secret && !reference)
                throw new RequestError("Configure request secret first", 403);
              const secret = reference
                ? yield* external(() => vault.read(reference))
                : undefined;
              if (rule.secret && !secret)
                throw new RequestError("Configure request secret first", 403);
              const destination = yield* validate(() =>
                resolvedCommunityRequest(rule, row.configuration.values),
              );
              return {
                kind: "public" as const,
                rule: destination,
                reference,
                secret: secret ?? undefined,
              };
            }),
          ),
        (target) =>
          target.kind === "hue"
            ? devices.withPermits(1)(
                external((signal) =>
                  target.adapter.apply(
                    target.binding,
                    target.token,
                    input,
                    signal,
                  ),
                ),
              )
            : external((signal) =>
                request(
                  target.rule,
                  input,
                  target.secret,
                  target.reference,
                  signal,
                ),
              ).pipe(
                Effect.mapError((error) => {
                  const outcome =
                    error instanceof OperationError ? error.outcome : "unknown";
                  // Preserve dispatch certainty without exposing provider errors or credentials.
                  const failure = new OperationError(
                    outcome,
                    outcome === "failure"
                      ? "Community request failed without changing provider state"
                      : "Community request failed; inspect provider outcome before retrying writes",
                  );
                  failure.status = 502;
                  return failure;
                }),
              ),
      ),
    withPollSecret: <A, E>(
      request: CommunityPollAuthorization & { appId: string },
      use: (secret: string) => Effect.Effect<A, E>,
    ) =>
      withAuthorization(
        request.appId,
        (row) =>
          workflow(
            Effect.gen(function* () {
              const permitted = row.pollAuthorizations.some(
                (rule) =>
                  rule.pluginId === request.pluginId &&
                  rule.sourceId === request.sourceId &&
                  rule.url === request.url &&
                  rule.settingKey === request.settingKey &&
                  rule.scheme === request.scheme,
              );
              const reference = row.references[request.settingKey];
              if (!permitted || !reference)
                return yield* Effect.fail(
                  new RequestError(
                    "Configure the declared poll secret first.",
                    403,
                  ),
                );
              const secret = yield* external(() => vault.read(reference));
              if (!secret || /[\r\n]/.test(secret))
                return yield* Effect.fail(
                  new RequestError("Configure a valid poll secret first.", 403),
                );
              return secret;
            }),
          ),
        use,
      ),
    values: (appId: string) =>
      read(appId).pipe(Effect.map((row) => row.configuration.values)),
  };
});
