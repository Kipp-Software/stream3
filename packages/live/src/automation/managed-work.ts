import { forkDurableConsumer } from "../activation.ts";
import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { AutomationRun } from "@stream3/contracts";
import { authorizeDeveloperOperation } from "../developer/operation-authorization.ts";
import { readAutomationCatalog } from "./catalog-reader.ts";

export type WorkApproval =
  | { type: "action"; actions: { id: string; revision: number }[] }
  | {
      type: "developer";
      grant: NonNullable<AutomationRun["developerOperation"]>;
    };
export type WorkOrigin = Pick<
  AutomationRun,
  | "automationId"
  | "revision"
  | "developerOperation"
  | "cancelRequested"
  | "dryRun"
  | "status"
  | "sources"
>;

export function managedAuthority(
  db: Db,
  readRun: (id: string) => Workflow<WorkOrigin | undefined>,
  assertReady?: (ids: readonly string[]) => Workflow<void>,
) {
  const unavailable = () =>
    new RequestError(
      "Managed job source changed or was disabled. Review the selection.",
      409,
    );
  const authorize = (approval: WorkApproval) =>
    workflow(
      Effect.gen(function* () {
        if (approval.type === "developer")
          return yield* authorizeDeveloperOperation(db, approval.grant);
        const catalog = yield* readAutomationCatalog(db);
        for (const source of approval.actions) {
          const item = catalog.items.find((a) => a.definition.id === source.id);
          if (!item?.enabled || item.revision !== source.revision)
            throw unavailable();
        }
        if (assertReady) yield* assertReady(approval.actions.map((a) => a.id));
      }),
    );
  const approvalFor = (run: WorkOrigin): Workflow<WorkApproval> =>
    workflow(
      Effect.gen(function* () {
        if (run.developerOperation)
          return { type: "developer", grant: run.developerOperation } as const;
        const sources = new Set([
          run.automationId,
          ...(run.sources ?? []).map((source) => source.automationId),
        ]);
        const { items } = yield* readAutomationCatalog(db);
        const actions = items
          .filter((a) => sources.has(a.definition.id))
          .map((a) => ({ id: a.definition.id, revision: a.revision }));
        if (
          actions.length !== sources.size ||
          !actions.some(
            (a) => a.id === run.automationId && a.revision === run.revision,
          )
        )
          throw unavailable();
        return { type: "action", actions } as const;
      }),
    );

  const approve = (automationId: string, parentId?: string) =>
    workflow(
      Effect.gen(function* () {
        const run = parentId ? yield* readRun(parentId) : undefined;
        if (
          !run ||
          run.status !== "running" ||
          run.cancelRequested ||
          run.dryRun ||
          run.automationId !== automationId
        )
          throw unavailable();
        const approval = yield* approvalFor(run);
        yield* authorize(approval);

        return approval;
      }),
    );
  return { approve, authorize };
}

// The signal may coalesce. The durable queue owns ordering and progress.
export const makeManagedWorker = Effect.fn(function* <
  Owner extends { process: Workflow<boolean> },
>(create: (wake: () => void) => Owner, failure: (message: string) => void) {
  const signal = yield* Queue.sliding<void>(1);
  const wake = () => {
    Queue.offerUnsafe(signal, undefined);
  };
  const owner = create(wake);
  yield* forkDurableConsumer("Managed job", signal, owner.process, failure);
  return owner;
});
