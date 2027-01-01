import { webhookFingerprint } from "@stream3/providers/webhooks";
import { checkPluginInboxCapacity } from "./plugin-inbox-budget.ts";
import {
  PluginRelayRegistrationSchema,
  webhookReplayWindow,
  type PluginRelayDeliveryFrame,
  type WebhookDeliveryClass,
  type PluginDeliveryOutcome,
  type WebhookProvider,
  type WebhookHeaders,
  type PlatformEvent,
} from "@stream3/contracts";
import { createHash } from "node:crypto";
import { and, asc, count, eq, inArray, lt, or, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";
import type { WebSocket } from "ws";
import { RequestError } from "@stream3/workflows/errors";
import {
  PersistenceError,
  workflow,
  superviseConsumer,
  type Workflow,
} from "@stream3/workflows";

import {
  pluginRelayEndpoints,
  pluginRelayInbox,
  pluginRelayReceipts,
} from "./persistence.ts";

type PluginGatewayOptions = {
  origin: string;
  allowLoopbackHttp?: boolean;
  normalize: (
    provider: WebhookProvider,
    body: string,
    sourceId: string,
    tokenDigest: string,
    authorization?: string,
    signed?: { key: string; headers: WebhookHeaders },
  ) => PlatformEvent | null;
  now?: () => number;
  maxEvents?: number;
  maxBytes?: number;
  maxReceipts?: number;
};
const retryHorizon = webhookReplayWindow.durable;
export const pluginRelayEndpointId = (host: string, source: string) =>
  `pw_${createHash("sha256")
    .update(JSON.stringify([host, source]))
    .digest("hex")
    .slice(0, 32)}`;

/** Authenticated registration is a protocol-boundary responsibility. Accepted
 * normalized events remain durable until the owning host acknowledges its commit. */
export class PluginGateway {
  private verificationKeys = new Map<
    string,
    { revision: number; key: string }
  >();
  private statuses = new Map<
    string,
    { peer: WebSocket; values: Map<string, string> }
  >();
  private deliveries = new Map<
    string,
    { peer: WebSocket; sent: Map<string, number> }
  >();
  private readonly now: () => number;
  private readonly maxEvents: number;
  private readonly maxBytes: number;
  private readonly maxReceipts: number;
  private constructor(
    private readonly orm: EffectSQLiteNodeDatabase,
    private readonly peers: Map<string, WebSocket>,
    private readonly options: PluginGatewayOptions,
    private readonly serial: Semaphore.Semaphore,
    private readonly admission: Semaphore.Semaphore,
  ) {
    this.now = options.now ?? Date.now;
    this.maxEvents = options.maxEvents ?? 10_000;
    this.maxBytes = options.maxBytes ?? 64 * 1024 * 1024;
    this.maxReceipts = options.maxReceipts ?? 100_000;
  }
  static make(
    orm: EffectSQLiteNodeDatabase,
    peers: Map<string, WebSocket>,
    options: PluginGatewayOptions,
  ) {
    return Effect.gen(function* () {
      const origin = yield* Effect.try({
        try: () => new URL(options.origin),
        catch: () => new RequestError("Invalid plugin relay origin"),
      });
      if (
        !(
          origin.protocol === "https:" ||
          (options.allowLoopbackHttp === true &&
            origin.protocol === "http:" &&
            ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname))
        ) ||
        origin.username ||
        origin.password ||
        origin.pathname !== "/" ||
        origin.search ||
        origin.hash
      )
        return yield* Effect.fail(
          new RequestError(
            "Plugin webhooks require a public HTTPS gateway origin",
          ),
        );
      for (const limit of [
        options.maxEvents ?? 10_000,
        options.maxBytes ?? 64 * 1024 * 1024,
        options.maxReceipts ?? 100_000,
      ])
        if (!Number.isSafeInteger(limit) || limit < 1)
          return yield* Effect.fail(
            new RequestError("Invalid plugin relay capacity"),
          );
      const gateway = new PluginGateway(
        orm,
        peers,
        { ...options, origin: origin.origin },
        yield* Semaphore.make(1),
        yield* Semaphore.make(16),
      );
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          gateway.verificationKeys.clear();
          gateway.deliveries.clear();
          gateway.statuses.clear();
        }),
      );
      yield* Effect.forkScoped(
        Effect.forever(
          Effect.sleep("1 second").pipe(Effect.andThen(gateway.tick())),
        ).pipe(superviseConsumer("Plugin relay delivery")),
      );
      return gateway;
    });
  }
  private bounded<A>(effect: Workflow<A>): Workflow<A> {
    return this.admission
      .withPermitsIfAvailable(1)(this.serial.withPermit(effect))
      .pipe(
        Effect.flatMap((result) =>
          Option.isSome(result)
            ? Effect.succeed(result.value)
            : Effect.fail(
                new RequestError("Plugin relay is busy; retry delivery", 503),
              ),
        ),
      );
  }
  register(host: string, input: unknown) {
    return this.bounded(
      workflow(
        Effect.gen({ self: this }, function* () {
          if (
            typeof host !== "string" ||
            !Schema.is(PluginRelayRegistrationSchema)(input) ||
            !/^[a-zA-Z0-9._-]{1,200}$/.test(host) ||
            !(
              /^[a-f0-9]{64}$/.test(input.tokenDigest) ||
              (!input.enabled && input.tokenDigest === "")
            )
          )
            return yield* Effect.fail(
              new RequestError("Invalid plugin relay registration"),
            );
          const signed =
            input.provider === "patreon" || input.provider === "fourthwall";
          if (
            signed &&
            input.enabled &&
            (typeof input.verificationKey !== "string" ||
              !input.verificationKey ||
              input.verificationKey.length > 4096 ||
              createHash("sha256")
                .update(input.verificationKey)
                .digest("hex") !== input.tokenDigest)
          )
            return yield* Effect.fail(
              new RequestError("Invalid signed webhook registration"),
            );
          const id = pluginRelayEndpointId(host, input.id);
          yield* this.orm.transaction(() =>
            Effect.gen({ self: this }, function* () {
              const [previous] = yield* this.orm
                .select()
                .from(pluginRelayEndpoints)
                .where(eq(pluginRelayEndpoints.id, id));
              if (
                previous &&
                (previous.revision > input.revision ||
                  previous.provider !== input.provider ||
                  (previous.revision === input.revision &&
                    input.enabled &&
                    previous.tokenDigest !== "" &&
                    previous.tokenDigest !== input.tokenDigest))
              )
                return yield* Effect.fail(
                  new RequestError(
                    "Plugin relay configuration changed; refresh registration",
                    409,
                  ),
                );
              if (!previous) {
                const [total] = yield* this.orm
                  .select({ value: count() })
                  .from(pluginRelayEndpoints)
                  .where(eq(pluginRelayEndpoints.host, host));
                if (total.value >= 64)
                  return yield* Effect.fail(
                    new RequestError(
                      "Plugin relay endpoint limit reached",
                      503,
                    ),
                  );
              }
              yield* this.orm
                .insert(pluginRelayEndpoints)
                .values({
                  id,
                  host,
                  sourceId: input.id,
                  chatOnlyTypes: input.chatOnlyTypes ?? [],
                  provider: input.provider,
                  revision: input.revision,
                  enabled: input.enabled,
                  tokenDigest: input.tokenDigest,
                })
                .onConflictDoUpdate({
                  target: pluginRelayEndpoints.id,
                  set: {
                    chatOnlyTypes: input.chatOnlyTypes ?? [],
                    revision: input.revision,
                    enabled: input.enabled,
                    tokenDigest:
                      input.tokenDigest || previous?.tokenDigest || "",
                  },
                })
                .run();
            }),
          );
          // Signing material lives only in memory. The host keychain is its durable owner.
          if (signed && input.enabled)
            this.verificationKeys.set(id, {
              revision: input.revision,
              key: input.verificationKey!,
            });
          else this.verificationKeys.delete(id);
          const [queue] = yield* this.orm
            .select({
              pending: count(),
              blockedEvents:
                sql<number>`coalesce(sum(case when ${pluginRelayInbox.revision} != ${input.revision} then 1 else 0 end), 0)`.mapWith(
                  Number,
                ),
              oldestReceived: sql<
                number | null
              >`min(${pluginRelayInbox.received})`.mapWith(Number),
              oldestObserved: sql<
                number | null
              >`min(json_extract(${pluginRelayInbox.event}, '$.observedAt'))`.mapWith(
                Number,
              ),
            })
            .from(pluginRelayInbox)
            .where(eq(pluginRelayInbox.endpoint, id));
          return {
            id,
            url: `${this.options.origin}/hooks/plugins/${id}`,
            pending: queue.pending,
            oldestReceived: queue.oldestReceived,
            blockedEvents: queue.blockedEvents,
            error:
              queue.oldestObserved !== null &&
              queue.oldestObserved < this.now() - retryHorizon
                ? "An unacknowledged event is older than the host replay window. It remains queued for recovery."
                : queue.blockedEvents > 0
                  ? "Unacknowledged events belong to an older source configuration. They remain queued for recovery."
                  : null,
          };
        }),
      ),
    );
  }
  private pruneReceipts() {
    const now = this.now();
    return this.orm
      .delete(pluginRelayReceipts)
      .where(
        or(
          lt(pluginRelayReceipts.received, now - webhookReplayWindow.durable),
          and(
            sql`${pluginRelayReceipts.deliveryClass} = 'display'`,
            lt(pluginRelayReceipts.received, now - webhookReplayWindow.display),
          ),
        ),
      );
  }
  accept(
    id: string,
    body: string,
    authorization?: string,
    headers: WebhookHeaders = {},
  ) {
    return this.bounded(
      workflow(
        Effect.gen({ self: this }, function* () {
          if (Buffer.byteLength(body, "utf8") > 65_536)
            return yield* Effect.fail(
              new RequestError("Plugin webhook exceeds 64 KiB", 413),
            );
          const [endpoint] = yield* this.orm
            .select()
            .from(pluginRelayEndpoints)
            .where(eq(pluginRelayEndpoints.id, id));
          if (!endpoint?.enabled)
            return yield* Effect.fail(
              new RequestError("Webhook is unavailable", 404),
            );
          const event = yield* Effect.try({
            try: () =>
              this.options.normalize(
                endpoint.provider,
                body,
                endpoint.sourceId,
                endpoint.tokenDigest,
                authorization,
                this.verificationKeys.get(id)?.revision === endpoint.revision
                  ? { key: this.verificationKeys.get(id)!.key, headers }
                  : undefined,
              ),
            catch: (error) =>
              error instanceof RequestError
                ? error
                : new RequestError("Invalid webhook event"),
          });
          if (!event)
            return { result: { ignored: true, duplicate: false }, host: null };
          if (
            event.sourceId !== endpoint.sourceId ||
            !event.id ||
            event.id.length > 200 ||
            !Number.isSafeInteger(event.observedAt) ||
            event.observedAt < 0
          )
            return yield* Effect.fail(
              new RequestError(
                "Webhook event identity or timestamp is invalid",
              ),
            );
          const deliveryClass: WebhookDeliveryClass =
            endpoint.chatOnlyTypes.includes(event.type) ? "display" : "durable";
          const bytes = Buffer.byteLength(JSON.stringify(event), "utf8");
          if (bytes > 65_536)
            return yield* Effect.fail(
              new RequestError("Normalized webhook exceeds 64 KiB", 413),
            );
          const duplicate = yield* this.orm.transaction(() =>
            Effect.gen({ self: this }, function* () {
              yield* this.pruneReceipts();
              const [receipt] = yield* this.orm
                .select({
                  fingerprint: pluginRelayReceipts.fingerprint,
                  expired: pluginRelayReceipts.expired,
                })
                .from(pluginRelayReceipts)
                .where(
                  and(
                    eq(pluginRelayReceipts.endpoint, id),
                    eq(pluginRelayReceipts.id, event.id),
                  ),
                );
              if (receipt) {
                if (
                  endpoint.provider === "generic" &&
                  receipt.fingerprint !== webhookFingerprint(event)
                )
                  return yield* Effect.fail(
                    new RequestError(
                      receipt.fingerprint
                        ? "Webhook event ID conflicts with accepted content"
                        : "Legacy webhook receipt cannot verify retry content",
                      409,
                    ),
                  );
                if (receipt.expired)
                  return yield* Effect.fail(
                    new RequestError(
                      "Chat delivery expired before Live committed it",
                      410,
                    ),
                  );
                return true;
              }
              const [queued] = yield* this.orm
                .select({ event: pluginRelayInbox.event })
                .from(pluginRelayInbox)
                .where(
                  and(
                    eq(pluginRelayInbox.endpoint, id),
                    eq(pluginRelayInbox.id, event.id),
                  ),
                );
              if (queued) {
                if (
                  endpoint.provider === "generic" &&
                  webhookFingerprint(queued.event) !== webhookFingerprint(event)
                )
                  return yield* Effect.fail(
                    new RequestError(
                      "Webhook event ID conflicts with queued content",
                      409,
                    ),
                  );
                return true;
              }
              if (
                event.observedAt <
                  this.now() - webhookReplayWindow[deliveryClass] ||
                event.observedAt > this.now() + 30_000
              )
                return yield* Effect.fail(
                  new RequestError(
                    "Webhook event timestamp is outside the replay window",
                  ),
                );
              yield* checkPluginInboxCapacity(
                this.orm,
                endpoint.host,
                bytes,
                {
                  events: this.maxEvents,
                  bytes: this.maxBytes,
                  receipts: this.maxReceipts,
                },
                deliveryClass,
              );
              yield* this.orm
                .insert(pluginRelayInbox)
                .values({
                  endpoint: id,
                  id: event.id,
                  event,
                  revision: endpoint.revision,
                  received: this.now(),
                  bytes,
                  deliveryClass,
                })
                .run();
              return false;
            }),
          );
          return { result: { ignored: false, duplicate }, host: endpoint.host };
        }),
      ),
    ).pipe(
      // Advance only after durable admission and after releasing the SQL/admission lock.
      // Delivery is best-effort here: a failed send cannot revoke the committed receipt.
      Effect.tap(({ host }) =>
        host
          ? this.deliver(host).pipe(Effect.catch(() => Effect.void))
          : Effect.void,
      ),
      Effect.map(({ result }) => result),
      Effect.catch((error) =>
        Effect.fail(
          error instanceof PersistenceError
            ? new RequestError(
                "Plugin webhook storage is unavailable; retry delivery",
                503,
              )
            : error,
        ),
      ),
    );
  }
  acknowledge(
    host: string,
    endpoint: string,
    id: string,
    { outcome, revision }: PluginDeliveryOutcome = { outcome: "committed" },
  ) {
    return this.bounded(
      workflow(
        this.orm.transaction(() =>
          Effect.gen({ self: this }, function* () {
            const [owner] = yield* this.orm
              .select()
              .from(pluginRelayEndpoints)
              .where(
                and(
                  eq(pluginRelayEndpoints.id, endpoint),
                  eq(pluginRelayEndpoints.host, host),
                ),
              );
            if (!owner)
              return yield* Effect.fail(
                new RequestError(
                  "Webhook endpoint does not belong to this host",
                  403,
                ),
              );
            const [event] = yield* this.orm
              .select()
              .from(pluginRelayInbox)
              .where(
                and(
                  eq(pluginRelayInbox.endpoint, endpoint),
                  eq(pluginRelayInbox.id, id),
                ),
              );
            if (
              !event ||
              (revision !== undefined && revision !== event.revision)
            )
              return;
            yield* this.orm
              .insert(pluginRelayReceipts)
              .values({
                endpoint,
                id,
                received: Math.max(this.now(), event.event.observedAt),
                deliveryClass:
                  outcome === "expired" ? "display" : event.deliveryClass,
                expired: outcome === "expired",
                fingerprint:
                  owner.provider === "generic"
                    ? webhookFingerprint(event.event)
                    : null,
              })
              .onConflictDoNothing()
              .run();
            yield* this.orm
              .delete(pluginRelayInbox)
              .where(
                and(
                  eq(pluginRelayInbox.endpoint, endpoint),
                  eq(pluginRelayInbox.id, id),
                ),
              )
              .run();
          }),
        ),
      ),
    ).pipe(
      // Host acknowledgement releases the next FIFO entry immediately. The timer
      // remains a watchdog for lost acknowledgements and disconnected/slow peers.
      Effect.tap(() =>
        this.deliver(host).pipe(Effect.catch(() => Effect.void)),
      ),
    );
  }
  private recoveryEndpoint(
    host: string,
    sourceId: string,
    expectedRevision: number,
  ) {
    return workflow(
      Effect.gen({ self: this }, function* () {
        if (
          typeof host !== "string" ||
          typeof sourceId !== "string" ||
          !/^wh_[a-f0-9]{32}$/.test(sourceId) ||
          !Number.isSafeInteger(expectedRevision) ||
          expectedRevision < 1
        )
          return yield* Effect.fail(
            new RequestError("Invalid plugin inbox request"),
          );
        const [endpoint] = yield* this.orm
          .select()
          .from(pluginRelayEndpoints)
          .where(
            and(
              eq(pluginRelayEndpoints.host, host),
              eq(pluginRelayEndpoints.sourceId, sourceId),
            ),
          );
        if (!endpoint)
          return yield* Effect.fail(
            new RequestError("Plugin inbox not found", 404),
          );
        if (endpoint.revision !== expectedRevision)
          return yield* Effect.fail(
            new RequestError(
              "Plugin source configuration changed; refresh before recovery",
              409,
            ),
          );
        return endpoint;
      }),
    );
  }
  inspect(host: string, sourceId: string, expectedRevision: number) {
    return this.bounded(
      workflow(
        Effect.gen({ self: this }, function* () {
          const endpoint = yield* this.recoveryEndpoint(
            host,
            sourceId,
            expectedRevision,
          );
          const [total] = yield* this.orm
            .select({ pending: count() })
            .from(pluginRelayInbox)
            .where(eq(pluginRelayInbox.endpoint, endpoint.id));
          const rows = yield* this.orm
            .select({
              id: pluginRelayInbox.id,
              revision: pluginRelayInbox.revision,
              received: pluginRelayInbox.received,
              event: pluginRelayInbox.event,
            })
            .from(pluginRelayInbox)
            .where(eq(pluginRelayInbox.endpoint, endpoint.id))
            .orderBy(sql`${pluginRelayInbox}.rowid`)
            .limit(20);
          const events: Array<
            (typeof rows)[number] & { discardable: boolean }
          > = [];
          for (const stored of rows) {
            const row = {
              ...stored,
              discardable:
                stored.revision !== endpoint.revision ||
                stored.event.observedAt < this.now() - retryHorizon,
            };
            // Leave headroom for the bounded request ID and WebSocket response envelope.
            if (
              Buffer.byteLength(
                JSON.stringify({
                  events: [...events, row],
                  pending: total.pending,
                }),
                "utf8",
              ) >
              256 * 1024 - 1024
            )
              break;
            events.push(row);
          }
          return { events, pending: total.pending };
        }),
      ),
    );
  }
  discard(
    host: string,
    sourceId: string,
    expectedRevision: number,
    ids: string[],
  ) {
    return this.bounded(
      workflow(
        this.orm.transaction(() =>
          Effect.gen({ self: this }, function* () {
            const endpoint = yield* this.recoveryEndpoint(
              host,
              sourceId,
              expectedRevision,
            );
            if (
              !Array.isArray(ids) ||
              !ids.length ||
              ids.length > 20 ||
              ids.some(
                (id) => typeof id !== "string" || !id || id.length > 200,
              ) ||
              new Set(ids).size !== ids.length
            )
              return yield* Effect.fail(
                new RequestError("Select 1–20 unique queued event IDs"),
              );
            const selected = yield* this.orm
              .select({
                id: pluginRelayInbox.id,
                revision: pluginRelayInbox.revision,
                deliveryClass: pluginRelayInbox.deliveryClass,
                event: pluginRelayInbox.event,
                observedAt:
                  sql<number>`json_extract(${pluginRelayInbox.event}, '$.observedAt')`.mapWith(
                    Number,
                  ),
              })
              .from(pluginRelayInbox)
              .where(
                and(
                  eq(pluginRelayInbox.endpoint, endpoint.id),
                  inArray(pluginRelayInbox.id, ids),
                ),
              );
            if (selected.length !== ids.length)
              return yield* Effect.fail(
                new RequestError(
                  "The selected inbox events changed; refresh before discarding",
                  409,
                ),
              );
            if (
              selected.some(
                (event) =>
                  event.revision === endpoint.revision &&
                  event.observedAt >= this.now() - retryHorizon,
              )
            )
              return yield* Effect.fail(
                new RequestError(
                  "Only held events can be discarded. Active deliveries may already be committing; refresh the inbox.",
                  409,
                ),
              );
            yield* this.orm
              .insert(pluginRelayReceipts)
              .values(
                selected.map((row) => ({
                  endpoint: endpoint.id,
                  id: row.id,
                  deliveryClass: row.deliveryClass,
                  fingerprint:
                    endpoint.provider === "generic"
                      ? webhookFingerprint(row.event)
                      : null,
                  received: this.now(),
                })),
              )
              .onConflictDoNothing()
              .run();
            yield* this.orm
              .delete(pluginRelayInbox)
              .where(
                and(
                  eq(pluginRelayInbox.endpoint, endpoint.id),
                  inArray(pluginRelayInbox.id, ids),
                ),
              )
              .run();
            const [total] = yield* this.orm
              .select({ pending: count() })
              .from(pluginRelayInbox)
              .where(eq(pluginRelayInbox.endpoint, endpoint.id));
            return { discarded: ids.length, pending: total.pending };
          }),
        ),
      ),
    );
  }
  deliver(host: string) {
    return this.bounded(
      workflow(
        Effect.gen({ self: this }, function* () {
          const peer = this.peers.get(host);
          if (peer?.readyState !== 1) {
            this.deliveries.delete(host);
            return;
          }
          let delivery = this.deliveries.get(host);
          if (delivery?.peer !== peer) {
            delivery = { peer, sent: new Map() };
            this.deliveries.set(host, delivery);
          }
          const events = yield* this.orm
            .select({
              endpoint: pluginRelayInbox.endpoint,
              event: pluginRelayInbox.event,
              revision: pluginRelayInbox.revision,
            })
            .from(pluginRelayInbox)
            .innerJoin(
              pluginRelayEndpoints,
              eq(pluginRelayInbox.endpoint, pluginRelayEndpoints.id),
            )
            .where(
              and(
                eq(pluginRelayEndpoints.host, host),
                eq(pluginRelayEndpoints.enabled, true),
                sql`${pluginRelayInbox}.rowid = (SELECT MIN(first.rowid) FROM plugin_relay_inbox AS first WHERE first.endpoint = ${pluginRelayInbox.endpoint})`,
              ),
            )
            .orderBy(
              asc(pluginRelayInbox.received),
              sql`${pluginRelayInbox}.rowid`,
            )
            .limit(16);
          const keys = new Set(
            events.map((item) =>
              JSON.stringify([item.endpoint, item.event.id]),
            ),
          );
          for (const key of delivery.sent.keys())
            if (!keys.has(key)) delivery.sent.delete(key);
          for (const item of events) {
            if (peer.bufferedAmount > 256 * 1024) break;
            const key = JSON.stringify([item.endpoint, item.event.id]);
            const sent = delivery.sent.get(key);
            if (sent !== undefined && this.now() - sent < 10_000) continue;
            yield* Effect.try({
              try: () =>
                peer.send(
                  JSON.stringify({
                    type: "plugin-event",
                    endpointId: item.endpoint,
                    revision: item.revision,
                    event: item.event,
                  } satisfies PluginRelayDeliveryFrame),
                ),
              catch: () =>
                new RequestError(
                  "Plugin relay delivery is unavailable; event remains queued",
                  503,
                ),
            });
            delivery.sent.set(key, this.now());
          }
        }),
      ),
    );
  }
  tick() {
    return workflow(
      Effect.gen({ self: this }, function* () {
        // Inbox entries never expire silently. Only acknowledged receipt tombstones expire.
        yield* this.bounded(workflow(this.pruneReceipts()));
        for (const host of this.deliveries.keys())
          if (!this.peers.has(host)) this.deliveries.delete(host);
        for (const host of this.statuses.keys())
          if (!this.peers.has(host)) this.statuses.delete(host);
        for (const host of this.peers.keys()) {
          yield* this.deliver(host);
          yield* this.publishStatus(host);
        }
      }),
    );
  }
  private publishStatus(host: string) {
    return this.bounded(
      workflow(
        Effect.gen({ self: this }, function* () {
          const peer = this.peers.get(host);
          if (peer?.readyState !== 1 || peer.bufferedAmount > 256 * 1024)
            return;
          let previous = this.statuses.get(host);
          if (previous?.peer !== peer) {
            previous = { peer, values: new Map() };
            this.statuses.set(host, previous);
          }
          const rows = yield* this.orm
            .select({
              id: pluginRelayEndpoints.id,
              sourceId: pluginRelayEndpoints.sourceId,
              revision: pluginRelayEndpoints.revision,
              pending: count(pluginRelayInbox.id),
              oldestReceived: sql<
                number | null
              >`min(${pluginRelayInbox.received})`.mapWith(Number),
              oldestObserved: sql<
                number | null
              >`min(json_extract(${pluginRelayInbox.event}, '$.observedAt'))`.mapWith(
                Number,
              ),
              blockedEvents:
                sql<number>`coalesce(sum(case when ${pluginRelayInbox.revision} != ${pluginRelayEndpoints.revision} then 1 else 0 end), 0)`.mapWith(
                  Number,
                ),
            })
            .from(pluginRelayEndpoints)
            .leftJoin(
              pluginRelayInbox,
              eq(pluginRelayEndpoints.id, pluginRelayInbox.endpoint),
            )
            .where(eq(pluginRelayEndpoints.host, host))
            .groupBy(pluginRelayEndpoints.id)
            .limit(64);
          for (const { oldestObserved, ...row } of rows) {
            const message = JSON.stringify({
              type: "plugin-status",
              ...row,
              url: `${this.options.origin}/hooks/plugins/${row.id}`,
              error:
                oldestObserved !== null &&
                oldestObserved < this.now() - retryHorizon
                  ? "An unacknowledged event is older than the host replay window. It remains queued for recovery."
                  : row.blockedEvents > 0
                    ? "Unacknowledged events belong to an older source configuration. They remain queued for recovery."
                    : null,
            });
            if (previous.values.get(row.id) === message) continue;
            if (peer.bufferedAmount > 256 * 1024) break;
            peer.send(message);
            previous.values.set(row.id, message);
          }
        }),
      ),
    );
  }
}
