import { configureCollection } from "../automation/collection-index.ts";
import type {
  ApiInput,
  CommunityCollectionMigration,
} from "@stream3/contracts";
import { migrateCommunityCollections } from "../automation/storage.ts";
import * as Effect from "effect/Effect";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { communityResourceClaims as claims } from "./resources-schema.ts";
import { scheduledJobs } from "../automation/storage-schema.ts";

/** Claims survive uninstall so retained user data cannot be adopted by another app. */
export function communityResources(db: EffectSQLiteNodeDatabase) {
  const register = ({
    appId,
    resources,
    migrationSteps = [],
  }: Pick<
    ApiInput<"/api/community-runtime/configure">,
    "appId" | "resources"
  > & { migrationSteps?: readonly CommunityCollectionMigration[] }) =>
    workflow(
      db.transaction(() =>
        Effect.gen(function* () {
          yield* db.run(
            sql`delete from automation_app_balances where app=${appId}`,
          );
          for (const definition of resources.sharedBalances ?? [])
            yield* db.run(
              sql`insert into automation_app_balances values (${appId},${definition})`,
            );
          const requested = [
            ...resources.collections.map((namespace) => ({
              kind: "collection" as const,
              namespace,
            })),
            ...resources.jobNamespaces.map((namespace) => ({
              kind: "jobs" as const,
              namespace,
            })),
          ];
          const previousClaims = yield* db
            .select()
            .from(claims)
            .where(eq(claims.appId, appId));
          const retired = previousClaims.filter(
            (claim) =>
              !requested.some(
                (next) =>
                  next.kind === claim.kind &&
                  next.namespace === claim.namespace,
              ),
          );
          for (const claim of retired) {
            yield* db
              .update(claims)
              .set({ status: "retained" })
              .where(
                and(
                  eq(claims.kind, claim.kind),
                  eq(claims.namespace, claim.namespace),
                ),
              );
            if (claim.kind === "jobs")
              yield* db
                .update(scheduledJobs)
                .set({ status: "cancelled" })
                .where(
                  and(
                    eq(scheduledJobs.namespace, claim.namespace),
                    eq(scheduledJobs.status, "scheduled"),
                  ),
                );
          }
          for (const claim of requested) {
            const previous = yield* db
              .select()
              .from(claims)
              .where(
                and(
                  eq(claims.kind, claim.kind),
                  eq(claims.namespace, claim.namespace),
                ),
              )
              .get();
            if (previous && previous.appId !== appId)
              throw new RequestError(
                `Resource namespace is owned by another app: ${claim.namespace}`,
                409,
              );
            yield* db
              .insert(claims)
              .values({ ...claim, appId, status: "active" })
              .onConflictDoUpdate({
                target: [claims.kind, claims.namespace],
                set: { status: "active" },
              });
          }
          // Each activation invalidates a pending retained-data review, even if no row changed.
          for (const name of resources.collections)
            if (
              previousClaims.some(
                (c) =>
                  c.kind === "collection" &&
                  c.namespace === name &&
                  c.status === "retained",
              )
            )
              yield* db.run(
                sql`insert into automation_collection_generations values (${name},1) on conflict(collection) do update set generation=generation+1`,
              );
          // Only the final migration shape must satisfy the target model.
          if (migrationSteps.length)
            yield* migrateCommunityCollections(
              db,
              appId,
              migrationSteps,
              resources.models ?? [],
            );
          for (const name of resources.collections)
            yield* configureCollection(
              db,
              name,
              resources.models?.find((m) => m.collection === name) ?? null,
            );
          if (
            ((yield* db.select({ n: count() }).from(claims).get())?.n ?? 0) >
            4096
          )
            throw new RequestError(
              "Community resource claim capacity reached (4096)",
              409,
            );
          if (
            ((yield* db
              .select({ n: count() })
              .from(claims)
              .where(eq(claims.appId, appId))
              .get())?.n ?? 0) > 64
          )
            throw new RequestError(
              "App resource claim capacity reached (64 retained namespaces)",
              409,
            );
          return { ok: true as const };
        }),
      ),
    );
  const retire = (appId: string) =>
    workflow(
      db.transaction(() =>
        Effect.gen(function* () {
          yield* db.run(
            sql`delete from automation_app_balances where app=${appId}`,
          );

          const owned = yield* db
            .select()
            .from(claims)
            .where(eq(claims.appId, appId));
          const jobs = owned
            .filter((claim) => claim.kind === "jobs")
            .map((claim) => claim.namespace);
          if (jobs.length)
            yield* db
              .update(scheduledJobs)
              .set({ status: "cancelled" })
              .where(
                and(
                  inArray(scheduledJobs.namespace, jobs),
                  eq(scheduledJobs.status, "scheduled"),
                ),
              );
          yield* db
            .update(claims)
            .set({ status: "retained" })
            .where(eq(claims.appId, appId));
          return { ok: true as const };
        }),
      ),
    );
  return { register, retire };
}
