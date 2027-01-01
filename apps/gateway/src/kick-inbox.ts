import * as Effect from "effect/Effect";
import { createHash, randomUUID } from "node:crypto";
import { and, eq, sql, count } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type { PlatformEvent } from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  gatewayHosts,
  gatewayTenants,
  kickAccounts,
  kickEvents,
} from "./persistence.ts";

export const kickInboxLimits = {
  total: { events: 10_000, bytes: 64 * 1024 * 1024 },
  tenant: { events: 4_000, bytes: 24 * 1024 * 1024 },
  host: { events: 1_000, bytes: 8 * 1024 * 1024 },
};

export function kickDeliveryIdentity(accountId: string, event: PlatformEvent) {
  return {
    accountId,
    incarnation: randomUUID(),
    fingerprint: createHash("sha256")
      .update(JSON.stringify(event))
      .digest("hex"),
    revision: randomUUID(),
    reason: null,
  };
}

/** Verified fan-out and capacity reservation commit together. Retry duplicates
 * need no additional capacity. Accepted rows survive age, restart and overload. */
export const admitKickEvent = (
  orm: EffectSQLiteNodeDatabase,
  account: string,
  event: PlatformEvent,
  received: number,
) =>
  workflow(
    orm.transaction(() =>
      Effect.gen(function* () {
        const hosts = yield* orm
          .select({ host: kickAccounts.host, tenant: gatewayHosts.tenantId })
          .from(kickAccounts)
          .innerJoin(gatewayHosts, eq(gatewayHosts.id, kickAccounts.host))
          .innerJoin(
            gatewayTenants,
            eq(gatewayTenants.id, gatewayHosts.tenantId),
          )
          .where(
            and(
              eq(kickAccounts.account, account),
              eq(kickAccounts.verified, true),
              eq(gatewayHosts.enabled, true),
              eq(gatewayTenants.status, "active"),
            ),
          );
        if (!hosts.length) return hosts;
        const usage = yield* orm
          .select({
            host: kickEvents.host,
            tenant: gatewayHosts.tenantId,
            events: count(),
            bytes:
              sql<number>`coalesce(sum(length(cast(${kickEvents.event} as blob))),0)`.mapWith(
                Number,
              ),
          })
          .from(kickEvents)
          .leftJoin(gatewayHosts, eq(gatewayHosts.id, kickEvents.host))
          .groupBy(kickEvents.host, gatewayHosts.tenantId);
        const total = { events: 0, bytes: 0 };
        const tenants = new Map<string, { events: number; bytes: number }>();
        for (const row of usage) {
          total.events += row.events;
          total.bytes += row.bytes;
          if (row.tenant) {
            const previous = tenants.get(row.tenant) ?? { events: 0, bytes: 0 };
            tenants.set(row.tenant, {
              events: previous.events + row.events,
              bytes: previous.bytes + row.bytes,
            });
          }
        }
        const bytes = Buffer.byteLength(JSON.stringify(event));
        const fits = (
          used: { events: number; bytes: number },
          limit: { events: number; bytes: number },
        ) =>
          used.events + 1 <= limit.events && used.bytes + bytes <= limit.bytes;
        for (const owner of hosts) {
          const duplicate = yield* orm
            .select({ id: kickEvents.id, event: kickEvents.event })
            .from(kickEvents)
            .where(
              and(eq(kickEvents.host, owner.host), eq(kickEvents.id, event.id)),
            )
            .get();
          if (duplicate) {
            if (JSON.stringify(duplicate.event) !== JSON.stringify(event))
              return yield* Effect.fail(
                new RequestError(
                  "Kick event identity conflicts with a retained notification",
                  409,
                ),
              );
            continue;
          }
          const host = usage.find((row) => row.host === owner.host) ?? {
            events: 0,
            bytes: 0,
          };
          const tenant = tenants.get(owner.tenant) ?? { events: 0, bytes: 0 };
          if (
            !fits(total, kickInboxLimits.total) ||
            !fits(tenant, kickInboxLimits.tenant) ||
            !fits(host, kickInboxLimits.host)
          )
            return yield* Effect.fail(
              new RequestError(
                "Kick inbox is full; retry after acknowledged deliveries drain",
                503,
              ),
            );
          yield* orm.insert(kickEvents).values({
            host: owner.host,
            id: event.id,
            event,
            received,
            delivery: kickDeliveryIdentity(account, event),
          });
          total.events++;
          total.bytes += bytes;
          tenants.set(owner.tenant, {
            events: tenant.events + 1,
            bytes: tenant.bytes + bytes,
          });
        }
        return hosts;
      }),
    ),
  );
