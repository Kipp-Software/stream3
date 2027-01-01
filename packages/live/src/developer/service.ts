import {
  AppVersion,
  isCallableManualTrigger,
  canonicalJson as canonical,
  communityGrantName,
  type ApiOutput,
  describeDeveloperOperation,
  validDeveloperOperationPermission,
  permitsDeveloperOperation,
  decodeDeveloperRequest,
  type AutomationFields,
  type AutomationInput,
  type AutomationRuntimeFields,
  type DeveloperResponse,
  type DeveloperMethods,
  type DeveloperAutomationEventGrant,
  type DeveloperConfiguration,
  type DeveloperEventType,
} from "@stream3/contracts";
import {
  acknowledgeCompanionCommand,
  companionContact,
  companionStatus,
  maintainCompanions,
  nextCompanionCommand,
  removeExpiredCompanions,
  requestCompanionTest,
  revokeDeveloperGrant,
} from "./companion.ts";
import { DeveloperRequestError } from "./errors.ts";
import {
  hasStreamAccess,
  readStreamObservations,
} from "./stream-observations.ts";
import { developerAutomationEventInterest } from "./source-events.ts";
import { catalogSnapshot } from "./catalog.ts";
import { developerOperationStep } from "./operations.ts";
import { nextAutomationValue } from "../automation/value-model.ts";
import type { AutomationValues } from "../automation/values.ts";
import type { AutomationStep, AutomationRun } from "@stream3/contracts";
import {
  maximumEventInterests,
  type EventInterest,
} from "../automation/event-demand.ts";
import {
  readDeveloperEvents,
  onDeveloperEventCommit,
  pruneDeveloperEvents,
  eventCursor,
} from "./events.ts";
import * as Effect from "effect/Effect";
import { and, eq, lt, sql } from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  workflow,
  type Workflow,
  type WorkflowError,
} from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { EffectApiHandlers } from "../api-router.ts";
import { readAutomationCatalog } from "../automation/catalog-reader.ts";
import { automationRuns as runs } from "../automation/schema.ts";
import {
  developerGrants as grants,
  companions,
  developerEventState,
  developerReceipts as receipts,
  developerSettings as settings,
} from "./schema.ts";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
export const defaultDeveloperConfiguration: DeveloperConfiguration = {
  enabled: false,
  port: 7475,
  udpPort: null,
};
type Connection =
  DeveloperMethods["connections.snapshot"]["output"]["connections"][number];
function connectionAccess(rules: readonly DeveloperAutomationEventGrant[]) {
  const permitted = new Map<string, Set<string>>();
  for (const { event, resource } of rules) {
    if (resource.type !== "connection") continue;
    const [provider, signal] = event.split(":");
    if (
      signal !== provider + ".connected" &&
      signal !== provider + ".disconnected"
    )
      continue;
    const ids = permitted.get(provider) ?? new Set<string>();
    ids.add(resource.connectionId);
    permitted.set(provider, ids);
  }
  return permitted;
}
export function developerService(
  orm: EffectSQLiteNodeDatabase,
  invoke: (
    input: {
      id: string;
      requestId: string;
      fields: AutomationFields;
      arguments?: AutomationRuntimeFields;
      companion?: AutomationInput["companion"];
    },
    authorize: Workflow<string>,
  ) => Workflow<{ runId: string | null }>,
  owners: {
    values: AutomationValues;
    connections?: Workflow<readonly Connection[]>;
    actionIdentity?: (id: string) => { appId: string; key: string } | undefined;
    invokeOperationInTransaction: (input: {
      step: AutomationStep;
      requestId: string;
      authority: NonNullable<AutomationRun["developerOperation"]>;
    }) => Workflow<{ runId: string | null }>;
    cancelInTransaction?: (id: string) => Workflow<{ ok: true }>;
    demand?: (interests: EventInterest[]) => void;
  },
) {
  const authenticate = (token: string, externalRequest = false) =>
    workflow(
      Effect.gen(function* () {
        if (!token || token.length > 200)
          throw new RequestError("Invalid developer token", 401);
        const grant = yield* orm
          .select()
          .from(grants)
          .where(eq(grants.hash, hash(token)))
          .get();
        if (!grant || grant.expiresAt <= Date.now())
          throw new RequestError("Developer grant expired or revoked", 401);
        const companion = grant.name.startsWith(communityGrantName(""))
          ? yield* companionContact(orm, grant.id, externalRequest)
          : undefined;
        return { ...grant, companion };
      }),
    );
  const eventGrants = (grant: typeof grants.$inferSelect) => ({
    actionIds: grant.events.actionIds,
    ...(grant.events.stepActionIds?.length && {
      stepActionIds: grant.events.stepActionIds,
    }),
    ...(grant.events.scheduleActionIds?.length && {
      scheduleActionIds: grant.events.scheduleActionIds,
    }),
    ...(grant.events.catalogIds?.length && {
      catalogIds: grant.events.catalogIds,
    }),
    variables: grant.events.variables,
    automation: grant.access.events ?? [],
  });
  const view = ({ hash: _hash, ...grant }: typeof grants.$inferSelect) => ({
    ...grant,
    events: {
      ...grant.events,
      automation: grant.access.events ?? [],
    },
  });
  const handlers = {
    "/api/developer/grants": () =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            yield* removeExpiredCompanions(orm, Date.now());
            const all: ApiOutput<"/api/developer/grants">["grants"][number][] =
              [];
            for (const grant of yield* orm.select().from(grants)) {
              if (!grant.name.startsWith(communityGrantName(""))) {
                all.push(view(grant));
                continue;
              }
              const binding = yield* orm
                .select()
                .from(companions)
                .where(eq(companions.grantId, grant.id))
                .get();
              if (!binding) continue;
              all.push({
                ...view(grant),
                companion: {
                  installationId: binding.installationId,
                  feeds: binding.feeds,
                },
                companionStatus: yield* companionStatus(orm, grant.id),
              });
            }
            return { grants: all };
          }),
        ),
      ),
    "/api/developer/test-companion": ({ id }) =>
      workflow(orm.transaction(() => requestCompanionTest(orm, id))),
    "/api/developer/create-grant": (input) =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            if (input.expiresAt <= Date.now())
              throw new RequestError("Choose a future expiry");
            yield* removeExpiredCompanions(orm, Date.now());
            if (
              input.companion
                ? input.name !==
                    communityGrantName(input.companion.installationId) ||
                  input.transport === "udp" ||
                  input.access ||
                  input.events?.variables.length ||
                  input.events?.catalogIds?.length ||
                  input.events?.stepActionIds?.length ||
                  input.events?.scheduleActionIds?.length ||
                  input.events?.actionIds.some(
                    (id) => !input.actionIds.includes(id),
                  )
                : input.name.startsWith(communityGrantName(""))
            )
              throw new RequestError("Use reviewed companion pairing", 403);
            const existing = yield* orm
              .select({
                access: grants.access,
                expiresAt: grants.expiresAt,
                transport: grants.transport,
              })
              .from(grants);
            if (existing.length >= 32)
              throw new DeveloperRequestError(
                "capacity_exceeded",
                "Use at most 32 developer grants",
                409,
              );
            const access = input.access ?? {
              variables: [],
              operations: [],
            };
            for (const rule of access.operations) {
              if (!validDeveloperOperationPermission(rule))
                throw new RequestError(
                  "Choose an exact connection where required and valid operation input limits",
                  400,
                );
            }
            // Bound this consumer's complete contribution before saving a grant;
            // the refresh worker must never silently lose acquisition on overflow.
            const interests =
              existing
                .filter(
                  (row) =>
                    row.expiresAt > Date.now() && row.transport !== "udp",
                )
                .reduce(
                  (total, row) => total + (row.access.events?.length ?? 0),
                  0,
                ) + (access.events?.length ?? 0);
            if (interests > maximumEventInterests)
              throw new DeveloperRequestError(
                "capacity_exceeded",
                "Developer event demand capacity reached; revoke unused grants",
                409,
              );
            const events = {
              actionIds: input.events?.actionIds ?? [],
              ...(input.events?.stepActionIds?.length && {
                stepActionIds: input.events.stepActionIds,
              }),
              ...(input.events?.scheduleActionIds?.length && {
                scheduleActionIds: input.events.scheduleActionIds,
              }),
              ...(input.events?.catalogIds?.length && {
                catalogIds: input.events.catalogIds,
              }),
              variables: input.events?.variables ?? [],
            };
            if (
              input.transport === "udp" &&
              (events.actionIds.length ||
                events.stepActionIds?.length ||
                events.scheduleActionIds?.length ||
                events.catalogIds?.length ||
                events.variables.length ||
                access.events?.length ||
                access.variables.length ||
                access.operations.length)
            )
              throw new RequestError(
                "UDP grants cannot subscribe to events",
                400,
              );
            const actions = (yield* readAutomationCatalog(orm)).rows;
            if (
              [
                ...events.actionIds,
                ...(events.stepActionIds ?? []),
                ...(events.scheduleActionIds ?? []),
                ...(events.catalogIds ?? []),
              ].some((id) => !actions.some((row) => row.id === id))
            )
              throw new RequestError(
                "Select deployed actions for event access",
              );
            if (
              input.actionIds.some(
                (id) =>
                  !actions.some(
                    (row) =>
                      row.id === id &&
                      row.json.definition.triggers.some(
                        isCallableManualTrigger,
                      ),
                  ),
              )
            )
              throw new RequestError("Select deployed manual actions");
            const enabled = (id: string) =>
              actions.some((row) => row.id === id && row.json.enabled);
            const binding = input.companion && {
              installationId: input.companion.installationId,
              feeds: input.companion.feeds.map((feed) => ({
                ...feed,
                actionIds: feed.actionIds.filter(enabled),
              })),
            };
            if (binding) {
              if (
                binding.feeds.some((feed) => !feed.actionIds.length) ||
                input.actionIds.some((id) => !enabled(id))
              )
                throw new RequestError(
                  "Deploy and enable the companion actions and feed writers first",
                  409,
                );
              if (
                yield* orm
                  .select()
                  .from(companions)
                  .where(eq(companions.installationId, binding.installationId))
                  .get()
              )
                throw new RequestError(
                  "Revoke the previous token before pairing again.",
                  409,
                );
            }
            const token = randomBytes(32).toString("base64url");
            const grant = {
              ...input,
              ...(binding ? { companion: binding } : {}),
              events,
              access,
              actionIds: [...new Set(input.actionIds)],
              id: randomUUID(),
              createdAt: Date.now(),
            };
            const { companion, ...stored } = grant;
            yield* orm.insert(grants).values({ ...stored, hash: hash(token) });
            if (companion) {
              const state = yield* orm
                .select()
                .from(developerEventState)
                .where(eq(developerEventState.id, 1))
                .get();
              yield* orm.insert(companions).values({
                ...companion,
                grantId: grant.id,
                startSequence: state!.head,
              });
              return {
                grant: {
                  ...grant,
                  companionStatus: yield* companionStatus(orm, grant.id),
                },
                token,
              };
            }
            return { grant, token };
          }),
        ),
      ),
    "/api/developer/revoke-grant": ({ id, requireDrained }) =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            // Never split the backlog check from grant deletion. A writer can
            // enqueue an announcement between the Studio review and update.
            if (requireDrained && (yield* companionStatus(orm, id)).backlog)
              throw new RequestError(
                "Wait for pending commands or review and revoke companion access before updating.",
                409,
              );
            yield* revokeDeveloperGrant(orm, id);
            return { ok: true as const };
          }),
        ),
      ),
  } satisfies Partial<EffectApiHandlers<WorkflowError>>;
  const dispatch = (
    raw: unknown,
    token: string,
    transport: "http" | "websocket" | "udp",
  ) =>
    workflow(
      Effect.gen(function* () {
        let decoded;
        try {
          decoded = decodeDeveloperRequest(raw);
        } catch {
          throw new RequestError("Invalid public v1 request", 400);
        }
        const execute = (mutation?: Workflow<unknown>) =>
          workflow(
            Effect.gen(function* () {
              const request = decoded;
              const grant = yield* authenticate(token, true);
              // UDP credentials can inspect their receipts over HTTP, but never mutate there.
              if (
                grant.transport !== transport &&
                !(
                  grant.transport === "udp" &&
                  transport === "http" &&
                  [
                    "system.capabilities",
                    "actions.list",
                    "requests.get",
                    "runs.get",
                  ].includes(request.method)
                )
              )
                throw new RequestError("Transport is not granted", 403);
              if (transport === "udp" && request.method !== "actions.run")
                throw new RequestError(
                  "UDP accepts action submissions only",
                  403,
                );
              const source = `developer:${grant.id}`;
              const companion = grant.companion;
              const delivery = companion?.feeds.some((f) => f.delivery);
              let result: DeveloperMethods[keyof DeveloperMethods]["output"];
              switch (request.method) {
                case "connections.snapshot": {
                  const permitted = connectionAccess(grant.access.events ?? []);
                  if (!permitted.size || !owners.connections)
                    throw new RequestError(
                      "Connection access is not granted",
                      403,
                    );
                  const rows = yield* owners.connections;
                  const state = yield* pruneDeveloperEvents(orm);
                  result = {
                    connections: rows
                      .filter((row) => permitted.get(row.provider)?.has(row.id))
                      .map(({ id, provider, status }) => ({
                        id,
                        provider,
                        status,
                      })),
                    cursor: eventCursor(state.epoch, state.head),
                  };
                  break;
                }
                case "streams.snapshot": {
                  const streams = yield* readStreamObservations(
                    orm,
                    grant.access.events ?? [],
                  );
                  const state = yield* pruneDeveloperEvents(orm);
                  result = {
                    streams,
                    cursor: eventCursor(state.epoch, state.head),
                  };
                  break;
                }
                case "companion.status":
                case "companion.next":
                case "companion.ack": {
                  if (
                    !companion ||
                    (request.method !== "companion.status" && !delivery)
                  )
                    throw new RequestError(
                      "Companion access is not granted",
                      403,
                    );
                  result =
                    request.method === "companion.status"
                      ? yield* companionStatus(orm, grant.id)
                      : request.method === "companion.next"
                        ? yield* nextCompanionCommand(orm, grant.id)
                        : yield* acknowledgeCompanionCommand(
                            orm,
                            companion,
                            request.input,
                          );
                  break;
                }
                case "events.subscribe":
                case "events.ack":
                case "events.unsubscribe":
                  throw new RequestError(
                    "Event commands require a WebSocket session",
                    400,
                  );
                case "system.capabilities":
                  result = {
                    version: 1,
                    hostVersion: AppVersion,
                    methods: [
                      "system.capabilities",
                      ...(owners.connections &&
                      connectionAccess(grant.access.events ?? []).size
                        ? ["connections.snapshot"]
                        : []),
                      ...(hasStreamAccess(grant.access.events ?? [])
                        ? ["streams.snapshot"]
                        : []),
                      ...(grant.events.catalogIds?.length
                        ? ["catalog.snapshot"]
                        : []),
                      "actions.list",
                      "actions.run",
                      "requests.get",
                      "runs.get",
                      ...(grant.transport !== "udp" ? ["runs.cancel"] : []),
                      ...(companion ? ["companion.status"] : []),
                      ...(delivery ? ["companion.next", "companion.ack"] : []),
                      ...(companion?.feeds.some((f) => f.read)
                        ? ["variables.get", "variables.readVersion"]
                        : []),
                      ...(grant.access.variables.some((r) => r.read)
                        ? [
                            "variables.get",
                            "variables.list",
                            "variables.readVersion",
                          ]
                        : []),
                      ...(grant.access.variables.some((r) => r.write)
                        ? ["variables.mutate"]
                        : []),
                      ...(grant.access.operations.length
                        ? [
                            "operations.list",
                            "operations.describe",
                            "operations.invoke",
                          ]
                        : []),
                      ...(grant.transport !== "udp" &&
                      (grant.events.actionIds.length ||
                        grant.events.stepActionIds?.length ||
                        grant.events.scheduleActionIds?.length ||
                        grant.events.catalogIds?.length ||
                        grant.events.variables.length ||
                        companion?.feeds.some((f) => f.observe) ||
                        grant.access.events?.length)
                        ? [
                            "events.subscribe",
                            "events.ack",
                            "events.unsubscribe",
                          ]
                        : []),
                    ],
                    access: grant.access,
                    ...(companion
                      ? {
                          companion: {
                            installationId: companion.installationId,
                            feeds: companion.feeds,
                          },
                        }
                      : {}),
                    events: eventGrants(grant),
                    actionIds: grant.actionIds,
                    transport: grant.transport,
                  };
                  break;
                case "catalog.snapshot": {
                  result = yield* catalogSnapshot(
                    orm,
                    eventGrants(grant),
                    request.input.page,
                  );
                  break;
                }
                case "actions.list": {
                  const authorized = new Set(grant.actionIds);
                  const rows = authorized.size
                    ? (yield* readAutomationCatalog(orm)).rows
                    : [];
                  result = {
                    actions: rows
                      .filter(
                        (row) =>
                          authorized.has(row.id) &&
                          row.json.definition.triggers.some(
                            isCallableManualTrigger,
                          ),
                      )
                      .map(({ id, json: { definition, enabled } }) => ({
                        id,
                        name: definition.name,
                        enabled,
                        ...owners.actionIdentity?.(id),
                        ...(definition.argumentSchema && {
                          argumentSchema: definition.argumentSchema,
                        }),
                      })),
                  };
                  break;
                }
                case "variables.list":
                case "variables.readVersion":
                case "variables.get": {
                  const rules = grant.access.variables.filter(
                    (rule) => rule.read && rule.scope === request.input.scope,
                  );
                  if (request.method !== "variables.list") {
                    const { scope, key } = request.input;
                    const feed = companion?.feeds.find(
                      (f) => f.read && f.key === key && f.scope === scope,
                    );
                    if (
                      !feed &&
                      !rules.some((rule) => key.startsWith(rule.keyPrefix))
                    )
                      throw new RequestError(
                        "Variable read is not granted",
                        403,
                      );
                    if (feed || request.method === "variables.readVersion") {
                      const row = yield* owners.values.versioned(scope, key);
                      const current =
                        row &&
                        (!feed ||
                          (row.writer && feed.actionIds.includes(row.writer)))
                          ? row
                          : undefined;
                      if (request.method === "variables.readVersion")
                        result =
                          current &&
                          current.mutationId === request.input.eventId
                            ? { matched: true, value: current.value }
                            : { matched: false };
                      else
                        result = {
                          exists: !!current,
                          value: current?.value ?? null,
                        };
                      break;
                    }
                  }
                  if (!rules.length)
                    throw new RequestError("Variable read is not granted", 403);
                  const { values } = yield* owners.values.list(
                    request.input.scope,
                  );
                  result =
                    request.method === "variables.get"
                      ? {
                          exists: Object.hasOwn(values, request.input.key),
                          value: values[request.input.key] ?? null,
                        }
                      : {
                          values: Object.fromEntries(
                            Object.entries(values).filter(([key]) =>
                              rules.some((rule) =>
                                key.startsWith(rule.keyPrefix),
                              ),
                            ),
                          ),
                        };
                  break;
                }
                case "operations.describe":
                  if (
                    !grant.access.operations.some(
                      (rule) => rule.id === request.input.operation,
                    )
                  )
                    throw new RequestError("Operation is not granted", 403);
                  result = describeDeveloperOperation(request.input.operation);
                  break;
                case "operations.list":
                  result = { operations: grant.access.operations };
                  break;
                case "runs.cancel":
                case "variables.mutate":
                case "operations.invoke":
                case "actions.run": {
                  const input = request.input;
                  if (
                    request.method === "actions.run" &&
                    !grant.actionIds.includes(request.input.actionId)
                  )
                    throw new RequestError("Action is not granted", 403);
                  if (
                    request.method === "variables.mutate" &&
                    !grant.access.variables.some(
                      (rule) =>
                        rule.write &&
                        rule.scope === request.input.scope &&
                        request.input.key.startsWith(rule.keyPrefix),
                    )
                  )
                    throw new RequestError(
                      "Variable write is not granted",
                      403,
                    );
                  if (
                    request.method === "operations.invoke" &&
                    !permitsDeveloperOperation(
                      grant.access.operations,
                      request.input,
                    )
                  )
                    throw new RequestError("Operation is not granted", 403);
                  const now = Date.now();
                  yield* orm
                    .delete(receipts)
                    .where(lt(receipts.acceptedAt, now - 86400000));
                  const fingerprint = hash(
                    canonical({ version: 1, method: request.method, input }),
                  );
                  const prior = yield* orm
                    .select()
                    .from(receipts)
                    .where(
                      and(
                        eq(receipts.principal, grant.id),
                        eq(receipts.requestId, input.requestId),
                      ),
                    )
                    .get();
                  if (prior) {
                    if (prior.fingerprint !== fingerprint)
                      throw new DeveloperRequestError(
                        "request_conflict",
                        "Request ID conflicts with an earlier submission",
                        409,
                      );
                    result = {
                      requestId: prior.requestId,
                      runId: prior.runId,
                      acceptedAt: prior.acceptedAt,
                    };
                    break;
                  }
                  if (input.expiresAt <= now || input.expiresAt > now + 60000)
                    throw new DeveloperRequestError(
                      "submission_expired",
                      "Submission expired or exceeds the 60 second acceptance window",
                      422,
                    );
                  const count = yield* orm
                    .select({ count: sql<number>`count(*)`.mapWith(Number) })
                    .from(receipts)
                    .get();
                  if ((count?.count ?? 0) >= 10000)
                    throw new DeveloperRequestError(
                      "capacity_exceeded",
                      "Developer receipt capacity reached",
                      503,
                    );
                  let accepted: { runId: string | null };
                  if (request.method === "runs.cancel") {
                    const row = yield* orm
                      .select()
                      .from(runs)
                      .where(eq(runs.id, request.input.runId))
                      .get();
                    if (!row || row.json.input.source !== source)
                      throw new RequestError("Run not found", 404);
                    if (!owners.cancelInTransaction)
                      throw new RequestError(
                        "Cancellation owner unavailable",
                        503,
                      );
                    yield* owners.cancelInTransaction(request.input.runId);
                    accepted = { runId: request.input.runId };
                  } else if (request.method === "variables.mutate") {
                    if (!mutation)
                      throw new RequestError("Variable owner unavailable", 503);
                    yield* mutation;
                    accepted = { runId: null };
                  } else if (request.method === "operations.invoke") {
                    if (!owners)
                      throw new RequestError(
                        "Operation owner unavailable",
                        503,
                      );
                    accepted = yield* owners.invokeOperationInTransaction({
                      step: developerOperationStep(request.input),
                      requestId: input.requestId,
                      authority: {
                        principal: grant.id,
                        operation: request.input.operation,
                        connectionId: request.input.connectionId,
                        input: request.input.input,
                      },
                    });
                  } else
                    accepted = yield* invoke(
                      {
                        id: request.input.actionId,
                        requestId: input.requestId,
                        fields: {},
                        arguments: request.input.arguments,
                        ...(companion
                          ? {
                              companion: {
                                installationId: companion.installationId,
                                actionId: request.input.actionId,
                              },
                            }
                          : {}),
                      },
                      Effect.succeed(source),
                    );
                  yield* orm.insert(receipts).values({
                    principal: grant.id,
                    requestId: input.requestId,
                    fingerprint,
                    runId: accepted.runId,
                    acceptedAt: now,
                  });
                  result = {
                    requestId: input.requestId,
                    ...accepted,
                    acceptedAt: now,
                  };
                  break;
                }
                case "requests.get": {
                  const row = yield* orm
                    .select()
                    .from(receipts)
                    .where(
                      and(
                        eq(receipts.principal, grant.id),
                        eq(receipts.requestId, request.input.requestId),
                      ),
                    )
                    .get();
                  if (!row || row.acceptedAt < Date.now() - 86400000)
                    throw new RequestError("Receipt not found or expired", 404);
                  result = {
                    requestId: row.requestId,
                    runId: row.runId,
                    acceptedAt: row.acceptedAt,
                  };
                  break;
                }
                case "runs.get": {
                  const row = yield* orm
                    .select()
                    .from(runs)
                    .where(eq(runs.id, request.input.runId))
                    .get();
                  if (!row || row.json.input.source !== source)
                    throw new RequestError("Run not found", 404);
                  result = {
                    runId: row.id,
                    status: row.status,
                    operation: row.json.developerOperation?.operation ?? null,
                    result: row.json.developerOperation
                      ? (row.progress.result ?? row.json.result ?? null)
                      : null,
                    error:
                      row.progress.error ??
                      ("error" in row.json ? row.json.error : null),
                  };
                  break;
                }
              }
              return {
                version: 1,
                id: request.id,
                result,
              } satisfies DeveloperResponse;
            }),
          );
        if (decoded.method === "variables.mutate") {
          const input = decoded.input;
          return yield* owners.values.withMutation(
            input.scope,
            input.key,
            (previous) => {
              if (
                input.expected &&
                (input.expected.exists !== (previous !== undefined) ||
                  (input.expected.exists &&
                    canonical(input.expected.value) !== canonical(previous)))
              )
                throw new DeveloperRequestError(
                  "variable_conflict",
                  "Variable changed since it was read",
                  409,
                );
              switch (input.change.type) {
                case "set":
                  return input.change.value;
                case "delete":
                  return undefined;
                case "increment":
                  return nextAutomationValue(
                    "increment",
                    input.change.value,
                    previous,
                  );
              }
            },
            execute,
          );
        }
        return yield* orm.transaction(() => execute());
      }),
    );
  return {
    handlers,
    refreshDemand: workflow(
      Effect.gen(function* () {
        yield* maintainCompanions(orm);
        const config = yield* orm
          .select()
          .from(settings)
          .where(eq(settings.id, 1))
          .get();
        const rows = config?.json.enabled
          ? yield* orm.select().from(grants)
          : [];
        owners.demand?.(
          rows
            .filter(
              (row) => row.expiresAt > Date.now() && row.transport !== "udp",
            )
            .flatMap((row) =>
              (row.access.events ?? []).map(developerAutomationEventInterest),
            ),
        );
      }),
    ),
    authenticate,
    onCommit: (notify: (head: string) => void) =>
      onDeveloperEventCommit(orm, notify),
    eventHead: workflow(
      orm.transaction(() =>
        Effect.gen(function* () {
          const state = yield* pruneDeveloperEvents(orm);
          return eventCursor(state.epoch, state.head);
        }),
      ),
    ),
    readEvents: (
      token: string,
      types: readonly DeveloperEventType[],
      cursor?: string,
      capacity?: number,
    ) =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            const grant = yield* authenticate(token);
            if (
              grant.transport === "udp" ||
              types.some((type) => {
                switch (type) {
                  case "catalog.changed":
                    return !grant.events.catalogIds?.length;
                  case "step.lifecycle":
                    return !grant.events.stepActionIds?.length;
                  case "schedule.fired":
                    return !grant.events.scheduleActionIds?.length;
                  case "action.lifecycle":
                    return !grant.events.actionIds.length;
                  case "variable.changed":
                    return (
                      !grant.events.variables.length &&
                      !grant.companion?.feeds.some((feed) => feed.observe)
                    );
                  case "automation.event":
                    return !grant.access.events?.length;
                }
              })
            )
              throw new RequestError("Event access is not granted", 403);
            return yield* readDeveloperEvents(
              orm,
              eventGrants(grant),
              types,
              cursor,
              grant.companion,
              capacity,
            );
          }),
        ),
      ),
    dispatch,
    configuration: workflow(
      Effect.gen(function* () {
        return (
          (yield* orm.select().from(settings).where(eq(settings.id, 1)).get())
            ?.json ?? defaultDeveloperConfiguration
        );
      }),
    ),
    saveConfiguration: (configuration: DeveloperConfiguration) =>
      workflow(
        orm
          .insert(settings)
          .values({ id: 1, json: configuration })
          .onConflictDoUpdate({
            target: settings.id,
            set: { json: configuration },
          })
          .pipe(Effect.asVoid),
      ),
  };
}
