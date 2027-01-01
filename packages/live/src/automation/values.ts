import { savedViewerUsage, viewerCapacity } from "./value-capacity.ts";
import { appendDeveloperEvent } from "../developer/events.ts";
import { enqueueCompanionWrite } from "../developer/companion.ts";
import { readConditionFields } from "./condition-fields.ts";
import { randomUUID } from "node:crypto";
import { stageAutomationInputs } from "./event-intake.ts";
import * as Effect from "effect/Effect";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import {
  equalAutomationValues,
  broadcastViewerScope,
  type AutomationInput,
  type AutomationValue,
} from "@stream3/contracts";
import { observedKnownUsers } from "../observed-users-schema.ts";
import {
  automationValues as values,
  automationValueVersions as versions,
} from "./schema.ts";
import type { EffectApiHandlersFor } from "../api-router.ts";
import type { EventResources } from "../event-resources.ts";
import {
  projectionWriter,
  workflow,
  type ProjectionDraft,
  type Workflow,
} from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";

import {
  automationValueScope,
  compareAutomationValue,
  nextAutomationValue,
  type ValueStep,
} from "./value-model.ts";
export { automationValueScope };
function validateManagedScope(scope: string) {
  if (scope.startsWith("broadcast:")) {
    if (broadcastViewerScope(scope)) return;
    throw new RequestError("Invalid broadcast viewer scope", 422);
  }
  scope = scope.replace(/^temporary:/, "");
  if (
    scope !== "global" &&
    !/^viewer:(twitch|youtube|kick|joysticktv):[^:]{1,200}$/.test(scope)
  )
    throw new RequestError(
      "Use global or viewer:provider:verified-user-id",
      422,
    );
}

const readValue =
  (orm: EventResources["orm"]) => (scope: string, key: string) =>
    orm
      .select()
      .from(values)
      .where(and(eq(values.scope, scope), eq(values.key, key)))
      .get();

/** Persistent global reads require no automation worker or temporary draft. */
export function readGlobalValue(orm: EventResources["orm"]) {
  const get = readValue(orm);
  return (key: string) =>
    workflow(get("global", key).pipe(Effect.map((row) => row?.value ?? null)));
}

/** One owner for CAS, per-scope/global bounds and SQLite JSON-null encoding. */
export function automationValues(store: EventResources) {
  // Owned by this Live service instance; never written to disk or restored.
  const bytes = (value: unknown) =>
    new TextEncoder().encode(JSON.stringify(value)).byteLength;
  const scopeBytes = 262144;
  const transientLimit = viewerCapacity(true);
  const temporary = new Map<string, Map<string, AutomationValue>>();
  type Version = { mutationId: string; writer: string | null };
  const temporaryVersions = new Map<string, Map<string, Version>>();
  const writer = projectionWriter(store.orm, "Automation values");
  const isTemporary = (scope: string) => scope.startsWith("temporary:");
  // Reserve aggregate capacity against the entire page. Only the touched
  // scopes are staged, then swapped into the Live session after SQL commits.
  const temporaryUsage = { count: 0, bytes: 0 };
  const mapSize = (entries: Map<string, AutomationValue>) =>
    entries.size ? bytes(Object.fromEntries(entries)) : 0;
  const capacity = (temporary: boolean, usage = temporaryUsage) =>
    workflow(
      temporary
        ? Effect.sync(() => ({
            usedValues: usage.count,
            usedBytes: usage.bytes,
            ...transientLimit,
          }))
        : savedViewerUsage(store.orm),
    );
  function transactionState() {
    const pending = new Map<
      string,
      { entries: Map<string, AutomationValue>; versions: Map<string, Version> }
    >();
    const usage = { ...temporaryUsage };
    return {
      capacity: (temporary: boolean) => capacity(temporary, usage),
      staged(scope: string, key: string) {
        return (pending.get(scope)?.entries ?? temporary.get(scope))?.get(key);
      },
      stage(
        scope: string,
        key: string,
        value: AutomationValue | undefined,
        version: Version,
      ) {
        const row = pending.get(scope) ?? {
          entries: new Map(temporary.get(scope)),
          versions: new Map(temporaryVersions.get(scope)),
        };
        pending.set(scope, row);
        const { entries, versions } = row;
        const shared = scope !== "temporary:global";
        if (shared) {
          usage.bytes -= mapSize(entries);
          usage.count -= entries.size;
        }
        if (value === undefined) {
          entries.delete(key);
          versions.delete(key);
        } else {
          entries.set(key, structuredClone(value));
          versions.set(key, version);
        }
        const size = mapSize(entries);
        if (shared) {
          usage.count += entries.size;
          usage.bytes += size;
        }
        if (entries.size > 64 || usage.count > transientLimit.valueLimit)
          throw new RequestError(
            "Temporary value capacity reached (64 per scope, 50000 viewer keys)",
            409,
          );
        if (size > scopeBytes || usage.bytes > transientLimit.byteLimit)
          throw new RequestError(
            "Temporary value byte capacity reached (256 KiB per scope, 32 MiB for viewer values)",
            409,
          );
      },
      apply: () => {
        Object.assign(temporaryUsage, usage);
        for (const [scope, { entries, versions }] of pending) {
          if (entries.size) {
            temporary.set(scope, entries);
            temporaryVersions.set(scope, versions);
          } else {
            temporary.delete(scope);
            temporaryVersions.delete(scope);
          }
        }
      },
    };
  }
  const get = readValue(store.orm);
  // The developer service calls this inside its authorized read transaction.
  const versioned = (scope: string, key: string) =>
    workflow(
      Effect.gen(function* () {
        validateManagedScope(scope);
        if (isTemporary(scope)) {
          const version = temporaryVersions.get(scope)?.get(key);
          return version
            ? {
                ...version,
                value: structuredClone(temporary.get(scope)?.get(key) ?? null),
              }
            : undefined;
        }
        return yield* store.orm
          .select({
            value: values.value,
            mutationId: versions.mutationId,
            writer: versions.writer,
          })
          .from(values)
          .innerJoin(
            versions,
            and(eq(values.scope, versions.scope), eq(values.key, versions.key)),
          )
          .where(and(eq(values.scope, scope), eq(values.key, key)))
          .get();
      }),
    );
  // Internal write composes only inside the transactions below.
  const write = (
    scope: string,
    key: string,
    value: AutomationValue,
    exists: boolean,
  ) =>
    Effect.gen(function* () {
      const rows = yield* store.orm
        .select({ key: values.key, value: values.value })
        .from(values)
        .where(eq(values.scope, scope));
      const projected = Object.fromEntries(
        rows.map((row) => [row.key, row.value]),
      );
      const previousBytes = Object.hasOwn(projected, key)
        ? bytes(projected[key])
        : 0;
      Object.defineProperty(projected, key, {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
      if (bytes(projected) > scopeBytes)
        throw new RequestError(
          "Saved value byte capacity reached (256 KiB per scope)",
          409,
        );
      if (!exists && rows.length >= 64)
        throw new RequestError(
          "Saved value capacity reached (64 per scope)",
          409,
        );
      if (scope !== "global") {
        const usage = yield* savedViewerUsage(store.orm);
        if (!exists && usage.usedValues >= usage.valueLimit)
          throw new RequestError(
            "Saved viewer value capacity reached (100000 keys)",
            409,
          );
        if (usage.usedBytes - previousBytes + bytes(value) > usage.byteLimit)
          throw new RequestError(
            "Saved viewer value byte capacity reached (64 MiB)",
            409,
          );
      }
      const stored = value === null ? sql`'null'` : value;
      yield* store.orm
        .insert(values)
        .values({ scope, key, value: stored })
        .onConflictDoUpdate({
          target: [values.scope, values.key],
          set: { value: stored },
        });
    });
  const inactiveBroadcastScope = (scope: string) =>
    scope.startsWith("broadcast:") &&
    broadcastViewerScope(scope)?.broadcastId !==
      store.events.currentBroadcast();
  const list = (scope: string) =>
    workflow(
      Effect.gen(function* () {
        validateManagedScope(scope);
        if (isTemporary(scope))
          return {
            values: structuredClone(
              Object.fromEntries(temporary.get(scope) ?? []),
            ),
          };
        const rows = yield* store.orm
          .select({ key: values.key, value: values.value })
          .from(values)
          .where(eq(values.scope, scope));
        return {
          values: inactiveBroadcastScope(scope)
            ? {}
            : Object.fromEntries(rows.map((row) => [row.key, row.value])),
        };
      }),
    );
  const viewerIdentity = (scope: string) => {
    const broadcast = broadcastViewerScope(scope);
    if (broadcast) return broadcast;
    const match =
      /^(?:temporary:)?viewer:(twitch|youtube|kick|joysticktv):(.+)$/.exec(
        scope,
      );
    return match
      ? {
          platform: match[1] as "twitch" | "youtube" | "kick" | "joysticktv",
          userId: match[2],
        }
      : undefined;
  };
  const viewerFields = (viewer: ReturnType<typeof viewerIdentity>) =>
    Effect.gen(function* () {
      if (!viewer) return {} as Record<string, string>;
      const users = yield* store.orm
        .selectDistinct({ login: observedKnownUsers.login })
        .from(observedKnownUsers)
        .where(
          and(
            eq(observedKnownUsers.platform, viewer.platform),
            eq(observedKnownUsers.userId, viewer.userId),
          ),
        )
        .limit(2);
      return users.length === 1 && users[0].login
        ? { userLogin: users[0].login }
        : ({} as Record<string, string>);
    });
  type Origin = {
    input: AutomationInput | Pick<AutomationInput, "valueTriggerChain">;
    automationId: string;
    ancestry?: readonly string[];
  };
  type Next = (
    previous: AutomationValue | undefined,
  ) => AutomationValue | undefined;
  // Single edits and bulk clears use the same trigger, recursion fence and
  // developer event. Temporary payloads stay out of the developer journal.
  const stageChange = Effect.fn(function* (
    scope: string,
    key: string,
    previous: AutomationValue | undefined,
    current: AutomationValue | undefined,
    origin?: Origin,
  ) {
    const chain = origin
      ? [
          ...new Set([
            ...(origin.input.valueTriggerChain ?? []),
            ...(origin.ancestry ?? []),
            origin.automationId,
          ]),
        ]
      : [];
    if (chain.length > 64)
      throw new RequestError(
        "Value trigger chain limit reached (64 actions)",
        409,
      );
    const viewer = viewerIdentity(scope);
    yield* stageAutomationInputs(
      store.orm,
      [
        {
          id: randomUUID(),
          type: "event",
          event: "automation.value",
          source: viewer?.platform ?? "automation",
          userId: viewer?.userId ?? "",
          valueTriggerChain: chain,
          fields: {
            ...(yield* viewerFields(viewer)),
            scope,
            key,
            previous: previous ?? null,
            current: current ?? null,
            previousExists: previous !== undefined,
            currentExists: current !== undefined,
          },
        },
      ],
      store.events.conditionFields(),
    );
    const version = {
      mutationId: randomUUID(),
      writer: origin?.automationId ?? null,
    };
    yield* appendDeveloperEvent(store.orm, {
      id: version.mutationId,
      ...(origin ? { writer: origin.automationId } : {}),
      version: 1,
      type: "variable.changed",
      occurredAt: Date.now(),
      data: {
        scope,
        key,
        previousExists: previous !== undefined,
        currentExists: current !== undefined,
        values: isTemporary(scope)
          ? null
          : {
              previous: previous ?? null,
              current: current ?? null,
            },
      },
    });
    return version;
  });
  const mutateInTransaction = (
    scope: string,
    key: string,
    next: Next,
    origin: Origin | undefined,
    state: ReturnType<typeof transactionState>,
  ) =>
    workflow(
      Effect.gen(function* () {
        if (inactiveBroadcastScope(scope))
          throw new RequestError("Broadcast ended or is unavailable", 409);
        const previous = isTemporary(scope)
          ? state.staged(scope, key)
          : (yield* get(scope, key))?.value;
        const current = next(previous);
        // A repeated button press is a distinct command, even when state did not change.
        if (origin && scope === "global" && current !== undefined)
          yield* enqueueCompanionWrite(
            store.orm,
            origin.automationId,
            key,
            current,
          );
        if (equalAutomationValues(previous, current))
          return {
            before: previous ?? null,
            after: current ?? null,
          };
        const version = yield* stageChange(
          scope,
          key,
          previous,
          current,
          origin,
        );
        if (isTemporary(scope)) {
          state.stage(scope, key, current, version);
        } else if (current !== undefined) {
          yield* write(scope, key, current, previous !== undefined);
          yield* store.orm
            .insert(versions)
            .values({ scope, key, ...version })
            .onConflictDoUpdate({
              target: [versions.scope, versions.key],
              set: version,
            });
        } else {
          yield* store.orm
            .delete(values)
            .where(and(eq(values.scope, scope), eq(values.key, key)));
        }
        return { before: previous ?? null, after: current ?? null };
      }),
    );
  type Edit = (
    scope: string,
    key: string,
    next: Next,
  ) => Workflow<{ before: AutomationValue; after: AutomationValue }>;
  // Every edit in a page shares one temporary draft. A SQL rollback, including
  // a failed preflight after an edit, discards that draft with the durable work.
  const withDraft = <A>(
    work: (
      edit: (
        scope: string,
        key: string,
        next: Next,
        origin?: Origin,
      ) => ReturnType<Edit>,
      inspect: typeof capacity,
      project: ProjectionDraft["project"],
    ) => Workflow<A>,
  ) =>
    workflow(
      writer.transaction(({ check, project }) =>
        Effect.gen(function* () {
          const state = transactionState();
          const result = yield* work(
            (scope, key, next, origin) =>
              check.pipe(
                Effect.andThen(() => {
                  validateManagedScope(scope);
                  return mutateInTransaction(scope, key, next, origin, state);
                }),
              ),
            state.capacity,
            project,
          );
          yield* project(state.apply);
          return structuredClone(result);
        }),
      ),
    );
  const batch = <A>(
    work: (
      apply: Edit,
      inspect: typeof capacity,
      project: ProjectionDraft["project"],
    ) => Workflow<A>,
    origin: Origin,
  ) =>
    withDraft((edit, inspect, project) => {
      let count = 0;
      return work(
        (scope, key, next) => {
          if (
            (!scope.startsWith("viewer:") &&
              !scope.startsWith("temporary:viewer:")) ||
            ++count > 64
          )
            throw new RequestError("Choose up to 64 viewer values", 422);
          return edit(scope, key, next, origin);
        },
        inspect,
        project,
      );
    });
  const withMutation = <A>(
    scope: string,
    key: string,
    next: Next,
    work: (mutation: ReturnType<Edit>) => Workflow<A>,
    origin?: Origin,
  ) => withDraft((edit) => work(edit(scope, key, next, origin)));
  const mutate = (
    scope: string,
    key: string,
    next: (
      previous: AutomationValue | undefined,
    ) => AutomationValue | undefined,
    origin?: Origin,
  ) => withMutation(scope, key, next, (mutation) => mutation, origin);
  const handlers: EffectApiHandlersFor<"/api/automations/values/"> = {
    "/api/automations/values/scopes": () =>
      workflow(
        Effect.gen(function* () {
          const rows = yield* store.orm
            .select({ scope: values.scope, count: count() })
            .from(values)
            .groupBy(values.scope);
          return {
            scopes: [
              ...rows,
              ...Array.from(temporary, ([scope, entries]) => ({
                scope,
                count: entries.size,
              })),
            ].sort((a, b) => a.scope.localeCompare(b.scope)),
          };
        }),
      ),
    "/api/automations/values/list": ({ scope }) => list(scope),
    "/api/automations/values/set": (input) =>
      workflow(
        Effect.gen(function* () {
          yield* mutate(input.scope, input.key, (previous) => {
            if (
              (previous !== undefined) !== input.expectedExists ||
              (previous !== undefined &&
                !equalAutomationValues(previous, input.expectedValue))
            )
              throw new RequestError(
                "Value changed. Refresh before saving.",
                409,
              );
            return nextAutomationValue("set", input.value, previous);
          });
          return yield* list(input.scope);
        }),
      ),
    "/api/automations/values/remove": (input) =>
      workflow(
        Effect.gen(function* () {
          yield* mutate(input.scope, input.key, (previous) => {
            if (
              previous === undefined ||
              !equalAutomationValues(previous, input.expectedValue)
            )
              throw new RequestError(
                "Value changed. Refresh before removing.",
                409,
              );
            return undefined;
          });
          return yield* list(input.scope);
        }),
      ),
  };
  return {
    handlers,
    currentBroadcast: store.events.currentBroadcast,
    versioned,
    readGlobal: readGlobalValue(store.orm),
    list,
    withMutation,
    // A purchase and its display value must use the same commit and lock.
    withDelivery: <A>(
      work: (
        publish: (
          key: string,
          value: AutomationValue,
          origin?: Origin,
        ) => Workflow<void>,
      ) => Workflow<A>,
    ) =>
      withDraft((edit) =>
        work((key, value, origin) =>
          edit("global", key, () => value, origin).pipe(Effect.asVoid),
        ),
      ),
    batch,
    // A managed ticket and its temporary payload must be read or retired
    // under the same permit that publishes value pages.
    viewerTransaction: writer.transaction,

    temporaryEpoch: randomUUID(),
    temporaryViewers: (platform: string, key: string) => {
      const prefix = "temporary:viewer:" + platform + ":";
      const members = new Map<
        string,
        { mutationId: string; value: AutomationValue }
      >();
      for (const [scope, versions] of temporaryVersions) {
        const revision = versions.get(key);
        if (scope.startsWith(prefix) && revision)
          members.set(scope.slice(prefix.length), {
            mutationId: revision.mutationId,
            value: temporary.get(scope)!.get(key)!,
          });
      }
      return members;
    },
    // Share reference names, never another viewer's identity or stored value.
    references: () =>
      workflow(
        Effect.gen(function* () {
          const rows = yield* store.orm
            .select({ scope: values.scope, key: values.key })
            .from(values);
          const names = new Set<string>();
          for (const { scope, key } of rows)
            names.add(
              `${scope.startsWith("broadcast:") ? "stream_viewer" : scope === "global" ? "global" : "viewer"}.${key}`,
            );
          for (const [scope, entries] of temporary)
            for (const key of entries.keys())
              names.add(
                `${scope === "temporary:global" ? "temporary_global" : "temporary_viewer"}.${key}`,
              );
          return [...names].sort();
        }),
      ),
    clearTemporary: (kind: "global" | "viewers", origin?: Origin) =>
      workflow(
        writer.transaction(({ project }) =>
          Effect.gen(function* () {
            const selected = [...temporary].filter(([scope]) =>
              kind === "global"
                ? scope === "temporary:global"
                : scope.startsWith("temporary:viewer:"),
            );
            let cleared = 0;
            for (const [scope, entries] of selected) {
              for (const [key, previous] of entries) {
                yield* stageChange(scope, key, previous, undefined, origin);
                cleared++;
              }
            }
            yield* project(() => {
              if (kind === "viewers") {
                temporaryUsage.count = 0;
                temporaryUsage.bytes = 0;
              }
              for (const [scope] of selected) {
                temporary.delete(scope);
                temporaryVersions.delete(scope);
              }
            });
            return { cleared };
          }),
        ),
      ),
    fields: (input: AutomationInput, conditionKeys: readonly string[] = []) =>
      workflow(
        Effect.gen(function* () {
          const rows = yield* store.orm
            .select()
            .from(values)
            .where(
              inArray(values.scope, [
                "global",
                ...(input.type === "chat" &&
                input.broadcastId &&
                input.broadcastId === store.events.currentBroadcast() &&
                input.userId &&
                typeof input.fields.channel_id === "string" &&
                input.fields.channel_id
                  ? [automationValueScope(input, "stream_viewer")]
                  : []),
                ...(input.userId
                  ? [automationValueScope(input, "viewer")]
                  : []),
              ]),
            );
          return {
            ...(yield* readConditionFields(
              store.orm,
              conditionKeys.filter((key) => !key.startsWith("global.")),
              store.events.conditionFields(),
            )),
            ...Object.fromEntries([
              ...rows
                .filter(
                  (row) =>
                    !row.scope.startsWith("broadcast:") ||
                    input.broadcastId === store.events.currentBroadcast(),
                )
                .map(
                  (row) =>
                    [
                      `${row.scope.startsWith("broadcast:") ? "stream_viewer" : row.scope === "global" ? "global" : "viewer"}.${row.key}`,
                      row.value,
                    ] as const,
                ),
              ...[
                "temporary:global",
                ...(input.userId
                  ? [automationValueScope(input, "temporary_viewer")]
                  : []),
              ].flatMap((scope) =>
                Array.from(
                  temporary.get(scope) ?? [],
                  ([key, value]) =>
                    [
                      `${scope === "temporary:global" ? "temporary_global" : "temporary_viewer"}.${key}`,
                      structuredClone(value),
                    ] as const,
                ),
              ),
            ]),
          };
        }),
      ),
    compareAndSet: (
      scope: string,
      key: string,
      expectation: NonNullable<ValueStep["expectation"]>,
      value: AutomationValue,
      origin?: Origin,
      preflight: (result: Record<string, AutomationValue>) => void = () => {},
    ) => {
      let applied = false;
      let beforeExists = false;
      return withMutation(
        scope,
        key,
        (previous) => {
          const result = compareAutomationValue(previous, expectation, value);
          beforeExists = result.beforeExists;
          applied = result.applied;
          return applied ? result.after : previous;
        },
        (mutation) =>
          Effect.map(mutation, (mutationResult) => {
            const result = {
              ...mutationResult,
              applied,
              beforeExists,
              afterExists: applied || beforeExists,
            };
            preflight(result);
            return result;
          }),
        origin,
      );
    },
    update: (
      scope: string,
      key: string,
      operation: ValueStep["operation"],
      value: AutomationValue,
      origin?: Origin,
      preflight: (result: Record<string, AutomationValue>) => void = () => {},
    ) =>
      withMutation(
        scope,
        key,
        (previous) => nextAutomationValue(operation, value, previous),
        (mutation) =>
          Effect.map(mutation, (result) => {
            preflight(result);
            return result;
          }),
        origin,
      ),
  };
}
export type AutomationValues = ReturnType<typeof automationValues>;
