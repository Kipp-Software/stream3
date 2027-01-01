import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { count, eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { devices, remoteConfiguration } from "./schema.ts";
import type { RemoteOwner } from "./service.ts";

export const makeRemoteOwner = Effect.fn(function* (options: {
  orm: EffectSQLiteNodeDatabase;
  hostId: string;
  adminToken: string;
}) {
  const { orm } = options;
  let configuration = yield* orm
    .select()
    .from(remoteConfiguration)
    .where(eq(remoteConfiguration.id, 1))
    .get();
  if (!configuration)
    return yield* Effect.fail(
      new RequestError("Live remote configuration is missing", 500),
    );
  const writes = yield* Semaphore.make(1);
  const hash = (value: string) =>
    createHash("sha256").update(value).digest("hex");
  const owner: RemoteOwner = {
    get state() {
      return {
        hostId: options.hostId,
        hostName: configuration!.hostName,
        remoteEnabled: configuration!.enabled,
        testEntitlement: configuration!.testEntitlement,
      };
    },
    isAdministrator: (token) => token === options.adminToken,
    role: (token) =>
      workflow(
        Effect.gen(function* () {
          if (token === options.adminToken) return "admin" as const;
          return (yield* orm
            .select({ id: devices.id })
            .from(devices)
            .where(eq(devices.hash, hash(token)))
            .get())
            ? ("remote" as const)
            : null;
        }),
      ),
    configure: (input) =>
      workflow(
        writes.withPermit(
          Effect.gen(function* () {
            if (
              input.testEntitlement !== undefined &&
              process.env.STREAM3_DEMO_BILLING !== "1"
            )
              return yield* Effect.fail(
                new RequestError("Test billing is disabled", 403),
              );
            const next = yield* orm.transaction(() =>
              Effect.gen(function* () {
                const [saved] = yield* orm
                  .update(remoteConfiguration)
                  .set({
                    hostName: input.hostName?.trim()
                      ? input.hostName.slice(0, 80)
                      : configuration!.hostName,
                    enabled: input.enabled ?? configuration!.enabled,
                    testEntitlement:
                      input.testEntitlement ?? configuration!.testEntitlement,
                  })
                  .where(eq(remoteConfiguration.id, 1))
                  .returning();
                return saved;
              }),
            );
            configuration = next;
          }),
        ),
      ),
    revoke: (id) =>
      workflow(orm.delete(devices).where(eq(devices.id, id)).run()),
    pair: (name) =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            const usage = yield* orm
              .select({ count: count() })
              .from(devices)
              .get();
            if ((usage?.count ?? 0) >= 32)
              return yield* Effect.fail(
                new RequestError(
                  "Remove an unused remote device before pairing another (32 maximum)",
                  409,
                ),
              );
            const token = randomBytes(32).toString("base64url");
            yield* orm.insert(devices).values({
              id: randomUUID(),
              name: name.slice(0, 80),
              hash: hash(token),
              created: new Date().toISOString(),
            });
            return token;
          }),
        ),
      ),
  };
  return owner;
});
