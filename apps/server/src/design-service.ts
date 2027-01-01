import * as Effect from "effect/Effect";
import { workflow, type Workflow } from "@stream3/workflows";
import {
  createDocument,
  editableDocument,
  submittedOverlay,
  transitionDocument,
} from "./overlay-document.ts";
import { randomUUID } from "node:crypto";
import {
  type ApiInput,
  type PublicationActivation,
  type PublicationReceipt,
} from "@stream3/contracts";
import type { designAssets } from "./assets.ts";
import { type EffectApiHandlersFor } from "@stream3/live/api-router";
import { notifyStudioChange, secret, type Store } from "./store.ts";
import { RequestError } from "@stream3/workflows/errors";
export function designService(
  store: Store,
  assets: ReturnType<typeof designAssets>,
  references: (id: string) => Workflow<{ sources: string[] }>,
  releasePublication?: (
    request: PublicationActivation,
  ) => Workflow<{ receipt: PublicationReceipt | null }>,
  onRecoveryCommitted?: () => void,
) {
  const checkRevision = (id: string, revision: number) =>
    store.checkRevision(id, revision);
  const document = (id: string) => store.requireDocument(id);
  const editable = (id: string) => editableDocument(document(id));
  const name = (value: string) => {
    if (!value.trim() || value.trim().length > 100)
      throw new RequestError("Enter an overlay name up to 100 characters");
    return value.trim();
  };
  const copyOverlay = (
    { id, name: value, baseRevision }: ApiInput<"/api/overlay/duplicate">,
    mode: "duplicate" | "template",
  ) =>
    workflow(
      Effect.gen(function* () {
        const nextId = randomUUID();
        const nextName = name(value);
        yield* store.transaction((draft) =>
          Effect.gen(function* () {
            store.checkRevision(id, baseRevision, draft);
            const source = store.requireDocument(id, draft);
            if (
              mode === "template" &&
              (!source.template || source.status !== "active")
            )
              return yield* Effect.fail(
                new RequestError(
                  "This template is no longer available. Choose another template.",
                  409,
                ),
              );
            if (source.status === "trashed")
              return yield* Effect.fail(
                new RequestError("Restore this overlay before copying it"),
              );
            const overlay = {
              ...(yield* assets.copy(source.overlay, nextId)),
              name: nextName,
            };
            draft.documents.push(createDocument(overlay, secret()));
          }),
        );
        return { id: nextId };
      }),
    );
  const handlers = {
    "/api/overlay/versions": ({ id, before, limit }) =>
      workflow(
        Effect.gen(function* () {
          document(id);
          return yield* store.versionPage(id, before, limit);
        }),
      ),
    "/api/overlay/version": ({ id, version }) =>
      workflow(
        Effect.gen(function* () {
          const result = yield* store.version(id, version);
          if (!result)
            return yield* Effect.fail(
              new RequestError("Version not found", 404),
            );
          return result;
        }),
      ),
    "/api/overlay/save": ({ overlay, baseRevision }) =>
      workflow(
        Effect.suspend(() =>
          store.edit({
            overlay: submittedOverlay(overlay),
            baseRevision,
          }),
        ),
      ),
    "/api/overlay/create": ({ name: value, template }) =>
      typeof template === "object"
        ? copyOverlay({ ...template, name: value }, "template")
        : workflow(
            Effect.suspend(() =>
              store
                .create(name(value), template)
                .pipe(Effect.map((id) => ({ id }))),
            ),
          ),
    "/api/overlay/reorder": ({ ids, baseIds }) =>
      store
        .transaction((draft) =>
          Effect.sync(() => {
            const current = draft.documents.map(
              (document) => document.overlay.id,
            );
            if (
              current.length !== baseIds.length ||
              current.some((id, index) => id !== baseIds[index])
            )
              throw new RequestError("Overlay order changed. Try again.", 409);
            const documents = new Map(
              draft.documents.map((document) => [
                document.overlay.id,
                document,
              ]),
            );
            if (
              ids.length !== current.length ||
              new Set(ids).size !== ids.length ||
              ids.some((id) => !documents.has(id))
            )
              throw new RequestError(
                "Overlay order must contain each overlay exactly once",
              );
            draft.documents = ids.map((id) => documents.get(id)!);
          }),
        )
        .pipe(Effect.as({ ok: true as const })),
    "/api/overlay/pin": ({ id, pinned }) =>
      store
        .transaction((draft) =>
          Effect.sync(() => {
            store.requireDocument(id, draft).pinned = pinned;
          }),
        )
        .pipe(Effect.as({ ok: true as const })),
    "/api/overlay/publish": (input) =>
      workflow(
        Effect.gen(function* () {
          const { id, baseRevision, confirmedOperationId } = input;
          checkRevision(id, baseRevision);
          const target = editable(id);
          const source =
            input.source.type === "draft"
              ? {
                  ...input.source,
                  overlay: submittedOverlay(input.source.overlay),
                }
              : input.source;
          const current = yield* store.publicationRequests.current(id);
          if (
            confirmedOperationId !== undefined &&
            current?.request.operationId !== confirmedOperationId
          )
            return yield* Effect.fail(
              new RequestError(
                "The publication changed. Refresh before publishing again.",
                409,
              ),
            );
          if (current?.status === "failed") {
            if (confirmedOperationId !== current.request.operationId)
              return yield* Effect.fail(
                new RequestError(
                  "Check the production engine and confirm before publishing again. The previous result is uncertain.",
                  409,
                ),
              );
            if (!releasePublication)
              return yield* Effect.fail(
                new RequestError(
                  "Live publication recovery is unavailable",
                  503,
                ),
              );
            // Validate the candidate first, then fence old deliveries in Live without
            // holding a Studio transaction. Publishing rechecks the draft revision.
            yield* assets.validate(
              yield* store.publicationOverlay(target, source),
            );
            const result = yield* releasePublication(current.request);
            // This commit survives a stale revision or failed replacement.
            // Notify subscribers even if the outer publish never succeeds.
            if (result.receipt)
              yield* store.acknowledgePublication(
                result.receipt,
                onRecoveryCommitted,
              );
            else
              yield* store.transaction(
                () => store.publicationRequests.release(current.request),
                () => notifyStudioChange(onRecoveryCommitted),
              );
          }
          return yield* store.publish({ ...input, source });
        }),
      ),
    "/api/overlay/rename": ({ id, name: value, baseRevision }) =>
      workflow(
        Effect.gen(function* () {
          const nextName = name(value);
          yield* store.updateDocument(id, baseRevision, (document) => ({
            ...editableDocument(document),
            overlay: {
              ...document.overlay,
              name: nextName,
            },
          }));
          return {
            ok: true as const,
          };
        }),
      ),
    "/api/overlay/duplicate": (input) => copyOverlay(input, "duplicate"),
    "/api/overlay/archive": ({ id, archived, baseRevision }) =>
      store
        .updateDocument(id, baseRevision, (document) =>
          transitionDocument(document, archived ? "archive" : "activate"),
        )
        .pipe(Effect.as({ ok: true as const })),
    "/api/overlay/template": ({ id, template }) =>
      store
        .transaction((draft) =>
          Effect.sync(() => {
            const document = store.requireDocument(id, draft);
            editableDocument(document);
            document.template = template;
          }),
        )
        .pipe(Effect.as({ ok: true as const })),
    "/api/overlay/trash": ({ id, baseRevision }) =>
      workflow(
        Effect.gen(function* () {
          checkRevision(id, baseRevision);
          const source = document(id);
          if (source.status === "trashed")
            return {
              ok: true as const,
            };
          if (source.publication) {
            const { sources } = yield* references(id);
            if (sources.length)
              return yield* Effect.fail(
                new RequestError(
                  `Remove these sources first: ${sources.join(", ")}. Archive instead to keep them live.`,
                  409,
                ),
              );
          }
          yield* store.trash(id, baseRevision);
          return {
            ok: true as const,
          };
        }),
      ),
    "/api/overlay/recover": ({ id, baseRevision }) =>
      store
        .updateDocument(id, baseRevision, (document) =>
          transitionDocument(document, "recover"),
        )
        .pipe(Effect.as({ ok: true as const })),
    "/api/assets/upload": ({ overlayId, name, data }) =>
      assets.upload(overlayId, name, data),
    "/api/assets/component": ({ overlayId, asset }) =>
      workflow(
        Effect.gen(function* () {
          editable(overlayId);
          yield* assets.stageComponent(asset);
          return { ok: true as const };
        }),
      ),
    "/api/assets/remove": ({ id }) =>
      assets.remove(id).pipe(Effect.as({ ok: true as const })),
    "/api/design/export": ({ overlay }) =>
      workflow(
        Effect.gen(function* () {
          return yield* assets.export(submittedOverlay(overlay));
        }),
      ),
    "/api/design/import": ({ id, baseRevision, bundle }) =>
      workflow(
        Effect.gen(function* () {
          checkRevision(id, baseRevision);
          editable(id);
          yield* assets.import(bundle, id, baseRevision);
          return {
            ok: true as const,
          };
        }),
      ),
  } satisfies Omit<
    EffectApiHandlersFor<"/api/overlay/">,
    | "/api/overlay/url"
    | "/api/overlay/sync"
    | "/api/overlay/browser-status"
    | "/api/overlay/browser-test"
  > &
    EffectApiHandlersFor<"/api/assets/"> &
    EffectApiHandlersFor<"/api/design/">;
  return handlers;
}
