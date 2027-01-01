import { and, asc, eq, isNull, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import {
  managedAuthority,
  makeManagedWorker,
  type WorkOrigin,
  type WorkApproval,
} from "./managed-work.ts";
import {
  workflow,
  type DatabaseConnection,
  type ProjectionDraft,
  type Workflow,
} from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  viewerPopulation,
  type AutomationInput,
  type DataCommand,
} from "@stream3/contracts";
import { viewerBatch } from "./collection-batch.ts";
import { dataJobs as jobs, viewerWork as work } from "./plugin-data-schema.ts";
import type { AutomationValues } from "./values.ts";

type Plan = DataCommand<"viewer-batch">;
export type ViewerTask = {
  automationId: string;
  approval: WorkApproval;
  operation: Plan;
  chain: AutomationInput["valueTriggerChain"];
};

export function viewerWorkflows(
  db: DatabaseConnection["Service"],
  values: AutomationValues,
  readRun: (id: string) => Workflow<WorkOrigin | undefined>,
  wake: () => void,
  assertReady?: (ids: readonly string[]) => Workflow<void>,
) {
  // A temporary task never stores its value, request or grant inputs in SQLite.
  // Its durable ticket turns into a visible cancellation after session loss.
  const transient = new Map<number, ViewerTask>();
  const { approve, authorize } = managedAuthority(db, readRun, assertReady);
  const notify = db.$client.afterCommit(Effect.sync(wake));
  const retire = (ticket: number, project: ProjectionDraft["project"]) =>
    project(() => {
      transient.delete(ticket);
    });
  const submit = (
    operation: Plan,
    input: AutomationInput,
    automationId: string,
    parentId?: string,
  ) => {
    const enroll = (project: ProjectionDraft["project"]) =>
      workflow(
        Effect.gen(function* () {
          const approval = yield* approve(automationId, parentId);
          const task: ViewerTask = {
            automationId,
            approval,
            operation,
            chain: input.valueTriggerChain,
          };
          const temporary = viewerPopulation(operation.population).temporary;
          const [row] = yield* db
            .insert(work)
            .values({
              collection: operation.collection,
              jobId: operation.jobId,
              task: temporary ? null : task,
              turn: sql`(select coalesce(max(turn),0)+1 from automation_viewer_work)`,
            })
            .returning({ ticket: work.ticket });
          if (temporary)
            yield* project(() => {
              transient.set(row.ticket, task);
            });
          yield* notify;
        }),
      );
    return viewerBatch(db, values, operation, input, automationId, {
      type: "submit",
      enroll,
      retire: (ticket, project) =>
        retire(ticket, project).pipe(
          Effect.andThen(operation.command === "cancel" ? notify : Effect.void),
        ),
    });
  };
  const next = values.viewerTransaction(() =>
    Effect.gen(function* () {
      const row = yield* db
        .select({
          ticket: work.ticket,
          task: work.task,
          revision: jobs.revision,
          collection: work.collection,
          jobId: work.jobId,
        })
        .from(work)
        .innerJoin(
          jobs,
          and(eq(jobs.collection, work.collection), eq(jobs.jobId, work.jobId)),
        )
        .where(isNull(work.failure))
        .orderBy(asc(work.turn), asc(work.ticket))
        .limit(1)
        .get();
      if (!row) return;
      return { ...row, task: row.task ?? transient.get(row.ticket) };
    }),
  );
  const process = workflow(
    Effect.gen(function* () {
      const row = yield* next;
      if (!row) return false;
      const { task } = row;
      const page = task
        ? viewerBatch(
            db,
            values,
            {
              ...task.operation,
              command: "advance",
              expectedRevision: row.revision,
            },
            { valueTriggerChain: task.chain },
            task.automationId,
            {
              type: "page",
              ticket: row.ticket,
              retire,
              authorize: () => authorize(task.approval),
            },
          )
        : Effect.fail(
            new RequestError(
              "Temporary viewer job expired when Live restarted. Discard and start again.",
              409,
            ),
          );
      yield* page.pipe(
        Effect.catch((error) =>
          workflow(
            values.viewerTransaction(({ project }) =>
              Effect.gen(function* () {
                // A cancel, discard and new submission under the same name must
                // never receive an earlier worker's failure.
                const [current] = yield* db
                  .update(work)
                  .set({
                    task: null,
                    failure:
                      error._tag === "RequestError"
                        ? error.message.slice(0, 256)
                        : "Viewer page failed to commit. Inspect progress before resuming.",
                  })
                  .where(eq(work.ticket, row.ticket))
                  .returning({ ticket: work.ticket });
                if (current)
                  yield* db
                    .update(jobs)
                    .set({ status: "cancelled", revision: row.revision + 1 })
                    .where(
                      and(
                        eq(jobs.collection, row.collection),
                        eq(jobs.jobId, row.jobId),
                        eq(jobs.revision, row.revision),
                      ),
                    );
                yield* retire(row.ticket, project);
              }),
            ),
          ),
        ),
      );
      return true;
    }),
  );
  return { submit, process };
}

// A sliding wakeup only signals that work may exist. The durable queue owns
// ordering. Release the write lock between pages and share turns across jobs.
export const makeViewerWorker = Effect.fn(function* (
  db: DatabaseConnection["Service"],
  values: AutomationValues,
  readRun: (id: string) => Workflow<WorkOrigin | undefined>,
  failure: (message: string) => void,
  assertReady?: (ids: readonly string[]) => Workflow<void>,
) {
  const owner = yield* makeManagedWorker(
    (wake) => viewerWorkflows(db, values, readRun, wake, assertReady),
    failure,
  );
  return owner.submit;
});
