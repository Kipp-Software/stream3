import { randomUUID } from "node:crypto";
import { and, count, eq, gt, lte, or, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import type {
  AutomationInput,
  AutomationValue,
  CompanionStatus,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import {
  companionCommands as queue,
  companions,
  developerGrants as grants,
  developerReceipts as receipts,
} from "./schema.ts";

type DB = EffectSQLiteNodeDatabase;

/** Copy local provenance only from the paired manual entry point. Revalidate in the publication transaction. */
export const companionPublisher = (
  db: DB,
  input: AutomationInput,
  actionId: string,
) =>
  Effect.gen(function* () {
    const origin = input.companion;
    if (!origin || input.type !== "manual" || actionId !== origin.actionId)
      return undefined;
    const row = yield* db
      .select({ actions: grants.actionIds })
      .from(companions)
      .innerJoin(grants, eq(companions.grantId, grants.id))
      .where(
        and(
          eq(companions.installationId, origin.installationId),
          eq(grants.id, input.source.slice("developer:".length)),
          gt(grants.expiresAt, Date.now()),
        ),
      )
      .get();
    if (
      !input.source.startsWith("developer:") ||
      !row?.actions.includes(actionId)
    )
      throw new RequestError(
        "Companion access ended before event delivery",
        403,
      );
    return origin;
  });
export type Companion = typeof companions.$inferSelect;
export const companionLimits = {
  count: 128,
  bytes: 16 * 1024,
  attempts: 5,
  leaseMs: 15_000,
  testMs: 15_000,
};

/** Call from the owning transaction. The grant deletion trigger also clears the queue. */
export const revokeDeveloperGrant = (db: DB, id: string) =>
  Effect.gen(function* () {
    yield* db.delete(receipts).where(eq(receipts.principal, id));
    yield* db.delete(grants).where(eq(grants.id, id));
  });

/** A direct catalog deployment can replace an action without going through Apps.
 * Never transfer the previous pairing to a different plan at the same ID. */
export const retireChangedCompanions = (
  db: DB,
  retained: ReadonlyMap<string, unknown>,
) =>
  Effect.gen(function* () {
    const bindings = yield* db
      .select({
        id: grants.id,
        actions: grants.actionIds,
        feeds: companions.feeds,
      })
      .from(companions)
      .innerJoin(grants, eq(companions.grantId, grants.id));
    const changed = (id: string) => !retained.has(id);
    for (const binding of bindings)
      if (
        binding.actions.some(changed) ||
        binding.feeds.some((feed) => feed.actionIds.some(changed))
      )
        yield* revokeDeveloperGrant(db, binding.id);
  });

/** All command ownership changes share the caller's SQLite transaction. */
export const removeExpiredCompanions = (db: DB, now: number) =>
  Effect.gen(function* () {
    const expired = yield* db
      .select({ id: grants.id })
      .from(grants)
      .innerJoin(companions, eq(companions.grantId, grants.id))
      .where(lte(grants.expiresAt, now));
    for (const { id } of expired) yield* revokeDeveloperGrant(db, id);
  });

export const companionContact = (
  db: DB,
  grantId: string,
  externalRequest: boolean,
) =>
  Effect.gen(function* () {
    const binding = yield* db
      .select()
      .from(companions)
      .where(eq(companions.grantId, grantId))
      .get();
    if (!binding)
      throw new RequestError("Companion pairing is unavailable", 403);
    // A WebSocket's periodic grant checks and journal reads are local work.
    // Only a new authenticated request can prove the client is responding.
    if (!externalRequest) return binding;
    const now = Date.now();
    const testing =
      binding.testRequestedAt !== null &&
      binding.testPassedAt === null &&
      now - binding.testRequestedAt <= companionLimits.testMs;
    if (testing || now - (binding.lastSeenAt ?? 0) >= 5000) {
      yield* db
        .update(companions)
        .set({
          lastSeenAt: now,
          ...(testing ? { testPassedAt: now } : {}),
        })
        .where(
          and(
            eq(companions.grantId, grantId),
            sql`${companions.testRequestedAt} IS ${binding.testRequestedAt}`,
          ),
        );
    }
    return binding;
  });

export const requestCompanionTest = (db: DB, grantId: string) =>
  Effect.gen(function* () {
    const now = Date.now();
    yield* removeExpiredCompanions(db, now);
    const updated = yield* db
      .update(companions)
      .set({ testRequestedAt: now, testPassedAt: null })
      .where(eq(companions.grantId, grantId))
      .returning({ id: companions.grantId });
    if (!updated.length)
      throw new RequestError("No active companion grant", 404);
    return { ok: true as const };
  });

const prune = (db: DB, grantId: string, now: number) =>
  Effect.gen(function* () {
    const removed = yield* db
      .delete(queue)
      .where(
        and(
          eq(queue.grantId, grantId),
          or(
            lte(queue.expiresAt, now),
            and(
              eq(queue.attempt, companionLimits.attempts),
              lte(queue.leaseUntil, now),
            ),
          ),
        ),
      )
      .returning({ expiresAt: queue.expiresAt });
    if (!removed.length) return;
    const expired = removed.filter((row) => row.expiresAt <= now).length;
    yield* db
      .update(companions)
      .set({
        expired: sql`${companions.expired} + ${expired}`,
        exhausted: sql`${companions.exhausted} + ${removed.length - expired}`,
      })
      .where(eq(companions.grantId, grantId));
  });
/** Live's existing periodic refresh owns reclamation even while the listener is disabled. */
export const maintainCompanions = (db: DB) =>
  Effect.gen(function* () {
    const now = Date.now();
    const expired = yield* db
      .select({ id: grants.id })
      .from(grants)
      .innerJoin(companions, eq(grants.id, companions.grantId))
      .where(lte(grants.expiresAt, now))
      .limit(1);
    const due = yield* db
      .selectDistinct({ id: queue.grantId })
      .from(queue)
      .where(
        or(
          lte(queue.expiresAt, now),
          and(
            eq(queue.attempt, companionLimits.attempts),
            lte(queue.leaseUntil, now),
          ),
        ),
      );
    if (expired.length || due.length)
      yield* db.transaction(() =>
        Effect.gen(function* () {
          yield* removeExpiredCompanions(db, now);
          for (const { id } of due) yield* prune(db, id, now);
        }),
      );
  });
const backlog = (db: DB, grantId: string) =>
  db.select({ n: count() }).from(queue).where(eq(queue.grantId, grantId)).get();
const oldest = (db: DB, grantId: string) =>
  db
    .select()
    .from(queue)
    .where(eq(queue.grantId, grantId))
    .orderBy(queue.sequence)
    .limit(1)
    .get();

/** Only an installed writer can enqueue. A full queue rejects its originating write. */
export const enqueueCompanionWrite = (
  db: DB,
  writer: string,
  key: string,
  value: AutomationValue,
) =>
  Effect.gen(function* () {
    const now = Date.now();
    const active = yield* db
      .select({
        id: companions.grantId,
        feeds: companions.feeds,
        expiresAt: grants.expiresAt,
      })
      .from(companions)
      .innerJoin(grants, eq(companions.grantId, grants.id))
      .where(gt(grants.expiresAt, now));
    for (const grant of active) {
      const feed = grant.feeds.find(
        (f) =>
          f.delivery &&
          f.key === key &&
          f.scope === "global" &&
          f.actionIds.includes(writer),
      );
      if (!feed?.delivery) continue;
      if (Buffer.byteLength(JSON.stringify(value)) > companionLimits.bytes)
        throw new RequestError("Companion command exceeds 16 KiB", 413);
      yield* prune(db, grant.id, now);
      if (((yield* backlog(db, grant.id))?.n ?? 0) >= companionLimits.count)
        throw new RequestError(
          "Companion backlog is full (128 commands). Check the companion before retrying.",
          409,
        );
      yield* db.insert(queue).values({
        id: randomUUID(),
        grantId: grant.id,
        feed: feed.name,
        payload: value === null ? sql`'null'` : value,
        createdAt: now,
        expiresAt: Math.min(
          grant.expiresAt,
          now + feed.delivery.ttlSeconds * 1000,
        ),
      });
    }
  });

export const companionStatus = (db: DB, grantId: string) =>
  Effect.gen(function* () {
    yield* prune(db, grantId, Date.now());
    const row = yield* db
      .select()
      .from(companions)
      .where(eq(companions.grantId, grantId))
      .get();
    if (!row) throw new RequestError("No companion grant", 403);
    const head = yield* oldest(db, grantId);
    return {
      lastSeenAt: row.lastSeenAt,
      testRequestedAt: row.testRequestedAt,
      testPassedAt: row.testPassedAt,
      backlog: (yield* backlog(db, grantId))?.n ?? 0,
      headAttempt: head?.attempt ?? 0,
      headExpiresAt: head?.expiresAt ?? null,
      acknowledged: row.acknowledged,
      expired: row.expired,
      exhausted: row.exhausted,
    } satisfies CompanionStatus;
  });

export const nextCompanionCommand = (db: DB, grantId: string) =>
  Effect.gen(function* () {
    const now = Date.now();
    yield* prune(db, grantId, now);
    const head = yield* oldest(db, grantId);
    if (!head || head.leaseUntil > now) return { command: null };
    const lease = randomUUID();
    const attempt = head.attempt + 1;
    const leaseUntil = Math.min(head.expiresAt, now + companionLimits.leaseMs);
    yield* db
      .update(queue)
      .set({ attempt, lease, leaseUntil })
      .where(eq(queue.sequence, head.sequence));
    return {
      command: {
        id: head.id,
        feed: head.feed,
        value: head.payload,
        createdAt: head.createdAt,
        expiresAt: head.expiresAt,
        attempt,
        lease,
        leaseUntil,
      },
    };
  });

export const acknowledgeCompanionCommand = (
  db: DB,
  binding: Companion,
  ack: { id: string; lease: string },
) =>
  Effect.gen(function* () {
    // One outstanding command per grant. The most recent ACK survives a lost HTTP response.
    if (binding.ackId === ack.id && binding.ackLease === ack.lease)
      return { ok: true as const };
    const now = Date.now();
    const head = yield* oldest(db, binding.grantId);
    if (
      !head ||
      head.id !== ack.id ||
      head.lease !== ack.lease ||
      head.leaseUntil <= now ||
      head.expiresAt <= now
    )
      throw new RequestError(
        "Command is no longer leased to this consumer",
        409,
      );
    yield* db.delete(queue).where(eq(queue.sequence, head.sequence));
    yield* db
      .update(companions)
      .set({
        acknowledged: sql`${companions.acknowledged} + 1`,
        ackId: head.id,
        ackLease: head.lease,
      })
      .where(eq(companions.grantId, binding.grantId));
    return { ok: true as const };
  });
