import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { workflow, type Workflow } from "@stream3/workflows";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  readFileSync,
  writeFileSync,
  existsSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { editableDocument, submittedOverlay } from "./overlay-document.ts";
import {
  assetIdPattern,
  assetSource,
  managedAssetId,
  overlayAssetIds,
  overlayComponentAssets,
  AssetSchema,
  type Asset,
  type CommunityAssetPayload,
  type DesignBundle,
  type Overlay,
} from "@stream3/contracts";
import { assets, versions } from "./persistence/schema.ts";
import type { Store } from "./store.ts";
import { RequestError } from "@stream3/workflows/errors";
const maxAssetBytes = 20 * 1024 * 1024;
const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
function inspect(bytes: Buffer): Pick<Asset, "mime" | "kind"> {
  if (bytes.length < 12 || bytes.length > maxAssetBytes)
    throw new RequestError("Choose an image or font up to 20 MB");
  const prefix = bytes.subarray(0, 4).toString("latin1");
  if (
    bytes
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    bytes.length >= 24
  )
    return {
      kind: "image",
      mime: "image/png",
    };
  if (["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString()))
    return {
      kind: "image",
      mime: "image/gif",
    };
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    return {
      kind: "image",
      mime: "image/jpeg",
    };
  if (prefix === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP")
    return {
      kind: "image",
      mime: "image/webp",
    };
  if (prefix === "wOF2")
    return {
      kind: "font",
      mime: "font/woff2",
    };
  if (prefix === "wOFF")
    return {
      kind: "font",
      mime: "font/woff",
    };
  if (prefix === "OTTO")
    return {
      kind: "font",
      mime: "font/otf",
    };
  if (bytes.readUInt32BE(0) === 0x00010000)
    return {
      kind: "font",
      mime: "font/ttf",
    };
  throw new RequestError(
    "Use PNG, JPEG, GIF, WebP, WOFF, WOFF2, TTF, or OTF files",
  );
}
function decode(data: string) {
  if (
    !data ||
    data.length > Math.ceil(maxAssetBytes / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
  )
    throw new RequestError("Invalid asset data or file larger than 20 MB");
  return Buffer.from(data, "base64");
}
// The indexed columns govern ownership and shared-file cleanup. Live and
// portable exports consume the JSON, which must describe that same asset.
const isAsset = Schema.is(AssetSchema);
function storedAsset(row: typeof assets.$inferSelect): Asset {
  const asset = row.json;
  if (
    !isAsset(asset) ||
    asset.id !== row.id ||
    asset.overlayId !== row.overlayId ||
    asset.hash !== row.hash ||
    !assetIdPattern.test(asset.id) ||
    !/^[0-9a-f]{64}$/.test(asset.hash)
  )
    throw new RequestError(
      "Stored asset metadata is inconsistent. Restore a Studio backup.",
      409,
    );
  return asset;
}

function checkAssetUses(overlay: Overlay, files: readonly Asset[]) {
  const byId = new Map(files.map((asset) => [asset.id, asset]));
  for (const layer of overlay.layers) {
    for (const [id, kind] of [
      [managedAssetId(layer.source), "image"],
      [layer.fontAsset, "font"],
    ] as const) {
      if (!id) continue;
      const asset = byId.get(id);
      if (!asset) throw new RequestError("Asset not found", 404);
      if (asset.overlayId !== overlay.id || asset.kind !== kind)
        throw new RequestError("Choose assets that belong to this design");
    }
  }
}

/** Resolve a whole design in one read, checking every use even if multiple
 * layers reference the same ID. Writers run this against their transaction. */
export const resolveOverlayAssets = Effect.fn(function* (
  db: Store["orm"],
  overlay: Overlay,
) {
  const ids = overlayAssetIds(overlay);
  if (!ids.length) return [];
  const files = (yield* db
    .select()
    .from(assets)
    .where(inArray(assets.id, ids))).map(storedAsset);
  checkAssetUses(overlay, files);
  return files;
}, workflow);

const componentFiles = (overlay: Overlay) =>
  Effect.try({
    try: () => overlayComponentAssets(overlay),
    catch: () => new RequestError("Invalid component media manifest", 422),
  });
export function designAssets(
  store: Store,
  media?: {
    read: (hash: string) => Workflow<CommunityAssetPayload>;
    restore: (assets: readonly CommunityAssetPayload[]) => Workflow<unknown>;
  },
) {
  const directory = join(store.directory, "assets");
  mkdirSync(directory, {
    recursive: true,
    mode: 0o700,
  });
  const list = Effect.fn(function* (overlayId: string) {
    return (yield* store.orm
      .select()
      .from(assets)
      .where(eq(assets.overlayId, overlayId))
      .all()).map(storedAsset);
  }, workflow);
  const get = Effect.fn(function* (id: string) {
    const row = assetIdPattern.test(id)
      ? yield* store.orm.select().from(assets).where(eq(assets.id, id)).get()
      : undefined;
    if (!row)
      return yield* Effect.fail(new RequestError("Asset not found", 404));
    return storedAsset(row);
  }, workflow);
  const readFile = Effect.fn(function* (asset: Asset) {
    const path = join(directory, asset.hash);
    const bytes = yield* Effect.try({
      try: () => readFileSync(path),
      catch: (error) =>
        (error as NodeJS.ErrnoException).code === "ENOENT"
          ? new RequestError(
              `Missing asset: ${asset.name}. Restore it from a design export or backup.`,
              404,
            )
          : new RequestError(
              "Studio could not read the asset. Check storage and permissions.",
              503,
            ),
    });
    if (bytes.length !== asset.bytes || digest(bytes) !== asset.hash)
      return yield* Effect.fail(
        new RequestError(
          `Asset is damaged: ${asset.name}. Restore it from backup.`,
          409,
        ),
      );
    return { asset, bytes, path };
  });
  const read = (id: string) => get(id).pipe(Effect.flatMap(readFile));
  const validate = (overlay: Overlay) =>
    resolveOverlayAssets(store.orm, overlay).pipe(Effect.as(overlay));

  // Stage on the same filesystem so only complete blobs become visible.
  // Release cleans up abandoned staging on validation failure or cancellation.
  const stagingDirectory = Effect.acquireRelease(
    Effect.sync(() => mkdtempSync(join(directory, ".stage-"))),
    (path) =>
      Effect.sync(() => {
        try {
          rmSync(path, { recursive: true, force: true });
        } catch {
          // A private leftover cannot invalidate a committed upload or import.
          process.emitWarning(
            "Studio could not remove an asset staging directory.",
          );
        }
      }),
  );
  const prepare = (
    staging: string,
    overlayId: string,
    name: string,
    data: string,
  ): Asset => {
    if (!name.trim() || name.length > 200)
      throw new RequestError("Use a file name up to 200 characters");
    const bytes = decode(data),
      type = inspect(bytes),
      hash = digest(bytes);
    const path = join(staging, hash);
    if (!existsSync(path))
      writeFileSync(path, bytes, {
        mode: 0o600,
        flag: "wx",
        flush: true,
      });
    return {
      id: randomUUID(),
      overlayId,
      name: name.trim(),
      ...type,
      bytes: bytes.length,
      hash,
      createdAt: new Date().toISOString(),
    };
  };
  const insert = Effect.fn(function* (asset: Asset) {
    return yield* store.orm
      .insert(assets)
      .values({
        id: asset.id,
        overlayId: asset.overlayId,
        hash: asset.hash,
        json: asset,
      })
      .run();
  }, workflow);
  // This runs inside the Studio writer. Even duplicate uploads can restore
  // a damaged file. A rolled-back insert can only leave unreferenced bytes.
  const attach = Effect.fn(function* (
    staging: string,
    overlayId: string,
    prepared: readonly Asset[],
  ) {
    const registered = yield* list(overlayId);
    const attached: Asset[] = [];
    for (const asset of prepared) {
      const existing = registered.find(
        (item) => item.hash === asset.hash && item.name === asset.name,
      );
      if (existing) {
        attached.push(existing);
        continue;
      }
      if (registered.length >= 128)
        return yield* Effect.fail(
          new RequestError(
            "This design supports 128 assets. Remove unused files first.",
          ),
        );
      yield* insert(asset);
      registered.push(asset);
      attached.push(asset);
    }
    for (const hash of new Set(prepared.map((asset) => asset.hash)))
      renameSync(join(staging, hash), join(directory, hash));
    return attached;
  });

  // Version history is unbounded. Keep only a page of historical overlays in
  // memory, and stop as soon as the first reference is found.
  const usedByVersion = Effect.fn(function* (asset: Asset) {
    let before: number | undefined;
    for (;;) {
      const rows = yield* store.orm
        .select({ version: versions.version, overlay: versions.json })
        .from(versions)
        .where(
          and(
            eq(versions.overlayId, asset.overlayId),
            before === undefined ? undefined : lt(versions.version, before),
          ),
        )
        .orderBy(desc(versions.version))
        .limit(8);
      if (
        rows.some(({ overlay }) => overlayAssetIds(overlay).includes(asset.id))
      )
        return true;
      if (rows.length < 8) return false;
      before = rows[rows.length - 1].version;
    }
  });
  const remap = (
    overlay: Overlay,
    overlayId: string,
    assets: ReadonlyMap<string, Asset>,
  ) => {
    const reference = (id: string) => {
      const asset = assets.get(id);
      if (!asset)
        throw new RequestError("The design is missing a referenced asset");
      return asset.id;
    };
    // Only IDs change. The new owners and media kinds are checked in SQL.
    return {
      ...overlay,
      id: overlayId,
      layers: overlay.layers.map((layer) => {
        const source = managedAssetId(layer.source);
        return {
          ...layer,
          ...(source
            ? {
                source: assetSource(reference(source)),
              }
            : {}),
          ...(layer.fontAsset
            ? {
                fontAsset: reference(layer.fontAsset),
              }
            : {}),
        };
      }),
    };
  };
  return {
    list,
    get,
    read,
    stageComponent: Effect.fn(function* (asset: CommunityAssetPayload) {
      if (!media || !/^@[a-z][a-z0-9_.-]{0,63}$/.test(asset.path))
        throw new RequestError("Select a valid component media slot.", 422);
      yield* media.restore([asset]);
    }, workflow),
    validate,
    remap,
    attachPackage: Effect.fn(
      function* (
        overlayId: string,
        files: readonly (CommunityAssetPayload | undefined)[],
      ) {
        if (!files.length) return [];
        const staging = yield* stagingDirectory;
        const prepared = files.map((file) => {
          if (!file) throw new RequestError("Missing package asset");
          const asset = prepare(
            staging,
            overlayId,
            file.path.split("/").at(-1)!,
            file.data,
          );
          if (asset.hash !== file.hash || asset.mime !== file.mime)
            throw new RequestError(
              "Package asset does not match its declaration",
            );
          return asset;
        });
        return yield* attach(staging, overlayId, prepared);
      },
      Effect.scoped,
      workflow,
    ),
    copy: Effect.fn(function* (overlay: Overlay, overlayId: string) {
      const copied = new Map(
        (yield* list(overlay.id)).map((asset) => [
          asset.id,
          {
            ...asset,
            id: randomUUID(),
            overlayId,
            createdAt: new Date().toISOString(),
          },
        ]),
      );
      const result = remap(overlay, overlayId, copied);
      // The workspace copy transaction also commits the new document and selection.
      for (const asset of copied.values()) yield* insert(asset);
      return yield* validate(result);
    }, workflow),
    upload: Effect.fn(
      function* (overlayId: string, name: string, data: string) {
        const staging = yield* stagingDirectory;
        const asset = prepare(staging, overlayId, name, data);
        return yield* store.transaction((draft) =>
          Effect.gen(function* () {
            editableDocument(store.requireDocument(overlayId, draft));
            const [result] = yield* attach(staging, overlayId, [asset]);
            return result;
          }),
        );
      },
      Effect.scoped,
      workflow,
    ),
    remove: (id: string) =>
      store
        .transaction(
          (draft) =>
            Effect.gen(function* () {
              const asset = yield* get(id);
              const document = store.requireDocument(asset.overlayId, draft);
              editableDocument(document);
              if (
                overlayAssetIds(document.overlay).includes(id) ||
                (document.publication &&
                  overlayAssetIds(document.publication.overlay).includes(id)) ||
                (yield* usedByVersion(asset))
              )
                return yield* Effect.fail(
                  new RequestError(
                    "This file is used by a draft or published version. Keep it so those designs remain available.",
                    409,
                  ),
                );
              yield* store.orm.delete(assets).where(eq(assets.id, id)).run();
              const shared = yield* store.orm
                .select({ id: assets.id })
                .from(assets)
                .where(eq(assets.hash, asset.hash))
                .get();
              return shared ? null : asset.hash;
            }),
          (unusedHash) => {
            if (unusedHash === null) return;
            try {
              unlinkSync(join(directory, unusedHash));
            } catch {
              // Metadata is committed. An orphan is safe to collect later.
            }
          },
        )
        .pipe(Effect.asVoid),
    export: Effect.fn(function* (overlay: Overlay) {
      // Use one metadata snapshot for both reference checks and the bundle.
      // A concurrent removal can fail the read, never omit a referenced file.
      const files = yield* list(overlay.id);
      checkAssetUses(overlay, files);
      const references = yield* componentFiles(overlay);
      if (references.size > 128)
        throw new RequestError("Export at most 128 distinct component files.");
      if (
        [...files, ...references.values()].reduce(
          (sum, asset) => sum + asset.bytes,
          0,
        ) >
        48 * 1024 * 1024
      )
        return yield* Effect.fail(
          new RequestError(
            "This design exceeds the 48 MB portable export limit",
          ),
        );
      const componentAssets: CommunityAssetPayload[] = [];
      for (const reference of references.values()) {
        if (!media)
          throw new RequestError(
            "Connect Live to export component media.",
            503,
          );
        const asset = yield* media.read(reference.hash);
        if (asset.mime !== reference.mime || asset.bytes !== reference.bytes)
          throw new RequestError("Component media metadata mismatch.", 409);
        componentAssets.push({ ...reference, data: asset.data });
      }
      const bundle = {
        format: "stream3.design" as const,
        version: 1 as const,
        overlay,
        ...(componentAssets.length ? { componentAssets } : {}),
        assets: yield* Effect.forEach(files, (asset) =>
          readFile(asset).pipe(
            Effect.map(({ bytes }) => ({
              id: asset.id,
              name: asset.name,
              hash: asset.hash,
              data: bytes.toString("base64"),
            })),
          ),
        ),
      };
      if (Buffer.byteLength(JSON.stringify(bundle)) > 65 * 1024 * 1024 - 4096)
        throw new RequestError(
          "This design is too large to import. Reduce the design or media size.",
        );
      return bundle;
    }, workflow),
    import: Effect.fn(
      function* (bundle: DesignBundle, overlayId: string, revision: number) {
        submittedOverlay(bundle.overlay);
        const references = yield* componentFiles(bundle.overlay);
        const componentAssets = bundle.componentAssets ?? [];
        if (
          componentAssets.length !== references.size ||
          new Set(componentAssets.map((file) => file.hash)).size !==
            references.size ||
          componentAssets.some((file) => {
            const reference = references.get(file.hash);
            return (
              !reference ||
              reference.mime !== file.mime ||
              reference.bytes !== file.bytes
            );
          })
        )
          throw new RequestError(
            "The design must include the exact media used by its components.",
            422,
          );
        if (
          bundle.assets.length > 128 ||
          new Set(bundle.assets.map((asset) => asset.id)).size !==
            bundle.assets.length
        )
          return yield* Effect.fail(new RequestError("Invalid asset manifest"));
        if (
          [...bundle.assets, ...componentAssets].reduce(
            (sum, asset) => sum + Buffer.byteLength(asset.data, "base64"),
            0,
          ) >
          48 * 1024 * 1024
        )
          return yield* Effect.fail(
            new RequestError("Design bundle exceeds 48 MB of assets"),
          );
        const staging = yield* stagingDirectory;
        const prepared = bundle.assets.map((file) => {
          if (!assetIdPattern.test(file.id))
            throw new RequestError("Invalid asset identity");
          const asset = prepare(staging, overlayId, file.name, file.data);
          if (asset.hash !== file.hash)
            throw new RequestError(`Asset checksum failed: ${file.name}`);
          return asset;
        });
        // Restore immutable bytes before committing the draft. A revision
        // conflict can leave only deduplicated, quota-accounted blobs.
        if (componentAssets.length) {
          if (!media)
            throw new RequestError(
              "Connect Live to restore component media.",
              503,
            );
          yield* media.restore(componentAssets);
        }
        return yield* store.transaction((draft) =>
          Effect.gen(function* () {
            store.checkRevision(overlayId, revision, draft);
            const document = store.requireDocument(overlayId, draft);
            editableDocument(document);
            const attached = yield* attach(staging, overlayId, prepared);
            const bySource = new Map(
              bundle.assets.map((file, index) => [file.id, attached[index]]),
            );
            const overlay = remap(bundle.overlay, overlayId, bySource);
            yield* validate(overlay);
            document.overlay = overlay;
            document.revision++;
            return overlay;
          }),
        );
      },
      Effect.scoped,
      workflow,
    ),
  };
}
