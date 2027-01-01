import { pruneAudience } from "./audience-query.ts";
import type { DataCommand } from "@stream3/contracts";
import { automationPoints } from "./points.ts";
import {
  assertWritable,
  expireCollections,
  modelFor,
  mutateCollection,
  queryCollection,
  rebuildCollection,
} from "./collection-index.ts";
import { collectionBatch } from "./collection-batch.ts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { communityResourceClaims } from "../community/resources-schema.ts";
import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import { and, asc, count, eq, gt, lte, sql } from "drizzle-orm";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  isAutomationValue,
  type AutomationRuntimeFields,
  type StorageOperation,
  type CommunityCollectionMigration,
  type CollectionModel,
} from "@stream3/contracts";
import type { EventResources } from "../event-resources.ts";
import {
  collections,
  collectionEntries as entries,
  scheduledJobs as jobs,
} from "./storage-schema.ts";
import { stageAutomationInputs } from "./event-intake.ts";

/** Live owns durable collections and job-to-intake delivery in its database. */
export function automationStorage(
  store: Pick<EventResources, "orm"> & {
    events: Pick<EventResources["events"], "conditionFields">;
  },
) {
  const points = automationPoints(store);
  type Operation =
    | StorageOperation
    | DataCommand<
        "collection-query" | "collection-transaction" | "collection-batch"
      >;
  const inTransaction = (
    db: EffectSQLiteNodeDatabase,
    operation: Operation,
  ): Workflow<AutomationRuntimeFields> =>
    workflow(
      Effect.gen(function* () {
        if (operation.type === "collection-query")
          return yield* queryCollection(db, operation);
        if (operation.type === "collection-batch")
          return yield* collectionBatch(db, operation);
        if (operation.type === "collection-transaction") {
          const {
            collection,
            namespace,
            appId,
            definition,
            reservation,
            job,
            changes,
          } = operation;
          const claim = yield* assertWritable(db, collection);
          const jobOwner = yield* db
            .select()
            .from(communityResourceClaims)
            .where(
              and(
                eq(communityResourceClaims.kind, "jobs"),
                eq(communityResourceClaims.namespace, namespace),
              ),
            )
            .get();
          if (
            !claim ||
            claim.appId !== appId ||
            !jobOwner ||
            jobOwner.appId !== appId ||
            jobOwner.status !== "active"
          )
            throw new RequestError(
              "Transaction requires the active app's collection and job namespace",
              403,
            );
          if (
            !(yield* db.get(
              sql`select 1 from automation_app_balances where app=${appId} and definition=${definition}`,
            ))
          )
            throw new RequestError(
              "Review this shared balance before reserving points.",
              403,
            );
          if (
            Object.keys(job.fields).length > 60 ||
            Buffer.byteLength(JSON.stringify(job.fields)) > 8192
          )
            throw new RequestError("Job fields exceed 8 KiB", 422);
          const receipt = yield* points.inTransaction(db, {
            type: "reserve",
            appId,
            definition,
            ...reservation,
          });
          if (receipt.status !== "reserved" || receipt.replayed)
            throw new RequestError(
              "Reservation declined or already used. Inspect the receipt.",
              409,
            );
          const scheduled = yield* inTransaction(db, {
            type: "job-schedule",
            namespace,
            intervalMs: 0,
            ...job,
          });
          // The deadline worker can observe this command only once all three writes commit.
          const result = yield* mutateCollection(db, collection, changes);
          return {
            ...result,
            points: receipt.points,
            amount: receipt.amount,
            jobRevision: scheduled.revision,
            dueAt: job.dueAt,
          } as AutomationRuntimeFields;
        }
        if (operation.type === "collection-get") {
          const entry = yield* db
            .select({
              key: entries.key,
              revision: entries.revision,
              value: entries.value,
            })
            .from(entries)
            .where(
              and(
                eq(entries.collection, operation.collection),
                eq(entries.key, operation.key),
              ),
            )
            .get();
          return { entry: entry ?? null } as AutomationRuntimeFields;
        }
        if (operation.type === "collection-list") {
          const rows = yield* db
            .select({
              key: entries.key,
              revision: entries.revision,
              value: entries.value,
            })
            .from(entries)
            .where(
              and(
                eq(entries.collection, operation.collection),
                gt(entries.key, operation.cursor),
              ),
            )
            .orderBy(asc(entries.key))
            .limit(operation.limit + 1);
          const page: typeof rows = [];
          for (const row of rows.slice(0, operation.limit)) {
            if (!isAutomationValue([...page, row])) break;
            page.push(row);
          }
          return {
            entries: page,
            nextCursor:
              rows.length > page.length && page.length
                ? page[page.length - 1].key
                : null,
          } as AutomationRuntimeFields;
        }
        if (operation.type === "collection-mutate")
          return yield* mutateCollection(
            db,
            operation.collection,
            operation.changes,
          );
        if (operation.type === "job-list") {
          const rows = yield* db
            .select({
              key: jobs.key,
              revision: jobs.revision,
              dueAt: jobs.dueAt,
              intervalMs: jobs.intervalMs,
              event: jobs.event,
              status: jobs.status,
            })
            .from(jobs)
            .where(
              and(
                eq(jobs.namespace, operation.namespace),
                gt(jobs.key, operation.cursor),
              ),
            )
            .orderBy(asc(jobs.key))
            .limit(operation.limit + 1);
          return {
            jobs: rows.slice(0, operation.limit),
            nextCursor:
              rows.length > operation.limit
                ? rows[operation.limit - 1].key
                : null,
          } as AutomationRuntimeFields;
        }
        if (operation.type === "job-schedule") {
          const claim = yield* db
            .select()
            .from(communityResourceClaims)
            .where(
              and(
                eq(communityResourceClaims.kind, "jobs"),
                eq(communityResourceClaims.namespace, operation.namespace),
              ),
            )
            .get();
          if (claim?.status === "retained")
            throw new RequestError(
              "Reinstall the owning community app before scheduling its jobs",
              409,
            );
        }
        const condition = and(
          eq(jobs.namespace, operation.namespace),
          eq(jobs.key, operation.key),
        );
        const previous = yield* db.select().from(jobs).where(condition).get();
        if ((previous?.revision ?? 0) !== operation.expectedRevision)
          throw new RequestError(
            "Scheduled job changed; reload before editing",
            409,
          );
        const revision = (previous?.revision ?? 0) + 1;
        if (operation.type === "job-cancel") {
          if (!previous)
            return {
              revision: 0,
              cancelled: false,
            } as AutomationRuntimeFields;
          yield* db
            .update(jobs)
            .set({ revision, status: "cancelled" })
            .where(condition);
          return {
            revision,
            cancelled: previous.status === "scheduled",
          } as AutomationRuntimeFields;
        }
        if (
          !previous &&
          ((yield* db.select({ n: count() }).from(jobs).get())?.n ?? 0) >= 1024
        )
          throw new RequestError(
            "Scheduled job capacity reached (1024); reuse a completed or cancelled key",
            409,
          );
        const row = {
          namespace: operation.namespace,
          key: operation.key,
          revision,
          dueAt: operation.dueAt,
          intervalMs: operation.intervalMs,
          event: operation.event,
          fields: operation.fields,
          status: "scheduled" as const,
        };
        yield* db
          .insert(jobs)
          .values(row)
          .onConflictDoUpdate({
            target: [jobs.namespace, jobs.key],
            set: row,
          });
        return { revision, dueAt: row.dueAt } as AutomationRuntimeFields;
      }),
    );
  const execute = (operation: Operation) =>
    workflow(store.orm.transaction((db) => inTransaction(db, operation)));
  const tick = (now: number): Workflow<number> =>
    workflow(
      store.orm.transaction((db) =>
        Effect.gen(function* () {
          yield* expireCollections(db, now);
          yield* pruneAudience(db, now);
          const due = yield* db
            .select()
            .from(jobs)
            .where(and(eq(jobs.status, "scheduled"), lte(jobs.dueAt, now)))
            .orderBy(asc(jobs.dueAt), asc(jobs.namespace), asc(jobs.key))
            .limit(20);
          for (const job of due) {
            // The durable intake entry and deadline advance commit together. Provider effects
            // execute later through ordinary run journals, never in this transaction.
            yield* stageAutomationInputs(
              store.orm,
              [
                {
                  id: `job:${createHash("sha256")
                    .update(
                      JSON.stringify([
                        job.namespace,
                        job.key,
                        job.revision,
                        job.dueAt,
                      ]),
                    )
                    .digest("hex")}`,
                  type: "event",
                  source: "core",
                  event: "custom",
                  userId: "",
                  fields: {
                    ...job.fields,
                    name: job.event,
                    job_namespace: job.namespace,
                    job_key: job.key,
                    job_due_at: job.dueAt,
                  },
                },
              ],
              store.events.conditionFields(),
            );
            const nextDue = job.intervalMs
              ? job.dueAt +
                (Math.floor((now - job.dueAt) / job.intervalMs) + 1) *
                  job.intervalMs
              : job.dueAt;
            if (!Number.isSafeInteger(nextDue))
              throw new RequestError(
                "Scheduled deadline exceeds supported range",
                409,
              );
            yield* db
              .update(jobs)
              .set({
                dueAt: nextDue,
                status: job.intervalMs ? "scheduled" : "completed",
              })
              .where(
                and(eq(jobs.namespace, job.namespace), eq(jobs.key, job.key)),
              );
          }
          return due.length;
        }),
      ),
    );
  return { execute, tick };
}

/** Compose inside the caller's Live transaction so settings version and data advance together. */
export function migrateCommunityCollections(
  db: EffectSQLiteNodeDatabase,
  appId: string,
  operations: readonly CommunityCollectionMigration[],
  targetModels?: readonly CollectionModel[],
): Workflow<void> {
  return workflow(
    Effect.gen(function* () {
      const touched = new Set<string>();
      for (const operation of operations) {
        const claim = yield* db
          .select()
          .from(communityResourceClaims)
          .where(
            and(
              eq(communityResourceClaims.kind, "collection"),
              eq(communityResourceClaims.namespace, operation.collection),
            ),
          )
          .get();
        if (!claim || claim.appId !== appId || claim.status !== "active")
          throw new RequestError(
            `Migration collection is not owned by this app: ${operation.collection}`,
            409,
          );
        const collection = yield* db
          .select()
          .from(collections)
          .where(eq(collections.name, operation.collection))
          .get();
        if (!collection) continue;
        const revision = collection.revision + 1;
        let cursor = "";
        let changed = false;
        while (true) {
          const page = yield* db
            .select()
            .from(entries)
            .where(
              and(
                eq(entries.collection, operation.collection),
                gt(entries.key, cursor),
              ),
            )
            .orderBy(asc(entries.key))
            .limit(100);
          if (!page.length) break;
          for (const entry of page) {
            const before = entry.value;
            if (!before || typeof before !== "object" || Array.isArray(before))
              throw new RequestError(
                `Collection migration requires object entries: ${operation.collection}/${entry.key}`,
                409,
              );
            const value = { ...before };
            if (operation.type === "collection-rename-field") {
              if (
                !Object.hasOwn(value, operation.from) ||
                operation.from === operation.to
              )
                continue;
              if (Object.hasOwn(value, operation.to))
                throw new RequestError(
                  `Collection migration would overwrite field: ${operation.to}`,
                  409,
                );
              value[operation.to] = value[operation.from];
              delete value[operation.from];
            } else {
              if (Object.hasOwn(value, operation.key)) continue;
              value[operation.key] = operation.value;
            }
            const bytes = new TextEncoder().encode(
              JSON.stringify(value),
            ).length;
            if (
              bytes > 2048 ||
              !isAutomationValue([{ key: entry.key, revision, value }])
            )
              throw new RequestError(
                "Migrated collection entry exceeds its value limits",
                409,
              );
            yield* db
              .update(entries)
              .set({ value, bytes, revision })
              .where(
                and(
                  eq(entries.collection, operation.collection),
                  eq(entries.key, entry.key),
                ),
              );
            changed = true;
          }
          cursor = page[page.length - 1].key;
        }
        if (changed) {
          touched.add(operation.collection);
          yield* db
            .update(collections)
            .set({ revision })
            .where(eq(collections.name, operation.collection));
        }
      }
      for (const name of touched) {
        const current = yield* modelFor(db, name);
        // The resource owner configures changed models at the end of this transaction.
        if (
          targetModels &&
          JSON.stringify(current) !==
            JSON.stringify(
              targetModels.find((m) => m.collection === name) ?? null,
            )
        )
          continue;
        yield* rebuildCollection(db, name, current, false);
      }
      const usage = yield* db
        .select({
          bytes: sql<number>`coalesce(sum(${entries.bytes}),0)`.mapWith(Number),
        })
        .from(entries)
        .get();
      if ((usage?.bytes ?? 0) > 256 * 1024 * 1024)
        throw new RequestError(
          "Migrated collections exceed total byte capacity (256 MiB)",
          409,
        );
    }),
  );
}
