import {
  deploymentContent,
  PublicationActivationSchema,
  PublicationReceiptSchema,
} from "@stream3/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { and, count, eq, sql } from "drizzle-orm";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createHash, randomUUID } from "node:crypto";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type {
  PublicationActivation,
  PublicationReceipt,
  PublicationDeployment,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";

export const publicationRequests = sqliteTable("publication_requests", {
  overlayId: text("overlay_id").primaryKey(),
  request: text({ mode: "json" }).$type<PublicationActivation>().notNull(),
  status: text({
    enum: ["pending", "active", "failed", "rejected", "released"],
  }).notNull(),
  receipt: text({ mode: "json" }).$type<PublicationReceipt>(),
  error: text(),
});
type PublicationRequestIdentity = {
  overlayId: string;
  request: PublicationActivation;
};
export type PublicationRequestState = PublicationRequestIdentity &
  (
    | { status: "active"; receipt: PublicationReceipt }
    | {
        status: "pending" | "released";
        previousReceipt: PublicationReceipt | null;
      }
    | {
        status: "failed" | "rejected";
        previousReceipt: PublicationReceipt | null;
        error: string;
      }
  );
/** One admission rule for both a publish no-op check and durable preparation. */
export function requireReplaceablePublication(
  current: PublicationRequestState | undefined,
): void {
  if (!current) return;
  switch (current.status) {
    case "active":
    case "rejected":
    case "released":
      return;
    case "pending":
    case "failed":
      throw new RequestError(
        "Resolve the outstanding publication before publishing again",
        409,
      );
  }
}

const matchesReceipt = (
  request: PublicationActivation,
  receipt: PublicationReceipt,
) =>
  request.overlayId === receipt.overlayId &&
  request.operationId === receipt.operationId &&
  receipt.generation === request.expectedGeneration + 1 &&
  receipt.contentHash ===
    createHash("sha256").update(deploymentContent(request)).digest("hex");

/** Convert the storage envelope into a lifecycle state once at the read boundary.
 * Pending and failed rows retain a previous acknowledgement, never a receipt for
 * their current request. */
export function decodePublicationRequest(
  row: typeof publicationRequests.$inferSelect,
): PublicationRequestState {
  const request = Schema.decodeUnknownSync(PublicationActivationSchema)(
    row.request,
  );
  const receipt =
    row.receipt === null
      ? null
      : Schema.decodeUnknownSync(PublicationReceiptSchema)(row.receipt);
  if (
    request.overlayId !== row.overlayId ||
    (request.publication && request.publication.overlay.id !== row.overlayId)
  )
    throw new Error("Stored publication identity is inconsistent");
  const identity = { overlayId: row.overlayId, request };
  switch (row.status) {
    case "active":
      if (!receipt || !matchesReceipt(request, receipt) || row.error !== null)
        throw new Error("Stored publication acknowledgement is inconsistent");
      return { ...identity, status: "active", receipt };
    case "pending":
    case "released":
    case "failed":
    case "rejected": {
      if (
        receipt
          ? receipt.overlayId !== row.overlayId ||
            receipt.generation !== request.expectedGeneration
          : request.expectedGeneration !== 0
      )
        throw new Error("Stored publication generation is inconsistent");
      if (row.status === "pending" || row.status === "released") {
        if (row.error !== null)
          throw new Error("Pending publication contains a failure");
        return { ...identity, status: row.status, previousReceipt: receipt };
      }
      if (!row.error)
        throw new Error("Failed publication is missing its error");
      return {
        ...identity,
        status: row.status,
        previousReceipt: receipt,
        error: row.error,
      };
    }
    default:
      throw new Error("Unknown stored publication status");
  }
}
export const initializePublicationRequests = (db: EffectSQLiteNodeDatabase) =>
  db.run(
    sql`CREATE TABLE IF NOT EXISTS publication_requests(overlay_id TEXT PRIMARY KEY,request TEXT NOT NULL,status TEXT NOT NULL,receipt TEXT,error TEXT)`,
  );

/** Studio-owned durable handoff. prepare belongs inside the document publication
 * transaction; acknowledgement cannot mutate the document or publish a draft. */
export function publicationRequestsRepository(db: EffectSQLiteNodeDatabase) {
  const current = (overlayId: string) =>
    db
      .select()
      .from(publicationRequests)
      .where(eq(publicationRequests.overlayId, overlayId))
      .get()
      .pipe(
        Effect.map((row) => (row ? decodePublicationRequest(row) : undefined)),
        workflow,
      );
  const prepare = Effect.fn(function* (
    overlayId: string,
    publication: PublicationActivation["publication"],
  ) {
    const previous = yield* current(overlayId);
    requireReplaceablePublication(previous);
    const [pending] = yield* db
      .select({ n: count() })
      .from(publicationRequests)
      .where(eq(publicationRequests.status, "pending"));
    if (pending.n >= 128)
      return yield* Effect.fail(
        new RequestError("Publication transfer capacity reached", 429),
      );
    const previousReceipt =
      previous?.status === "active"
        ? previous.receipt
        : (previous?.previousReceipt ?? null);
    const request: PublicationActivation = {
      operationId: randomUUID(),
      overlayId,
      expectedGeneration: previousReceipt?.generation ?? 0,
      ...(previous && previous.status !== "active"
        ? { replacesOperationId: previous.request.operationId }
        : {}),
      publication,
    };
    yield* db
      .insert(publicationRequests)
      .values({
        overlayId,
        request,
        status: "pending",
        receipt: previousReceipt,
        error: null,
      })
      .onConflictDoUpdate({
        target: publicationRequests.overlayId,
        set: { request, status: "pending", error: null },
      });
    return request;
  }, workflow);
  const acknowledge = (receipt: PublicationReceipt) =>
    workflow(
      db.transaction(() =>
        Effect.gen(function* () {
          const row = yield* current(receipt.overlayId);
          if (!row || !matchesReceipt(row.request, receipt))
            return yield* Effect.fail(
              new RequestError(
                "Publication receipt does not match its request",
                409,
              ),
            );
          yield* db
            .update(publicationRequests)
            .set({ status: "active", receipt, error: null })
            .where(eq(publicationRequests.overlayId, receipt.overlayId));
        }),
      ),
    );
  const failed = (
    request: PublicationActivation,
    message: string,
    replaceable = false,
  ) =>
    workflow(
      db
        .update(publicationRequests)
        .set({
          status: replaceable ? "rejected" : "failed",
          error: message.slice(0, 2000),
        })
        .where(
          and(
            eq(publicationRequests.overlayId, request.overlayId),
            sql`json_extract(${publicationRequests.request}, '$.operationId') = ${request.operationId}`,
            eq(publicationRequests.status, "pending"),
            sql`coalesce(json_extract(${publicationRequests.request}, '$.preparationAttempt'), 0) = ${request.preparationAttempt ?? 0}`,
          ),
        ),
    );
  return {
    current,
    status: (overlayId: string) =>
      current(overlayId).pipe(
        Effect.map((row): PublicationDeployment => {
          if (!row) return { status: "none" };
          const deployment = {
            operationId: row.request.operationId,
            version: row.request.publication?.version ?? null,
          };
          switch (row.status) {
            case "pending":
            case "released":
              return { status: row.status, ...deployment };
            case "failed":
            case "rejected":
              return {
                status: row.status,
                ...deployment,
                error: row.error,
              };
            case "active":
              return {
                status: "active",
                ...deployment,
                generation: row.receipt.generation,
              };
          }
        }),
      ),
    prepare,
    acknowledge,
    failed,
    release: (request: PublicationActivation) =>
      workflow(
        db
          .update(publicationRequests)
          .set({
            status: "released",
            error: null,
          })
          .where(
            and(
              eq(publicationRequests.overlayId, request.overlayId),
              eq(publicationRequests.status, "failed"),
              sql`json_extract(${publicationRequests.request}, '$.operationId') = ${request.operationId}`,
              sql`coalesce(json_extract(${publicationRequests.request}, '$.preparationAttempt'), 0) = ${request.preparationAttempt ?? 0}`,
            ),
          ),
      ),
    pending: () =>
      db
        .select()
        .from(publicationRequests)
        .where(eq(publicationRequests.status, "pending"))
        .pipe(
          Effect.map((rows) =>
            rows.map((row) => decodePublicationRequest(row).request),
          ),
          workflow,
        ),
  };
}
