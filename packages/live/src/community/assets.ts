import { createHash } from "node:crypto";
import {
  mkdir,
  readFile,
  writeFile,
  rename,
  rm,
  readdir,
} from "node:fs/promises";
import { join } from "node:path";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { eq, sql } from "drizzle-orm";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  validatePluginMedia,
  type CommunityAssetPayload,
  type PluginAsset,
} from "@stream3/contracts";
import { workflow, external, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { EffectApiHandlersFor } from "../api-router.ts";
const blobs = sqliteTable("community_asset_blobs", {
  hash: text().primaryKey(),
  status: text().$type<"pending" | "ready">().notNull(),
  json: text({ mode: "json" }).$type<PluginAsset>().notNull(),
});
const owners = sqliteTable("community_asset_owners", {
  appId: text("app_id").primaryKey(),
  hashes: text({ mode: "json" }).$type<readonly string[]>().notNull(),
});
function validate(asset: CommunityAssetPayload) {
  const bytes = Buffer.from(asset.data, "base64");
  if (
    bytes.length !== asset.bytes ||
    bytes.toString("base64") !== asset.data ||
    createHash("sha256").update(bytes).digest("hex") !== asset.hash
  )
    throw new RequestError("Invalid community asset checksum or encoding", 422);
  try {
    validatePluginMedia(bytes, asset.mime);
  } catch (error) {
    throw new RequestError(
      error instanceof Error ? error.message : "Invalid asset",
      422,
    );
  }
  return bytes;
}
export const makeCommunityAssets = Effect.fn(function* (
  db: EffectSQLiteNodeDatabase,
  directory: string,
  uploadAudio: (name: string, data: string) => Workflow<unknown>,
) {
  const root = join(directory, "community-assets");
  const storedBytes = (hash: string) =>
    external(async (signal) => {
      try {
        return await readFile(join(root, hash), { signal });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT")
          return undefined;
        throw error;
      }
    });
  yield* external(() => mkdir(root, { recursive: true, mode: 0o700 }));
  yield* db.run(
    sql`CREATE TABLE IF NOT EXISTS community_asset_blobs(hash TEXT PRIMARY KEY,status TEXT NOT NULL,json TEXT NOT NULL)`,
  );
  yield* db.run(
    sql`CREATE TABLE IF NOT EXISTS community_asset_owners(app_id TEXT PRIMARY KEY,hashes TEXT NOT NULL)`,
  );
  // Reservations precede writes. Recover completed renames, release absent writes,
  // and remove only untracked files; committed publication bytes are retained.
  const pending = yield* db
    .select()
    .from(blobs)
    .where(eq(blobs.status, "pending"));
  for (const row of pending) {
    const bytes = yield* storedBytes(row.hash);
    if (
      bytes &&
      bytes.length === row.json.bytes &&
      createHash("sha256").update(bytes).digest("hex") === row.hash
    )
      yield* db
        .update(blobs)
        .set({ status: "ready" })
        .where(eq(blobs.hash, row.hash));
    else yield* db.delete(blobs).where(eq(blobs.hash, row.hash));
  }
  const retained = new Set(
    (yield* db.select().from(blobs)).map((row) => row.hash),
  );
  yield* external(async (signal) => {
    for (const name of await readdir(root)) {
      signal.throwIfAborted();
      if (/^[a-f0-9]{64}(?:\.tmp)?$/.test(name) && !retained.has(name))
        await rm(join(root, name), { force: true });
    }
  });
  const lock = yield* Semaphore.make(1);
  const read = (hash: string) =>
    workflow(
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(blobs)
          .where(eq(blobs.hash, hash))
          .get();
        if (!row || row.status !== "ready")
          throw new RequestError("Community asset not found", 404);
        const bytes = yield* storedBytes(hash);
        if (
          !bytes ||
          bytes.length !== row.json.bytes ||
          createHash("sha256").update(bytes).digest("hex") !== hash
        )
          throw new RequestError("Community asset damaged", 409);
        return { asset: row.json, bytes };
      }),
    );
  // Design restore writes only immutable media. It neither installs an app
  // nor adds historical audio to the user's sound library.
  const install = (
    assets: readonly CommunityAssetPayload[],
    owner?: { appId: string; componentHashes: readonly string[] },
  ) =>
    workflow(
      lock.withPermit(
        Effect.gen(function* () {
          const appId = owner?.appId;
          if (
            assets.reduce((sum, asset) => sum + asset.bytes, 0) >
            (appId === undefined ? 48 : 32) * 1024 * 1024
          )
            throw new RequestError(
              appId === undefined
                ? "Design assets exceed 48 MiB"
                : "App assets exceed 32 MiB",
              422,
            );
          const registered = yield* db.select().from(owners);
          if (
            appId !== undefined &&
            !registered.some((row) => row.appId === appId) &&
            registered.length >= 64
          )
            throw new RequestError("Community asset owner limit reached", 409);
          const validated = new Map(
            assets.map((asset) => [
              asset.hash,
              { asset, bytes: validate(asset) },
            ]),
          );
          const hashes = [
            ...new Set(owner?.componentHashes ?? validated.keys()),
          ];
          const prepared = hashes.map((hash) => {
            const item = validated.get(hash);
            if (!item) throw new RequestError("Missing component media", 422);
            return item;
          });
          const existing = yield* db.select().from(blobs);
          const accounted = new Map(
            existing.map((row) => [row.hash, row.json]),
          );
          for (const { asset } of prepared) {
            const previous = accounted.get(asset.hash);
            if (
              previous &&
              (previous.bytes !== asset.bytes || previous.mime !== asset.mime)
            )
              throw new RequestError(
                "Asset metadata conflicts with stored bytes",
                422,
              );
          }
          const missing = prepared.filter(
            ({ asset }) => !accounted.has(asset.hash),
          );
          if (
            Array.from(accounted.values()).reduce(
              (n, asset) => n + asset.bytes,
              0,
            ) +
              missing.reduce((n, item) => n + item.bytes.length, 0) >
            256 * 1024 * 1024
          )
            throw new RequestError(
              "Community asset storage exceeds 256 MiB",
              409,
            );
          // Sound-library copies are independent of HTML media retention.
          if (appId !== undefined)
            for (const { asset } of validated.values()) {
              if (asset.mime.startsWith("audio/"))
                yield* uploadAudio(asset.path, asset.data);
            }
          for (const { asset, bytes } of prepared) {
            if (
              existing.some(
                (row) => row.hash === asset.hash && row.status === "ready",
              ) &&
              (yield* storedBytes(asset.hash))?.equals(bytes)
            )
              continue;
            const { data: _data, ...descriptor } = asset;
            // Do not release the permit while a filesystem Promise can still write.
            // A crash leaves a counted reservation which startup reconciles.
            yield* Effect.uninterruptible(
              Effect.gen(function* () {
                yield* db
                  .insert(blobs)
                  .values({
                    hash: asset.hash,
                    status: "pending",
                    json: descriptor,
                  })
                  .onConflictDoNothing();
                yield* external(async () => {
                  const temporary = join(root, `${asset.hash}.tmp`);
                  try {
                    await writeFile(temporary, bytes, { mode: 0o600 });
                    await rename(temporary, join(root, asset.hash));
                  } finally {
                    await rm(temporary, { force: true });
                  }
                });
                yield* db
                  .update(blobs)
                  .set({ status: "ready" })
                  .where(eq(blobs.hash, asset.hash));
              }),
            );
          }
          if (appId !== undefined)
            yield* db
              .insert(owners)
              .values({ appId, hashes })
              .onConflictDoUpdate({
                target: owners.appId,
                set: { hashes },
              });
          return { ok: true as const };
        }),
      ),
    );
  const handlers: EffectApiHandlersFor<"/api/community-assets/"> = {
    "/api/community-assets/configure": ({ assets, ...owner }) =>
      install(assets, owner),
    "/api/community-assets/restore": ({ assets }) => install(assets),
    "/api/community-assets/read": ({ hash }) =>
      read(hash).pipe(
        Effect.map(({ asset, bytes }) => ({
          ...asset,
          data: bytes.toString("base64"),
        })),
      ),
    "/api/community-assets/remove": ({ appId }) =>
      workflow(
        db
          .delete(owners)
          .where(eq(owners.appId, appId))
          .pipe(Effect.as({ ok: true as const })),
      ),
  };
  return { handlers, read };
});
