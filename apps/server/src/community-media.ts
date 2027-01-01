import { randomUUID } from "node:crypto";
import * as Effect from "effect/Effect";
import {
  type ApiInput,
  type ApiOutput,
  overlayAssetIds,
  templateAssetId,
} from "@stream3/contracts";
import type { Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { createDocument, editableDocument } from "./overlay-document.ts";
import { secret, type Store } from "./store.ts";
import type { designAssets } from "./assets.ts";

type Review = "/api/community-apps/review";
type CopyTemplate = "/api/community-apps/template";
type CopyAsset = "/api/community-apps/asset";

export function communityMedia(
  store: Store,
  assets: ReturnType<typeof designAssets>,
  review: (input: ApiInput<Review>) => Workflow<ApiOutput<Review>>,
) {
  // Read the exact installed revision inside the same writer as asset registration.
  const current = Effect.fn(function* ({
    requestId,
    expectedRevision,
  }: ApiInput<CopyTemplate> | ApiInput<CopyAsset>) {
    const { app, installation } = yield* review({ requestId });
    if (
      installation.status !== "complete" ||
      installation.revision !== expectedRevision
    )
      return yield* Effect.fail(
        new RequestError(
          "This installation changed. Review the installed package again.",
          409,
        ),
      );
    return app;
  });
  return {
    "/api/community-apps/asset": (input: ApiInput<CopyAsset>) =>
      store.transaction((draft) =>
        Effect.gen(function* () {
          const app = yield* current(input);
          editableDocument(store.requireDocument(input.overlayId, draft));
          const file = app.assets?.find((asset) => asset.path === input.path);
          if (!file)
            return yield* Effect.fail(
              new RequestError("Package asset not found", 404),
            );
          const [copy] = yield* assets.attachPackage(input.overlayId, [file]);
          return copy;
        }),
      ),
    "/api/community-apps/template": (input: ApiInput<CopyTemplate>) =>
      store.transaction((draft) =>
        Effect.gen(function* () {
          const app = yield* current(input);
          const template = app.templates?.find(
            (item) => item.id === input.templateId,
          )?.overlay;
          if (!template)
            return yield* Effect.fail(
              new RequestError("Package template not found", 404),
            );
          const id = randomUUID();
          const references = overlayAssetIds(template);
          const paths = new Map(
            Object.entries(app.manifest.assets ?? {}).map(([alias, path]) => [
              templateAssetId(app.manifest, alias),
              path,
            ]),
          );
          const files = references.map((key) =>
            app.assets?.find((file) => file.path === paths.get(key)),
          );
          const attached = yield* assets.attachPackage(id, files);
          const groups = new Map(
            template.groups?.map((group) => [group.id, randomUUID()]),
          );
          const overlay = yield* assets.validate(
            assets.remap(
              {
                ...template,
                ...(template.groups
                  ? {
                      groups: template.groups.map((group) => ({
                        ...group,
                        id: groups.get(group.id)!,
                      })),
                    }
                  : {}),
                layers: template.layers.map((layer) => ({
                  ...layer,
                  id: randomUUID(),
                  ...(layer.groupId
                    ? { groupId: groups.get(layer.groupId)! }
                    : {}),
                })),
              },
              id,
              new Map(references.map((key, index) => [key, attached[index]])),
            ),
          );
          draft.documents.push(createDocument(overlay, secret()));
          return { id };
        }),
      ),
  };
}
