import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import { asc, count, eq, isNotNull, sql } from "drizzle-orm";
import { parsePluginManifest, type InstalledPlugin } from "@stream3/contracts";
import { communityPlugins, pluginRevision } from "./schema.ts";
import { RequestError } from "@stream3/workflows/errors";
import { workflow } from "@stream3/workflows";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type { EffectApiHandlersFor } from "../api-router.ts";
export function pluginDigest(manifest: InstalledPlugin["manifest"]) {
  return createHash("sha256").update(JSON.stringify(manifest)).digest("hex");
}

export function pluginHandlers(store: {
  orm: EffectSQLiteNodeDatabase;
}): Omit<
  EffectApiHandlersFor<"/api/plugins/">,
  | "/api/plugins/data"
  | "/api/plugins/players"
  | "/api/plugins/webhooks"
  | "/api/plugins/webhooks/configure"
  | "/api/plugins/webhooks/inbox"
  | "/api/plugins/webhooks/discard"
> {
  const current = (id: string) =>
    store.orm
      .select()
      .from(communityPlugins)
      .where(eq(communityPlugins.id, id))
      .pipe(Effect.map((rows) => rows[0]));
  return {
    "/api/plugins/list": () =>
      workflow(
        Effect.gen(function* () {
          const rows = yield* store.orm
            .select()
            .from(communityPlugins)
            .where(isNotNull(communityPlugins.json))
            .orderBy(asc(communityPlugins.id));
          return { plugins: rows.map((row) => row.json!) };
        }),
      ),
    "/api/plugins/install": ({ preview, expectedRevision }) =>
      workflow(
        Effect.gen(function* () {
          const manifest = yield* Effect.try({
            try: () => parsePluginManifest(preview.manifest),
            catch: (error) => new RequestError((error as Error).message),
          });
          if (pluginDigest(manifest) !== preview.digest)
            return yield* Effect.fail(
              new RequestError(
                "The plugin preview changed. Review the manifest again.",
                409,
              ),
            );
          return yield* workflow(
            store.orm.transaction(() =>
              Effect.gen(function* () {
                const previous = yield* current(manifest.id);
                if (
                  (previous?.json ? previous.revision : 0) !== expectedRevision
                )
                  return yield* Effect.fail(
                    new RequestError(
                      "This plugin changed. Refresh and review the update again.",
                      409,
                    ),
                  );
                if (!previous?.json) {
                  const [total] = yield* store.orm
                    .select({ value: count() })
                    .from(communityPlugins)
                    .where(isNotNull(communityPlugins.json));
                  if (total.value >= 64)
                    return yield* Effect.fail(
                      new RequestError(
                        "Remove an unused plugin before installing another (64 maximum).",
                        409,
                      ),
                    );
                }
                const [next] = yield* store.orm
                  .update(pluginRevision)
                  .set({ value: sql`${pluginRevision.value} + 1` })
                  .where(eq(pluginRevision.id, 1))
                  .returning({ value: pluginRevision.value });
                const installed: InstalledPlugin = {
                  manifest,
                  digest: preview.digest,
                  origin: preview.origin,
                  revision: next.value,
                  installedAt: new Date().toISOString(),
                };
                yield* store.orm
                  .insert(communityPlugins)
                  .values({
                    id: manifest.id,
                    revision: installed.revision,
                    json: installed,
                  })
                  .onConflictDoUpdate({
                    target: communityPlugins.id,
                    set: { revision: installed.revision, json: installed },
                  })
                  .run();
                return installed;
              }),
            ),
          );
        }),
      ),
    "/api/plugins/remove": ({ id, expectedRevision }) =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            const previous = yield* current(id);
            if (!previous?.json || previous.revision !== expectedRevision)
              return yield* Effect.fail(
                new RequestError(
                  "This plugin changed. Refresh before removing it.",
                  409,
                ),
              );
            yield* store.orm
              .delete(communityPlugins)
              .where(eq(communityPlugins.id, id))
              .run();
            return { ok: true as const };
          }),
        ),
      ),
  };
}
