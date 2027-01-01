import {
  initializePublicationRequests,
  requireReplaceablePublication,
  publicationRequestsRepository,
} from "./publication-requests.ts";
import {
  decodeHostMetadata,
  decodeStoredDocument,
  decodeVersionOverlay,
} from "./persistence/documents.ts";
import {
  createDocument,
  documentOutput,
  editableDocument,
  transitionDocument,
  type OverlayDocument,
} from "./overlay-document.ts";
import { RequestError } from "@stream3/workflows/errors";
export type { OverlayDocument } from "./overlay-document.ts";
import { DatabaseConnection } from "@stream3/workflows/database";
import * as Effect from "effect/Effect";
import { projectionWriter, workflow, type Workflow } from "@stream3/workflows";
import { isDeepStrictEqual } from "node:util";
import { resolveOverlayAssets } from "./assets.ts";
import { randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, inArray, lt, notInArray } from "drizzle-orm";
import * as tables from "./persistence/schema.ts";
import { alias } from "drizzle-orm/sqlite-core";
import {
  initializeStudioStorage,
  studioStorageVersion,
} from "./persistence/studio-storage.ts";
import {
  blankOverlay,
  publicationGoalProblem,
  starterOverlay,
  type ApiInput,
  type ApiOutput,
  type BuiltInOverlayTemplate,
  type Overlay,
  type PublicationReceipt,
} from "@stream3/contracts";
type PublishInput = ApiInput<"/api/overlay/publish">;
export const secret = () => randomBytes(32).toString("base64url");
export type Persisted = {
  hostId: string;
  hostName: string;
  adminToken: string;
  documents: OverlayDocument[];
};
// A subscriber is downstream of a durable write. A failed wake cannot
// retract the receipt or prevent other subscribers from observing the commit.
export function notifyStudioChange(listener?: () => void) {
  try {
    listener?.();
  } catch {
    process.emitWarning("A Studio change subscriber failed.");
  }
}

export class Store {
  private readonly publicationListeners = new Set<() => void>();
  subscribePublications(listener: () => void) {
    this.publicationListeners.add(listener);
    return () => {
      this.publicationListeners.delete(listener);
    };
  }
  get publicationRequests() {
    return publicationRequestsRepository(this.orm);
  }
  private current!: Persisted;
  get state(): Readonly<Omit<Persisted, "documents">> & {
    readonly documents: readonly Readonly<OverlayDocument>[];
  } {
    return this.current;
  }
  private readonly writer: ReturnType<typeof projectionWriter>;
  private constructor(
    public directory: string,
    readonly orm: DatabaseConnection["Service"],
  ) {
    this.writer = projectionWriter(orm, "Studio Store");
  }
  static make(directory: string) {
    return Effect.gen(function* () {
      const orm = yield* DatabaseConnection;
      yield* initializeStudioStorage(orm, directory);
      const store = new Store(directory, orm);
      yield* store.initialize();
      return store;
    });
  }
  private initialize = Effect.fn(
    {
      self: this,
    },
    function* (this: Store) {
      yield* initializePublicationRequests(this.orm);
      const row = yield* this.orm
        .select()
        .from(tables.hostState)
        .where(eq(tables.hostState.id, 1))
        .get();
      if (row) {
        this.current = yield* this.hydrate(row.json);
        return;
      }
      this.current = {
        hostId: randomUUID(),
        hostName: "Studio Mac",
        adminToken: secret(),
        documents: [],
      };
      yield* this.transaction((draft) =>
        Effect.sync(() => {
          draft.documents.push(createDocument(starterOverlay(), secret()));
        }),
      );
    },
    workflow,
  );
  private hydrate = Effect.fn(
    {
      self: this,
    },
    function* (this: Store, json: string) {
      const saved = decodeHostMetadata(json);
      const documents = (yield* this.orm
        .select()
        .from(tables.documents)
        .all()).map(decodeStoredDocument);
      const positions = new Map(
        saved.overlayOrder.map((id, index) => [id, index]),
      );
      documents.sort(
        (a, b) =>
          (positions.get(a.overlay.id) ?? Infinity) -
          (positions.get(b.overlay.id) ?? Infinity),
      );
      if (!documents.length)
        throw new Error("The studio has no overlays. Restore a studio backup.");
      return {
        hostId: saved.hostId,
        hostName: saved.hostName,
        adminToken: saved.adminToken,
        documents,
      };
    },
    workflow,
  );
  private persist = Effect.fn(
    {
      self: this,
    },
    function* (this: Store, state: Persisted) {
      // The validated committed projection is the baseline, including on
      // the first write after restart. No second serialized copy is needed.
      const previous = new Map(
        this.current.documents.map((doc) => [doc.overlay.id, doc]),
      );
      let changed = false;
      for (const [index, document] of state.documents.entries()) {
        const saved = previous.get(document.overlay.id);
        previous.delete(document.overlay.id);
        if (saved && isDeepStrictEqual(saved, document)) {
          state.documents[index] = saved;
          continue;
        }
        changed = true;
        const values = {
          id: document.overlay.id,
          revision: document.revision,
          draft: document.overlay,
          published: document.publication?.overlay ?? null,
          pinned: document.pinned,
          token: document.token,
          trashed: document.status === "trashed",
          archived: document.status === "archived",
          template: document.template ?? false,
          publishedRevision: document.publication?.revision ?? 0,
          publishedVersion: document.publication?.version ?? 0,
          formatVersion: 1,
        };
        yield* this.orm
          .insert(tables.documents)
          .values(values)
          .onConflictDoUpdate({
            target: tables.documents.id,
            set: values,
          })
          .run();
      }
      const ids = state.documents.map((document) => document.overlay.id);
      if (!ids.length)
        throw new Error("A studio must have at least one overlay.");
      if (previous.size)
        yield* this.orm
          .delete(tables.documents)
          .where(notInArray(tables.documents.id, ids))
          .run();
      const { documents: _documents, ...metadata } = state;
      if (
        state.hostId === this.current.hostId &&
        state.hostName === this.current.hostName &&
        state.adminToken === this.current.adminToken &&
        ids.length === this.current.documents.length &&
        ids.every(
          (id, index) => id === this.current.documents[index].overlay.id,
        )
      )
        return changed ? state : this.current;
      const json = JSON.stringify({
        ...metadata,
        overlayOrder: ids,
        storageVersion: studioStorageVersion,
      });
      yield* this.orm
        .insert(tables.hostState)
        .values({
          id: 1,
          json,
        })
        .onConflictDoUpdate({
          target: tables.hostState.id,
          set: {
            json,
          },
        })
        .run();
      return state;
    },
    workflow,
  );
  revisions(overlayId = this.state.documents[0].overlay.id, limit?: number) {
    return workflow(
      Effect.gen(
        {
          self: this,
        },
        function* () {
          const query = this.orm
            .select()
            .from(tables.versions)
            .where(eq(tables.versions.overlayId, overlayId))
            .orderBy(desc(tables.versions.version));
          return (
            limit === undefined
              ? yield* query.all()
              : yield* query.limit(limit).all()
          ).map((r) => ({
            revision: r.revision,
            version: r.version,
            label: r.label,
            createdAt: r.created,
            overlay: decodeVersionOverlay(r.json, overlayId),
          }));
        },
      ),
    );
  }
  versionSummaries = Effect.fn(
    { self: this },
    function* (this: Store) {
      const history = alias(tables.versions, "summary_history");
      const latest = this.orm
        .select({ version: history.version })
        .from(history)
        .where(eq(history.overlayId, tables.documents.id))
        .orderBy(desc(history.version))
        .limit(3);
      // Keep documents outermost: each correlated lookup reads only the latest
      // three indexed versions, independent of retained history size.
      const rows = yield* this.orm
        .select({
          overlayId: tables.versions.overlayId,
          version: tables.versions.version,
          revision: tables.versions.revision,
          label: tables.versions.label,
          createdAt: tables.versions.created,
        })
        .from(tables.documents)
        .crossJoin(tables.versions)
        .where(
          and(
            eq(tables.versions.overlayId, tables.documents.id),
            inArray(tables.versions.version, latest),
          ),
        )
        .orderBy(desc(tables.versions.version));
      const byDocument = new Map<
        string,
        Omit<(typeof rows)[number], "overlayId">[]
      >();
      for (const { overlayId, ...version } of rows) {
        const versions = byDocument.get(overlayId) ?? [];
        versions.push(version);
        byDocument.set(overlayId, versions);
      }
      return byDocument;
    },
    workflow,
  );
  document(id = this.state.documents[0].overlay.id) {
    return this.state.documents.find((document) => document.overlay.id === id);
  }
  requireDocument(id?: string): Readonly<OverlayDocument>;
  requireDocument(id: string, state: Persisted): OverlayDocument;
  requireDocument(id: string, state: Store["state"]): Readonly<OverlayDocument>;
  requireDocument(id = this.state.documents[0].overlay.id, state = this.state) {
    const document = state.documents.find(
      (document) => document.overlay.id === id,
    );
    if (!document) throw new RequestError("Overlay not found", 404);
    return document;
  }
  checkRevision(id: string, revision: number, state = this.state) {
    if (revision !== this.requireDocument(id, state).revision)
      throw new RequestError(
        "The design changed. Save and refresh before continuing.",
        409,
      );
  }
  updateDocument(
    id: string,
    revision: number,
    transform: (document: Readonly<OverlayDocument>) => OverlayDocument,
  ) {
    return this.transaction((draft) =>
      Effect.gen({ self: this }, function* () {
        this.checkRevision(id, revision, draft);
        const current = this.requireDocument(id, draft);
        const next = transform(current);
        if (current.status === "trashed" && next.status !== "trashed") {
          const request = yield* this.publicationRequests.current(id);
          if (request && request.status !== "active")
            return yield* Effect.fail(
              new RequestError(
                "Resolve the outstanding publication before restoring this overlay",
                409,
              ),
            );
        }
        if (next.overlay.id !== id)
          throw new Error("A document transition cannot change its identity");
        if (next.overlay !== current.overlay)
          yield* resolveOverlayAssets(this.orm, next.overlay);
        draft.documents = draft.documents.map((document) =>
          document === current ? next : document,
        );
        next.revision = current.revision + 1;
      }),
    );
  }
  output(id = this.state.documents[0].overlay.id) {
    const document = this.document(id);
    return document ? documentOutput(document) : null;
  }
  /** Publish only after SQL commits. Synchronous commit hooks still hold
   * the writer permit, so a new attachment cannot race final blob removal. */
  transaction<A, E, R>(
    change: (draft: Persisted) => Effect.Effect<A, E, R>,
    onCommitted?: (result: A) => void,
  ) {
    return workflow(
      this.writer.transaction(({ project }) =>
        Effect.gen({ self: this }, function* () {
          const draft: Persisted = {
            ...this.state,
            documents: this.state.documents.map((document) => ({
              ...document,
            })),
          };
          const result = yield* change(draft);
          const committed = yield* this.persist(draft);
          yield* project(() => {
            this.current = committed;
          });
          if (onCommitted)
            yield* this.orm.$client.afterCommit(
              Effect.sync(() => onCommitted(result)),
            );
          return result;
        }),
      ),
    );
  }
  edit({
    overlay,
    baseRevision,
  }: ApiInput<"/api/overlay/save">): Workflow<ApiOutput<"/api/overlay/save">> {
    return this.transaction((draft) =>
      Effect.gen({ self: this }, function* () {
        const document = this.requireDocument(overlay.id, draft);
        this.checkRevision(overlay.id, baseRevision, draft);
        editableDocument(document);
        yield* resolveOverlayAssets(this.orm, overlay);
        document.overlay = overlay;
        document.revision++;
        return { id: overlay.id, revision: document.revision };
      }),
    );
  }
  create(name: string, template: BuiltInOverlayTemplate = "blank") {
    return this.transaction((draft) =>
      Effect.sync(() => {
        const overlay: Overlay = {
          ...(template === "starter" ? starterOverlay() : blankOverlay()),
          id: randomUUID(),
          name,
        };
        draft.documents.push(createDocument(overlay, secret()));
        return overlay.id;
      }),
    );
  }
  publicationOverlay = Effect.fn(
    { self: this },
    function* (
      this: Store,
      document: Readonly<OverlayDocument>,
      source: PublishInput["source"],
    ) {
      let overlay: Overlay;
      switch (source.type) {
        case "saved":
          overlay = document.overlay;
          break;
        case "draft":
          if (source.overlay.id !== document.overlay.id)
            return yield* Effect.fail(
              new RequestError("Publication belongs to another overlay", 409),
            );
          overlay = source.overlay;
          break;
        case "version": {
          const row = yield* this.version(document.overlay.id, source.version);
          if (!row)
            return yield* Effect.fail(
              new RequestError("Version not found", 404),
            );
          overlay = row.overlay;
          break;
        }
      }
      const issue = publicationGoalProblem(overlay);
      if (issue)
        return yield* Effect.fail(
          new RequestError(`${issue.name}: ${issue.message}`),
        );
      return overlay;
    },
  );
  publish({
    id,
    source,
    baseRevision,
    confirmedOperationId,
  }: PublishInput): Workflow<ApiOutput<"/api/overlay/publish">> {
    return this.transaction(
      (draft) =>
        Effect.gen({ self: this }, function* () {
          this.checkRevision(id, baseRevision, draft);
          const document = this.requireDocument(id, draft);
          editableDocument(document);
          const outstanding = yield* this.publicationRequests.current(id);
          if (
            confirmedOperationId !== undefined &&
            outstanding?.request.operationId !== confirmedOperationId
          )
            return yield* Effect.fail(
              new RequestError(
                "The publication changed. Refresh before publishing again.",
                409,
              ),
            );
          requireReplaceablePublication(outstanding);
          const overlay = yield* this.publicationOverlay(document, source);
          const assets = yield* resolveOverlayAssets(this.orm, overlay);
          if (source.type !== "saved") {
            document.overlay = overlay;
            document.revision++;
          }
          const revision = document.revision;
          if (
            source.type !== "version" &&
            outstanding?.status !== "rejected" &&
            outstanding?.status !== "released" &&
            document.publication &&
            isDeepStrictEqual(document.publication.overlay, overlay)
          )
            return {
              type: "unchanged" as const,
              version: document.publication.version,
              revision,
            };
          const latest = yield* this.orm
            .select({ version: tables.versions.version })
            .from(tables.versions)
            .where(eq(tables.versions.overlayId, id))
            .orderBy(desc(tables.versions.version))
            .limit(1)
            .get();
          const version = (latest?.version ?? 0) + 1;
          yield* this.orm
            .insert(tables.versions)
            .values({
              overlayId: id,
              version,
              revision,
              label:
                source.type === "version"
                  ? `From version ${source.version}`
                  : "Publication requested",
              created: new Date().toISOString(),
              json: overlay,
            })
            .run();
          const request = yield* this.publicationRequests.prepare(id, {
            overlay,
            version,
            revision,
            token: document.token,
            assets,
          });
          return {
            type: "queued" as const,
            operationId: request.operationId,
            version,
            revision,
          };
        }),
      (result) => {
        if (result.type === "queued")
          for (const listener of this.publicationListeners)
            notifyStudioChange(listener);
      },
    );
  }

  /** Acknowledgement updates only Studio's confirmed projection. The live
   * engine has already committed activation; newer draft edits stay untouched. */
  acknowledgePublication(
    receipt: PublicationReceipt,
    onCommitted?: () => void,
  ) {
    return this.transaction(
      (draft) =>
        Effect.gen({ self: this }, function* () {
          yield* this.publicationRequests.acknowledge(receipt);
          const request = (yield* this.publicationRequests.current(
            receipt.overlayId,
          ))!;
          const document = this.requireDocument(receipt.overlayId, draft);
          const publication = request.request.publication;
          document.publication = publication
            ? {
                overlay: publication.overlay,
                revision: publication.revision,
                version: publication.version,
              }
            : null;
        }),
      () => notifyStudioChange(onCommitted),
    );
  }

  trash(id: string, revision: number) {
    return this.transaction(
      (draft) =>
        Effect.gen({ self: this }, function* () {
          this.checkRevision(id, revision, draft);
          const document = this.requireDocument(id, draft);
          if (document.status === "trashed") return;
          const outstanding = yield* this.publicationRequests.current(id);
          if (
            outstanding &&
            outstanding.status !== "active" &&
            outstanding.status !== "rejected" &&
            outstanding.status !== "released"
          )
            return yield* Effect.fail(
              new RequestError(
                "Resolve the outstanding publication before moving this overlay to trash",
                409,
              ),
            );
          const request =
            document.publication ||
            outstanding?.status === "rejected" ||
            outstanding?.status === "released"
              ? yield* this.publicationRequests.prepare(id, null)
              : undefined;
          const next = transitionDocument(document, "trash");
          next.revision++;
          draft.documents = draft.documents.map((item) =>
            item === document ? next : item,
          );
          return request;
        }),
      (request) => {
        if (request)
          for (const listener of this.publicationListeners)
            notifyStudioChange(listener);
      },
    );
  }

  isAdministrator(token: string) {
    return token === this.state.adminToken;
  }
  versionPage = Effect.fn(
    {
      self: this,
    },
    function* (this: Store, overlayId: string, before?: number, limit = 30) {
      const size = Math.max(1, Math.min(100, Math.trunc(limit)));
      const rows = yield* this.orm
        .select({
          version: tables.versions.version,
          revision: tables.versions.revision,
          label: tables.versions.label,
          createdAt: tables.versions.created,
        })
        .from(tables.versions)
        .where(
          and(
            eq(tables.versions.overlayId, overlayId),
            before === undefined
              ? undefined
              : lt(tables.versions.version, before),
          ),
        )
        .orderBy(desc(tables.versions.version))
        .limit(size + 1)
        .all();
      return {
        items: rows.slice(0, size),
        nextCursor: rows.length > size ? rows[size - 1].version : null,
      };
    },
    workflow,
  );
  version = Effect.fn(
    {
      self: this,
    },
    function* (this: Store, overlayId: string, version: number) {
      const row = yield* this.orm
        .select()
        .from(tables.versions)
        .where(
          and(
            eq(tables.versions.overlayId, overlayId),
            eq(tables.versions.version, version),
          ),
        )
        .get();
      return row
        ? {
            version: row.version,
            revision: row.revision,
            label: row.label,
            createdAt: row.created,
            overlay: decodeVersionOverlay(row.json, overlayId),
          }
        : null;
    },
    workflow,
  );
}
