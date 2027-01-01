import { publishMetricThresholds } from "@stream3/live/alert-thresholds";
import { publishWidgets } from "@stream3/live/overlay-widgets";
import { alertQueue } from "@stream3/live/alert-queue";
import * as Effect from "effect/Effect";
import { count, eq, ne } from "drizzle-orm";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  overlayAssetIds,
  overlayHasObsSources,
  overlayComponentAssets,
  validateOverlay,
  publicationGoalProblem,
  publicationLimits,
  deploymentContent,
  type Asset,
  type PluginAsset,
  type PublicationActivation,
  type PublicationReceipt,
  type Overlay,
} from "@stream3/contracts";
import { DatabaseConnection } from "@stream3/workflows/database";
import { projectionWriter, workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  liveAssets,
  livePublications,
  publicationReceipts,
  publicationPreparations,
} from "./persistence.ts";

export const publishedOverlays = (db: DatabaseConnection["Service"]) => () =>
  db
    .select()
    .from(livePublications)
    .pipe(
      Effect.map((rows) =>
        rows.flatMap((row) =>
          row.publication ? [row.publication.overlay] : [],
        ),
      ),
      workflow,
    );

/** Immutable local blobs are installed before activation; SQL owns visibility. */
export const makePublications = Effect.fn(function* (
  directory: string,
  readCommunityAsset: (
    hash: string,
  ) => Workflow<{ asset: PluginAsset; bytes: Uint8Array }>,
  assertReady?: (overlay: Overlay) => Workflow<void>,
) {
  const db = yield* DatabaseConnection;
  const writer = projectionWriter(db, "Live publication");
  const list = publishedOverlays(db);
  const playback = alertQueue(db, list);
  const reusedOperation = () =>
    new RequestError(
      "Publication operation was reused with different content",
      409,
    );
  const receipt = (operationId: string, contentHash?: string) =>
    db
      .select()
      .from(publicationReceipts)
      .where(eq(publicationReceipts.operationId, operationId))
      .get()
      .pipe(
        Effect.map((row) => {
          if (
            row &&
            contentHash !== undefined &&
            row.contentHash !== contentHash
          )
            throw reusedOperation();
          return row?.receipt;
        }),
        workflow,
      );
  const current = (overlayId: string) =>
    db
      .select()
      .from(livePublications)
      .where(eq(livePublications.overlayId, overlayId))
      .get()
      .pipe(workflow);
  const expectedPublication = Effect.fn(function* (
    input: PublicationActivation,
  ) {
    const row = yield* current(input.overlayId);
    if ((row?.generation ?? 0) !== input.expectedGeneration)
      return yield* Effect.fail(
        new RequestError(
          "Live publication changed. Refresh before publishing",
          409,
        ),
      );
    return row;
  });
  const checkCapacity = Effect.fn(function* (replacing?: string) {
    const [total] = yield* db
      .select({ n: count() })
      .from(publicationReceipts)
      .where(
        replacing === undefined
          ? undefined
          : ne(publicationReceipts.operationId, replacing),
      );
    if (total.n >= publicationLimits.overlays)
      return yield* Effect.fail(
        new RequestError("Live overlay capacity reached", 409),
      );
  });
  const preparation = (overlayId: string) =>
    db
      .select()
      .from(publicationPreparations)
      .where(eq(publicationPreparations.overlayId, overlayId))
      .get();
  const outstandingPreparation = Effect.fn(function* (
    input: PublicationActivation,
    contentHash: string,
  ) {
    const reserved = yield* db
      .select()
      .from(publicationPreparations)
      .where(eq(publicationPreparations.operationId, input.operationId))
      .get();
    if (reserved && reserved.contentHash !== contentHash)
      return yield* Effect.fail(reusedOperation());
    return reserved ?? (yield* preparation(input.overlayId));
  });
  const reserve = Effect.fn(function* (
    input: PublicationActivation,
    contentHash: string,
    outstanding: typeof publicationPreparations.$inferSelect | undefined,
    status: "inspecting" | "started" | "released",
  ) {
    if (!outstanding) {
      const [pending] = yield* db
        .select({ n: count() })
        .from(publicationPreparations);
      if (pending.n >= publicationLimits.overlays)
        return yield* Effect.fail(
          new RequestError("Source publication capacity reached", 409),
        );
    }
    const values = {
      operationId: input.operationId,
      contentHash,
      attempt: input.preparationAttempt ?? 0,
      outcome: { status },
    };
    yield* db
      .insert(publicationPreparations)
      .values({ overlayId: input.overlayId, ...values })
      .onConflictDoUpdate({
        target: publicationPreparations.overlayId,
        set: values,
      });
  });
  const checkedAsset = Effect.fn(function* (asset: Asset) {
    const existing = yield* db
      .select()
      .from(liveAssets)
      .where(eq(liveAssets.id, asset.id))
      .get();
    if (
      existing &&
      (existing.hash !== asset.hash ||
        existing.metadata.overlayId !== asset.overlayId)
    )
      return yield* Effect.fail(
        new RequestError("Published asset identity cannot be reassigned", 409),
      );
    return existing;
  });
  const activate = (
    input: PublicationActivation,
    publishSources?: (
      beforeMutation: Effect.Effect<void, RequestError>,
      overlay: Overlay,
    ) => Effect.Effect<void, RequestError>,
    output?: {
      references: Workflow<{ sources: readonly string[] }>;
      project: () => void;
      notify: () => void;
    },
  ) => {
    const activateLocked = Effect.fn(function* (
      commit: typeof writer.transaction,
    ) {
      const serialized = deploymentContent(input);
      if (Buffer.byteLength(serialized) > publicationLimits.manifestBytes)
        return yield* Effect.fail(
          new RequestError("Publication manifest is too large", 413),
        );
      const contentHash = createHash("sha256").update(serialized).digest("hex");
      const previous = yield* receipt(input.operationId, contentHash);
      if (previous) return previous;
      const observed = yield* expectedPublication(input);
      const prior = observed?.publication?.overlay;
      const next = input.publication?.overlay;
      if (prior && !next && output) {
        const { sources } = yield* output.references;
        if (sources.length)
          return yield* Effect.fail(
            new RequestError(
              `Remove these sources first: ${sources.join(", ")}. Archive instead to keep them live.`,
              409,
            ),
          );
      }
      const prepare =
        publishSources &&
        next &&
        (overlayHasObsSources(next) || (prior && overlayHasObsSources(prior)))
          ? (beforeMutation: Effect.Effect<void, RequestError>) =>
              publishSources(beforeMutation, next)
          : undefined;
      if (input.publication) {
        const { overlay, assets } = input.publication;
        yield* Effect.try({
          try: () => {
            const issue = publicationGoalProblem(validateOverlay(overlay));
            if (issue) throw new Error(`${issue.name}: ${issue.message}`);
          },
          catch: (error) =>
            new RequestError(
              error instanceof Error ? error.message : "Invalid publication",
            ),
        });
        if (overlay.id !== input.overlayId)
          return yield* Effect.fail(
            new RequestError("Publication belongs to another overlay", 409),
          );
        const componentAssets = yield* Effect.try({
          try: () => overlayComponentAssets(overlay),
          catch: () =>
            new RequestError("Invalid component media manifest", 422),
        });
        for (const asset of componentAssets.values()) {
          const stored = yield* readCommunityAsset(asset.hash);
          if (
            stored.asset.mime !== asset.mime ||
            stored.asset.bytes !== asset.bytes
          )
            throw new RequestError("Community asset metadata mismatch", 409);
        }
        const required = new Set(overlayAssetIds(overlay));
        if (
          assets.length !== required.size ||
          new Set(assets.map((asset) => asset.id)).size !== assets.length
        )
          return yield* Effect.fail(
            new RequestError(
              "Publication assets must exactly match its references",
              409,
            ),
          );
        for (const asset of assets) {
          if (
            !required.has(asset.id) ||
            asset.overlayId !== input.overlayId ||
            !/^[a-f0-9]{64}$/.test(asset.hash) ||
            !Number.isSafeInteger(asset.bytes) ||
            asset.bytes < 1 ||
            asset.bytes > publicationLimits.assetBytes
          )
            return yield* Effect.fail(
              new RequestError("Invalid publication asset", 409),
            );
          const bytes = yield* Effect.tryPromise({
            try: (signal) =>
              readFile(join(directory, "assets", asset.hash), { signal }),
            catch: (error) =>
              (error as NodeJS.ErrnoException).code === "ENOENT"
                ? new RequestError("Publication asset is missing", 409)
                : new RequestError("Live asset storage is unavailable", 503),
          });
          if (
            bytes.length !== asset.bytes ||
            createHash("sha256").update(bytes).digest("hex") !== asset.hash
          )
            return yield* Effect.fail(
              new RequestError(
                "Publication asset is incomplete or damaged",
                409,
              ),
            );
        }
      }
      // Deterministic rejection must precede external preparation. Recheck at commit.
      for (const asset of input.publication?.assets ?? [])
        yield* checkedAsset(asset);
      yield* checkCapacity(observed?.operationId);
      const outstanding = yield* outstandingPreparation(input, contentHash);
      const uncertain =
        outstanding &&
        (outstanding.outcome.status === "started" ||
          outstanding.outcome.status === "failed");
      const sameOperation = outstanding?.operationId === input.operationId;
      if (outstanding && !sameOperation && uncertain)
        return yield* Effect.fail(
          new RequestError(
            "Resolve the outstanding Source publication before publishing different content",
            409,
          ),
        );
      if (
        outstanding &&
        !sameOperation &&
        input.replacesOperationId !== outstanding.operationId
      )
        return yield* Effect.fail(
          new RequestError(
            "The publication being replaced changed. Refresh before publishing corrected content",
            409,
          ),
        );
      if (sameOperation && outstanding.outcome.status === "released")
        return yield* Effect.fail(
          new RequestError(
            "This publication was released. Publish the corrected draft.",
            422,
          ),
        );
      if (
        sameOperation &&
        (input.preparationAttempt ?? 0) <= outstanding.attempt
      )
        return yield* Effect.fail(
          new RequestError(
            uncertain
              ? "Source publication outcome is unconfirmed. Check the production engine, then explicitly retry publication or use a corrected draft."
              : "Publication was rejected before the engine changed. Correct the draft and publish again, or explicitly retry the original publication.",
            uncertain ? 409 : 422,
          ),
        );
      if (uncertain && !prepare)
        return yield* Effect.fail(
          new RequestError(
            "Source preparation is required to retry this publication",
            409,
          ),
        );
      const setup =
        input.publication && assertReady
          ? assertReady(input.publication.overlay).pipe(
              Effect.mapError((error) =>
                error instanceof RequestError
                  ? error
                  : new RequestError(error.message, 503),
              ),
            )
          : Effect.void;
      if (prepare) {
        // Inspection is read-only. Persist the mutation boundary before the adapter's
        // first write; a retry of an uncertain attempt must never downgrade its outcome.
        yield* commit(() =>
          reserve(
            input,
            contentHash,
            outstanding,
            uncertain ? "started" : "inspecting",
          ),
        );
        const beforeMutation = db
          .update(publicationPreparations)
          .set({ outcome: { status: "started" } })
          .where(eq(publicationPreparations.overlayId, input.overlayId))
          .pipe(
            Effect.asVoid,
            workflow,
            Effect.mapError((error) => new RequestError(error.message, 503)),
          );
        yield* setup.pipe(
          Effect.andThen(() => prepare(beforeMutation)),
          Effect.catch((error) =>
            Effect.gen(function* () {
              const attempt = yield* preparation(input.overlayId);
              const rejected = attempt?.outcome.status === "inspecting";
              yield* db
                .update(publicationPreparations)
                .set({
                  outcome: {
                    status: rejected ? "rejected" : "failed",
                    message: error.message.slice(0, 2000),
                  },
                })
                .where(eq(publicationPreparations.overlayId, input.overlayId));
              return yield* Effect.fail(
                new RequestError(error.message, rejected ? 422 : 409),
              );
            }),
          ),
        );
      } else {
        // A setup rejection without OBS side effects leaves the draft
        // replaceable. Keep transport faults retryable.
        yield* setup.pipe(
          Effect.mapError((error) =>
            error.status >= 500 ? error : new RequestError(error.message, 422),
          ),
        );
      }
      return yield* commit(({ project }) =>
        Effect.gen(function* () {
          // Repeat receipt and revision checks while holding the writer transaction.
          const existing = yield* receipt(input.operationId, contentHash);
          if (existing) return existing;
          const active = yield* expectedPublication(input);
          if (input.publication && assertReady)
            yield* assertReady(input.publication.overlay);
          // Advancing from the expected generation proves the publisher observed
          // that activation. Its old receipt is no longer needed for lost-ack
          // recovery. Retain the generation even for retired overlays so an old
          // request cannot resurrect output after its receipt is reclaimed.
          if (active)
            yield* db
              .delete(publicationReceipts)
              .where(eq(publicationReceipts.operationId, active.operationId));
          yield* checkCapacity();
          const result: PublicationReceipt = {
            operationId: input.operationId,
            overlayId: input.overlayId,
            generation: input.expectedGeneration + 1,
            contentHash,
            activatedAt: Date.now(),
          };
          for (const asset of input.publication?.assets ?? []) {
            const existing = yield* checkedAsset(asset);
            if (!existing)
              yield* db.insert(liveAssets).values({
                id: asset.id,
                hash: asset.hash,
                metadata: asset,
              });
          }
          const publication = {
            generation: result.generation,
            operationId: input.operationId,
            publication: input.publication,
          };
          yield* db
            .insert(livePublications)
            .values({ overlayId: input.overlayId, ...publication })
            .onConflictDoUpdate({
              target: livePublications.overlayId,
              set: publication,
            });
          yield* publishWidgets(
            db,
            input.overlayId,
            result.generation,
            active?.publication?.overlay,
            input.publication?.overlay,
          );
          if (input.publication)
            yield* publishMetricThresholds(
              db,
              input.publication.overlay,
              result.activatedAt,
            );
          yield* playback.retire();
          yield* db.insert(publicationReceipts).values({
            operationId: input.operationId,
            contentHash,
            receipt: result,
          });
          yield* db
            .delete(publicationPreparations)
            .where(eq(publicationPreparations.overlayId, input.overlayId));
          // Register only for a fresh activation. A replayed receipt must never retire a newer player.
          if (output) {
            yield* project(output.project);
            yield* db.$client.afterCommit(Effect.sync(output.notify));
          }
          return result;
        }),
      );
    });
    return workflow(writer.exclusive(activateLocked));
  };
  /** Explicit user acknowledgement after checking OBS. Never changes OBS or publication. */
  const release = (input: PublicationActivation) =>
    workflow(
      writer.transaction(() =>
        Effect.gen(function* () {
          const contentHash = createHash("sha256")
            .update(deploymentContent(input))
            .digest("hex");
          const completed = yield* receipt(input.operationId, contentHash);
          if (completed) return { receipt: completed };
          yield* expectedPublication(input);
          const outstanding = yield* outstandingPreparation(input, contentHash);
          const sameOperation = outstanding?.operationId === input.operationId;
          const safePredecessor =
            outstanding &&
            input.replacesOperationId === outstanding.operationId &&
            outstanding.outcome.status !== "started" &&
            outstanding.outcome.status !== "failed";
          if (outstanding && !sameOperation && !safePredecessor)
            return yield* Effect.fail(
              new RequestError(
                "The outstanding publication changed. Refresh before resolving it",
                409,
              ),
            );
          if (
            sameOperation &&
            outstanding.attempt !== (input.preparationAttempt ?? 0)
          )
            return yield* Effect.fail(
              new RequestError(
                "The publication attempt changed. Refresh before resolving it",
                409,
              ),
            );
          yield* reserve(input, contentHash, outstanding, "released");
          return { receipt: null };
        }),
      ),
    );
  return { activate, release, current, receipt, list, playback };
});
