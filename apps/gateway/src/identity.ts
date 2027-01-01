import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { and, eq, count } from "drizzle-orm";
import { createHash } from "node:crypto";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  gatewayTenants,
  gatewayHosts,
  pluginRelayEndpoints,
} from "./persistence.ts";

const id = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,79}$/),
);
const credential = Schema.String.check(
  Schema.isMinLength(16),
  Schema.isMaxLength(4096),
);
const expiry = Schema.NullOr(
  Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
);
export const TenantSchema = Schema.Struct({
  id,
  status: Schema.Literals(["active", "suspended"]),
  remote: Schema.Struct({ enabled: Schema.Boolean, expiresAt: expiry }),
});
export const HostIdentitySchema = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9-]{8,80}$/)),
  tenantId: id,
  token: credential,
  enabled: Schema.Boolean,
});
export type TenantConfiguration = Schema.Schema.Type<typeof TenantSchema>;
export type HostConfiguration = Schema.Schema.Type<typeof HostIdentitySchema>;
export const GatewayConfigurationSchema = Schema.Struct({
  tenants: Schema.Array(TenantSchema).check(Schema.isMaxLength(1024)),
  hosts: Schema.Array(HostIdentitySchema).check(Schema.isMaxLength(4096)),
});
export type GatewayConfiguration = Schema.Schema.Type<
  typeof GatewayConfigurationSchema
>;
export const credentialHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const permitted = (enabled: boolean, expiresAt: number | null, now: number) =>
  enabled && (expiresAt === null || expiresAt > now);

/** Durable authority is independent of an attached socket or a client-supplied ID.
 * Administration is process-local; the public listener exposes no provisioning API. */
export function gatewayIdentity(orm: EffectSQLiteNodeDatabase, now = Date.now) {
  const host = (hostId: string) =>
    orm
      .select({ host: gatewayHosts, tenant: gatewayTenants })
      .from(gatewayHosts)
      .innerJoin(gatewayTenants, eq(gatewayHosts.tenantId, gatewayTenants.id))
      .where(eq(gatewayHosts.id, hostId))
      .get();
  const requireHost = (hostId: string, hash?: string) =>
    workflow(
      Effect.gen(function* () {
        const row = yield* host(hostId);
        if (
          !row ||
          !row.host.enabled ||
          row.tenant.status !== "active" ||
          (hash !== undefined && row.host.credentialHash !== hash)
        )
          return yield* Effect.fail(
            new RequestError("Host authentication required", 401),
          );
        return row;
      }),
    );
  const saveTenant = (input: TenantConfiguration) =>
    workflow(
      Effect.gen(function* () {
        const tenant = yield* Effect.try({
          try: () => Schema.decodeUnknownSync(TenantSchema)(input),
          catch: () => new RequestError("Invalid tenant configuration"),
        });
        return yield* orm.transaction(() =>
          Effect.gen(function* () {
            const previous = yield* orm
              .select()
              .from(gatewayTenants)
              .where(eq(gatewayTenants.id, tenant.id))
              .get();
            if (
              !previous &&
              (yield* orm.select({ n: count() }).from(gatewayTenants).get())!
                .n >= 1024
            )
              return yield* Effect.fail(
                new RequestError("Gateway tenant capacity reached", 503),
              );
            const value = {
              id: tenant.id,
              status: tenant.status,
              remoteEnabled: tenant.remote.enabled,
              remoteExpiresAt: tenant.remote.expiresAt,
            };
            yield* orm
              .insert(gatewayTenants)
              .values(value)
              .onConflictDoUpdate({ target: gatewayTenants.id, set: value });
          }),
        );
      }),
    );
  const saveHost = (input: HostConfiguration) =>
    workflow(
      Effect.gen(function* () {
        const value = yield* Effect.try({
          try: () => Schema.decodeUnknownSync(HostIdentitySchema)(input),
          catch: () => new RequestError("Invalid host configuration"),
        });
        return yield* orm.transaction(() =>
          Effect.gen(function* () {
            if (
              !(yield* orm
                .select()
                .from(gatewayTenants)
                .where(eq(gatewayTenants.id, value.tenantId))
                .get())
            )
              return yield* Effect.fail(
                new RequestError("Tenant not found", 404),
              );
            const previous = yield* orm
              .select()
              .from(gatewayHosts)
              .where(eq(gatewayHosts.id, value.id))
              .get();
            if (previous && previous.tenantId !== value.tenantId)
              return yield* Effect.fail(
                new RequestError(
                  "A host cannot be transferred between tenants",
                  409,
                ),
              );
            if (!previous) {
              const total = (yield* orm
                .select({ n: count() })
                .from(gatewayHosts)
                .get())!.n;
              const owned = (yield* orm
                .select({ n: count() })
                .from(gatewayHosts)
                .where(eq(gatewayHosts.tenantId, value.tenantId))
                .get())!.n;
              if (total >= 4096 || owned >= 64)
                return yield* Effect.fail(
                  new RequestError("Gateway host capacity reached", 503),
                );
            }
            const hash = credentialHash(value.token);
            const existingCredential = yield* orm
              .select({ id: gatewayHosts.id })
              .from(gatewayHosts)
              .where(eq(gatewayHosts.credentialHash, hash))
              .get();
            if (existingCredential && existingCredential.id !== value.id)
              return yield* Effect.fail(
                new RequestError(
                  "Use a distinct credential for each host",
                  409,
                ),
              );
            const row = {
              id: value.id,
              tenantId: value.tenantId,
              credentialHash: hash,
              enabled: value.enabled,
            };
            yield* orm
              .insert(gatewayHosts)
              .values(row)
              .onConflictDoUpdate({ target: gatewayHosts.id, set: row });
          }),
        );
      }),
    );
  return {
    saveTenant,
    saveHost,
    configure: (input: GatewayConfiguration) =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            const configuration = yield* Effect.try({
              try: () =>
                Schema.decodeUnknownSync(GatewayConfigurationSchema)(input),
              catch: () => new RequestError("Invalid gateway configuration"),
            });
            for (const tenant of configuration.tenants)
              yield* saveTenant(tenant);
            for (const host of configuration.hosts) yield* saveHost(host);
          }),
        ),
      ),
    authenticateHost: (token: string, hostId: string) =>
      requireHost(hostId, credentialHash(token)),
    requireHost,
    remote: (hostId: string) =>
      requireHost(hostId).pipe(
        Effect.flatMap((row) =>
          permitted(row.tenant.remoteEnabled, row.tenant.remoteExpiresAt, now())
            ? Effect.succeed(row)
            : Effect.fail(
                new RequestError(
                  "Remote access is not active for this account",
                  403,
                ),
              ),
        ),
      ),
    eventEndpoint: (endpointId: string) =>
      workflow(
        Effect.gen(function* () {
          const endpoint = yield* orm
            .select({ host: pluginRelayEndpoints.host })
            .from(pluginRelayEndpoints)
            .where(eq(pluginRelayEndpoints.id, endpointId))
            .get();
          if (!endpoint)
            return yield* Effect.fail(
              new RequestError("Webhook is unavailable", 404),
            );
          return yield* requireHost(endpoint.host);
        }),
      ),
    activeHosts: () =>
      workflow(
        orm
          .select({ id: gatewayHosts.id, hash: gatewayHosts.credentialHash })
          .from(gatewayHosts)
          .innerJoin(
            gatewayTenants,
            eq(gatewayHosts.tenantId, gatewayTenants.id),
          )
          .where(
            and(
              eq(gatewayHosts.enabled, true),
              eq(gatewayTenants.status, "active"),
            ),
          ),
      ),
  };
}
