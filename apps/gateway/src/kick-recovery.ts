import { randomUUID } from "node:crypto";
import * as Effect from "effect/Effect";
import { and, asc, count, eq, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { kickAccounts, kickEvents } from "./persistence.ts";

type Delivery = typeof kickEvents.$inferSelect.delivery;
export type KickRecoveryIdentity = Omit<Delivery, "reason"> & { id: string };
export type KickRecoveryReason = NonNullable<Delivery["reason"]>;

/** Uses the existing inbox transaction owner; there is no second delivery queue. */
export class KickRecovery {
  constructor(private readonly orm: EffectSQLiteNodeDatabase) {}

  private prepare(
    row: typeof kickEvents.$inferSelect,
    owner: typeof kickAccounts.$inferSelect | undefined,
  ) {
    const orm = this.orm,
      host = row.host;
    return Effect.gen(function* () {
      let delivery = row.delivery;
      const matches = owner?.verified && owner.account === delivery.accountId;
      if (!matches && delivery.reason === null)
        delivery = {
          ...delivery,
          reason: "account-mismatch",
          revision: randomUUID(),
        };
      else if (matches && delivery.reason === "account-mismatch")
        delivery = { ...delivery, reason: null, revision: randomUUID() };
      if (delivery !== row.delivery)
        yield* orm
          .update(kickEvents)
          .set({ delivery })
          .where(and(eq(kickEvents.host, host), eq(kickEvents.id, row.id)));
      return { ...row, delivery, matches: Boolean(matches) };
    });
  }

  private head(host: string, id?: string) {
    const orm = this.orm;
    return Effect.gen({ self: this }, function* () {
      const row = yield* orm
        .select()
        .from(kickEvents)
        .where(
          id === undefined
            ? eq(kickEvents.host, host)
            : and(eq(kickEvents.host, host), eq(kickEvents.id, id)),
        )
        .orderBy(asc(kickEvents.received), sql`rowid`)
        .limit(1)
        .get();
      if (!row) return undefined;
      const owner = yield* orm
        .select()
        .from(kickAccounts)
        .where(eq(kickAccounts.host, host))
        .get();
      return yield* this.prepare(row, owner);
    });
  }

  window(host: string) {
    const orm = this.orm;
    return workflow(
      orm.transaction(() =>
        Effect.gen({ self: this }, function* () {
          const owner = yield* orm
            .select()
            .from(kickAccounts)
            .where(eq(kickAccounts.host, host))
            .get();
          const rows = yield* orm
            .select()
            .from(kickEvents)
            .where(eq(kickEvents.host, host))
            .orderBy(asc(kickEvents.received), sql`rowid`)
            .limit(32)
            .all();
          const prepared = [];
          for (const row of rows)
            prepared.push(yield* this.prepare(row, owner));
          return prepared;
        }),
      ),
    );
  }

  read(host: string, id?: string) {
    return workflow(this.orm.transaction(() => this.head(host, id)));
  }

  inspect(host: string) {
    const orm = this.orm;
    return workflow(
      orm.transaction(() =>
        Effect.gen({ self: this }, function* () {
          const row = yield* this.head(host);
          const total = yield* orm
            .select({ total: count() })
            .from(kickEvents)
            .where(eq(kickEvents.host, host))
            .get();
          return {
            connected: true,
            pending: total?.total ?? 0,
            head: row
              ? {
                  id: row.id,
                  ...row.delivery,
                  reason: row.matches
                    ? row.delivery.reason
                    : ("account-mismatch" as const),
                  observedAt: new Date(row.event.observedAt).toISOString(),
                }
              : null,
          };
        }),
      ),
    );
  }

  change(
    host: string,
    identity: KickRecoveryIdentity,
    action: "ack" | "discard" | "hold",
    reason?: KickRecoveryReason,
  ) {
    const orm = this.orm;
    return workflow(
      orm.transaction(() =>
        Effect.gen({ self: this }, function* () {
          const row = yield* this.head(
            host,
            action === "ack" ? identity.id : undefined,
          );
          if (!row || row.id !== identity.id) {
            const retained = yield* orm
              .select({ id: kickEvents.id })
              .from(kickEvents)
              .where(
                and(eq(kickEvents.host, host), eq(kickEvents.id, identity.id)),
              )
              .get();
            if (retained)
              return yield* Effect.fail(
                new RequestError(
                  "An earlier Kick event must be resolved first",
                  409,
                ),
              );
            return { outcome: "no-longer-pending" as const };
          }
          const delivery = row.delivery;
          if (
            identity.accountId !== delivery.accountId ||
            identity.incarnation !== delivery.incarnation ||
            identity.fingerprint !== delivery.fingerprint ||
            (action !== "ack" && identity.revision !== delivery.revision)
          )
            return yield* Effect.fail(
              new RequestError(
                "The selected Kick event changed. Refresh before retrying.",
                409,
              ),
            );
          if (action === "hold") {
            if (!reason)
              return yield* Effect.fail(
                new RequestError("A Kick event hold reason is required", 400),
              );
            if (!delivery.reason)
              yield* orm
                .update(kickEvents)
                .set({ delivery: { ...delivery, reason } })
                .where(
                  and(eq(kickEvents.host, host), eq(kickEvents.id, row.id)),
                );
            return { outcome: "held" as const };
          }
          if (action === "discard" && !delivery.reason)
            return yield* Effect.fail(
              new RequestError(
                "Only a blocked Kick event can be discarded",
                409,
              ),
            );
          yield* orm
            .delete(kickEvents)
            .where(and(eq(kickEvents.host, host), eq(kickEvents.id, row.id)));
          return {
            outcome:
              action === "ack" ? ("accepted" as const) : ("discarded" as const),
          };
        }),
      ),
    );
  }
}
