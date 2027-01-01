import { forkLiveConsumer } from "../activation.ts";
import { canRunManuallyWithoutArguments } from "@stream3/contracts";
import { randomUUID } from "node:crypto";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { eq } from "drizzle-orm";
import { communityExtensions as records } from "./extensions-schema.ts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type {
  CommunityExtensionState,
  AutomationSaved,
} from "@stream3/contracts";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { EffectApiHandlersFor } from "../api-router.ts";
import {
  activeRunStatuses,
  type AutomationRunStore,
} from "../automation/run-store.ts";

type Runs = Pick<AutomationRunStore, "status"> & {
  admit: (
    actionId: string,
    requestId: string,
  ) => Workflow<{ runId: string | null }>;
  cancelInTransaction: (id: string) => Workflow<{ ok: true }>;
};
const active = (status: string | undefined) =>
  activeRunStatuses.some((value) => value === status);

/** Live-scoped supervisor; run ownership survives cancellation and diagnostic history pruning. */
export const makeCommunityExtensions = Effect.fn(function* (
  db: EffectSQLiteNodeDatabase,
  readAction: (id: string) => Workflow<AutomationSaved | undefined>,
  runs: Runs,
  assertReady?: (actionIds: readonly string[]) => Workflow<void>,
) {
  const lock = yield* Semaphore.make(1);
  const key = (appId: string, id: string) => JSON.stringify([appId, id]);
  const read = (appId: string, id: string) =>
    db
      .select()
      .from(records)
      .where(eq(records.key, key(appId, id)))
      .get()
      .pipe(Effect.map((row) => row?.json));
  const save = (state: CommunityExtensionState) =>
    db
      .insert(records)
      .values({
        key: key(state.appId, state.definition.id),
        appId: state.appId,
        json: state,
      })
      .onConflictDoUpdate({ target: records.key, set: { json: state } })
      .run();
  const transition = <A>(body: () => Workflow<A>): Workflow<A> =>
    workflow(lock.withPermit(db.transaction(body)));
  const action = (state: CommunityExtensionState) =>
    workflow(
      Effect.gen(function* () {
        const current = yield* readAction(state.definition.actionId);
        if (assertReady) yield* assertReady([state.definition.actionId]);
        if (
          !current?.enabled ||
          !canRunManuallyWithoutArguments(current.definition) ||
          !current.definition.steps.length ||
          current.definition.steps.some((step) => step.type !== "script")
        )
          throw new RequestError(
            "Deploy and enable a manual script-only action before starting this extension.",
            409,
          );
        return current;
      }),
    );
  const disable = (
    state: CommunityExtensionState,
  ): Workflow<CommunityExtensionState> =>
    workflow(
      Effect.gen(function* () {
        const next: CommunityExtensionState = {
          appId: state.appId,
          definition: state.definition,
          revision: state.revision + 1,
          status: "disabled",
          dueAt: 0,
          runId: null,
        };
        yield* save(next);
        return next;
      }),
    );
  const stop = (
    state: CommunityExtensionState,
  ): Workflow<CommunityExtensionState> =>
    workflow(
      Effect.gen(function* () {
        if (!state.runId || !active(yield* runs.status(state.runId)))
          return yield* disable(state);
        if (state.status === "stopping") return state;
        yield* runs.cancelInTransaction(state.runId);
        if (!active(yield* runs.status(state.runId)))
          return yield* disable(state);
        const next: CommunityExtensionState = {
          appId: state.appId,
          definition: state.definition,
          revision: state.revision + 1,
          status: "stopping",
          dueAt: 0,
          runId: state.runId,
        };
        yield* save(next);
        return next;
      }),
    );
  const tick = transition(() =>
    workflow(
      Effect.gen(function* () {
        for (const { json: state } of yield* db.select().from(records)) {
          if (state.status !== "running" && state.status !== "stopping")
            continue;
          yield* workflow(
            db.transaction(() =>
              Effect.gen(function* () {
                if (state.status === "stopping") {
                  if (!active(yield* runs.status(state.runId)))
                    yield* disable(state);
                  return;
                }
                if (state.runId) {
                  const status = yield* runs.status(state.runId);
                  if (active(status)) return;
                  if (status !== "completed")
                    throw new RequestError(
                      status
                        ? `Extension tick ${status}. Inspect its run before restarting.`
                        : "Extension outcome is no longer retained. Inspect before explicitly restarting or stopping.",
                      409,
                    );
                  yield* save({
                    ...state,
                    revision: state.revision + 1,
                    runId: null,
                    dueAt: Date.now() + state.definition.intervalMs,
                  });
                  return;
                }
                if (state.dueAt > Date.now()) return;
                const current = yield* action(state);
                const admitted = yield* runs.admit(
                  current.definition.id,
                  randomUUID(),
                );
                if (!admitted.runId)
                  throw new RequestError(
                    "Extension action did not admit a run.",
                    409,
                  );
                yield* save({
                  ...state,
                  revision: state.revision + 1,
                  runId: admitted.runId,
                });
              }),
            ),
          ).pipe(
            Effect.catch((error) => {
              // A failed observation must not turn an outstanding stop into permission to restart.
              if (state.status === "stopping") return Effect.void;
              return save({
                ...state,
                revision: state.revision + 1,
                status: "failed",
                error: error.message.slice(0, 1000),
              });
            }),
          );
        }
      }),
    ),
  );
  yield* Effect.forever(Effect.sleep(1000).pipe(Effect.andThen(tick))).pipe(
    forkLiveConsumer("Community extension scheduler"),
  );
  const assertStopped = (state: CommunityExtensionState) =>
    workflow(
      Effect.gen(function* () {
        if (
          state.status === "running" ||
          state.status === "stopping" ||
          (state.runId && active(yield* runs.status(state.runId)))
        )
          throw new RequestError(
            "Stop extensions and wait for their runs to finish before updating or removing them.",
            409,
          );
      }),
    );
  const handlers: EffectApiHandlersFor<"/api/community-extensions/"> = {
    "/api/community-extensions/list": () =>
      workflow(
        db
          .select()
          .from(records)
          .pipe(
            Effect.map((rows) => ({ extensions: rows.map((row) => row.json) })),
          ),
      ),
    "/api/community-extensions/configure": ({ appId, extensions }) =>
      transition(() =>
        workflow(
          Effect.gen(function* () {
            const existing = yield* db.select().from(records);
            if (
              existing.filter((row) => row.appId !== appId).length +
                extensions.length >
              32
            )
              throw new RequestError(
                "Extension capacity reached (32 per host).",
                409,
              );
            for (const row of existing.filter((row) => row.appId === appId)) {
              const replacement = extensions.find(
                (item) => item.id === row.json.definition.id,
              );
              if (
                JSON.stringify(replacement) ===
                JSON.stringify(row.json.definition)
              )
                continue;
              yield* assertStopped(row.json);
              yield* db.delete(records).where(eq(records.key, row.key));
            }
            for (const definition of extensions) {
              if (yield* read(appId, definition.id)) continue;
              yield* save({
                appId,
                definition,
                revision: 1,
                status: "disabled",
                dueAt: 0,
                runId: null,
              });
            }
            return { ok: true as const };
          }),
        ),
      ),
    "/api/community-extensions/control": ({
      appId,
      id,
      expectedRevision,
      command,
    }) =>
      transition(() =>
        workflow(
          Effect.gen(function* () {
            const state = yield* read(appId, id);
            if (!state) throw new RequestError("Extension not found", 404);
            if (state.revision !== expectedRevision)
              throw new RequestError(
                "Extension changed. Refresh and retry.",
                409,
              );
            if (command === "stop") return yield* stop(state);
            if (state.status === "stopping")
              throw new RequestError(
                "Wait for the outstanding extension run to stop before restarting.",
                409,
              );
            if (state.status === "running") return state;
            if (state.runId && active(yield* runs.status(state.runId)))
              throw new RequestError(
                "Stop the outstanding tick before restarting.",
                409,
              );
            yield* action(state);
            const next: CommunityExtensionState = {
              appId,
              definition: state.definition,
              revision: state.revision + 1,
              status: "running",
              dueAt: Date.now(),
              runId: null,
            };
            yield* save(next);
            return next;
          }),
        ),
      ),
    "/api/community-extensions/remove": ({ appId }) =>
      transition(() =>
        workflow(
          Effect.gen(function* () {
            for (const row of yield* db
              .select()
              .from(records)
              .where(eq(records.appId, appId)))
              yield* assertStopped(row.json);
            yield* db.delete(records).where(eq(records.appId, appId));
            return { ok: true as const };
          }),
        ),
      ),
  };
  return { handlers, tick };
});
