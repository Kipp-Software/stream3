import type { WebhookDeliveryClass } from "@stream3/contracts";
import * as Effect from "effect/Effect";
import { count, eq, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { RequestError } from "@stream3/workflows/errors";
import {
  gatewayHosts,
  pluginRelayEndpoints,
  pluginRelayInbox,
  pluginRelayReceipts,
} from "./persistence.ts";

export const pluginInboxLimits = {
  tenant: { events: 20_000, bytes: 128 * 1024 * 1024, receipts: 200_000 },
  total: { events: 40_000, bytes: 256 * 1024 * 1024, receipts: 400_000 },
};
type Usage = { events: number; bytes: number; receipts: number };
/** Called within admission's transaction, after duplicate detection and expired
 * receipt pruning. Pending entries reserve a future receipt slot as well. */
export const checkPluginInboxCapacity = Effect.fn(function* (
  orm: EffectSQLiteNodeDatabase,
  host: string,
  bytes: number,
  hostLimits: Usage,
  deliveryClass: WebhookDeliveryClass = "durable",
) {
  const owner = yield* orm
    .select({ tenant: gatewayHosts.tenantId })
    .from(gatewayHosts)
    .where(eq(gatewayHosts.id, host))
    .get();
  // Aggregate receipt keys before joining ownership: one lookup per endpoint,
  // rather than two ownership lookups for every retained receipt.
  const inboxUsage = orm
    .select({
      endpoint: pluginRelayInbox.endpoint,
      events: count().as("events"),
      bytes: sql<number>`coalesce(sum(${pluginRelayInbox.bytes}),0)`
        .mapWith(Number)
        .as("bytes"),
    })
    .from(pluginRelayInbox)
    .groupBy(pluginRelayInbox.endpoint)
    .as("inbox_usage");
  const receiptUsage = orm
    .select({
      endpoint: pluginRelayReceipts.endpoint,
      receipts: count().as("receipts"),
    })
    .from(pluginRelayReceipts)
    .groupBy(pluginRelayReceipts.endpoint)
    .as("receipt_usage");
  const inbox = yield* orm
    .select({
      host: pluginRelayEndpoints.host,
      tenant: gatewayHosts.tenantId,
      events: inboxUsage.events,
      bytes: inboxUsage.bytes,
    })
    .from(inboxUsage)
    .leftJoin(
      pluginRelayEndpoints,
      eq(inboxUsage.endpoint, pluginRelayEndpoints.id),
    )
    .leftJoin(gatewayHosts, eq(pluginRelayEndpoints.host, gatewayHosts.id));
  const receipts = yield* orm
    .select({
      host: pluginRelayEndpoints.host,
      tenant: gatewayHosts.tenantId,
      receipts: receiptUsage.receipts,
    })
    .from(receiptUsage)
    .leftJoin(
      pluginRelayEndpoints,
      eq(receiptUsage.endpoint, pluginRelayEndpoints.id),
    )
    .leftJoin(gatewayHosts, eq(pluginRelayEndpoints.host, gatewayHosts.id));
  const total: Usage = { events: 0, bytes: 0, receipts: 0 };
  const tenant: Usage = { ...total },
    machine: Usage = { ...total };
  for (const row of inbox) {
    total.events += row.events;
    total.bytes += row.bytes;
    if (owner && row.tenant === owner.tenant) {
      tenant.events += row.events;
      tenant.bytes += row.bytes;
    }
    if (row.host === host) {
      machine.events += row.events;
      machine.bytes += row.bytes;
    }
  }
  for (const row of receipts) {
    total.receipts += row.receipts;
    if (owner && row.tenant === owner.tenant) tenant.receipts += row.receipts;
    if (row.host === host) machine.receipts += row.receipts;
  }
  // Display traffic may use the lower half of each shared budget. Durable
  // admissions can use the entire budget, without evicting accepted work.
  const share = deliveryClass === "display" ? 0.5 : 1;
  const full = (used: Usage, limit: Usage) =>
    used.events + 1 > limit.events * share ||
    used.bytes + bytes > limit.bytes * share ||
    used.events + used.receipts + 1 > limit.receipts * share;
  if (
    full(machine, hostLimits) ||
    full(tenant, pluginInboxLimits.tenant) ||
    full(total, pluginInboxLimits.total)
  )
    return yield* Effect.fail(
      new RequestError("Plugin webhook inbox is full; retry delivery", 503),
    );
});
