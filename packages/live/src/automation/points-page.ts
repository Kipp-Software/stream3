import type { AutomationPointsOperation } from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import { workflow } from "@stream3/workflows";
import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import type { pointsDefinitions } from "./points-schema.ts";
import {
  checkedBalance,
  checkedRefundRoom,
  integer,
  receiptId,
  fingerprint,
  exactUserId,
  effectiveMultiplier,
} from "./points-rules.ts";

type Bulk = Extract<
  AutomationPointsOperation,
  { type: "preview-bulk" | "update-bulk" }
>;
type Change = { userId: string; before: number; amount: number; after: number };
export const payoutPrefix = "managed-payout/";
export const pageSize = 40;

// In-flight jobs reserve one receipt slot per unprocessed viewer. The progress
// update releases exactly the capacity consumed by each committed page.
export const requireReceiptCapacity = (db: Db, size: number) =>
  workflow(
    Effect.gen(function* () {
      const usage = yield* db.get<{ occupied: number }>(sql`select
    (select count(*) from points_bulk_receipts) +
    (select coalesce(sum(total-applied),0) from points_payout_jobs where status='running') occupied`);
      if ((usage?.occupied ?? 0) + size > 100000)
        throw new RequestError(
          "Selected points receipt capacity exceeded (100,000).",
          409,
        );
    }),
  );

/** Single-page and managed writes use the same quote, conflict checks and transaction receipt.
 * The caller holds the transaction, including the managed cursor advance. */
export const pointsPage = (
  db: Db,
  definition: typeof pointsDefinitions.$inferSelect,
  operation: Bulk,
  origin: "single" | "managed",
) =>
  workflow(
    Effect.gen(function* () {
      const { platform, userIds, useMultipliers } = operation;
      if (
        !userIds.length ||
        userIds.length > pageSize ||
        new Set(userIds).size !== userIds.length ||
        userIds.some((id) => id.trim() !== id)
      )
        throw new RequestError(
          "Choose 1 to 40 distinct, exact viewer IDs.",
          422,
        );
      for (const userId of userIds) exactUserId(userId);
      const { name } = definition;
      const transactionId = receiptId(operation.transactionId, "bulk");
      if (origin === "single" && transactionId.startsWith(payoutPrefix))
        throw new RequestError(
          "This transaction ID prefix is reserved for managed payouts.",
          422,
        );
      const amount = integer(operation.amount, true);
      const ordered = [...userIds].sort((a, b) =>
        Buffer.compare(Buffer.from(a), Buffer.from(b)),
      );
      const request = fingerprint([
        name,
        platform,
        transactionId,
        amount,
        useMultipliers,
        ordered,
      ]);
      const result = (
        preview: string,
        changes: Change[],
        replayed: boolean,
      ) => ({
        definition: name,
        platform,
        transactionId,
        affected: changes.length,
        changes,
        preview,
        replayed,
      });
      const prior = yield* db.get<{ request: string; preview: string }>(
        sql`select request,preview from points_bulk_updates where definition=${name} and tx=${transactionId}`,
      );
      if (prior) {
        if (
          prior.request !== request ||
          (operation.type === "update-bulk" &&
            prior.preview !== operation.preview)
        )
          throw new RequestError(
            "This bulk transaction was already used with a different selection or preview.",
            409,
          );
        const changes =
          yield* db.all<Change>(sql`select user_id userId,prior as "before",delta amount,balance as "after"
        from points_bulk_receipts where definition=${name} and tx=${transactionId} order by user_id`);
        return result(prior.preview, changes, true);
      }
      if (origin === "single")
        yield* requireReceiptCapacity(db, ordered.length);
      // Read the entire page with indexed joins. The group maximum and refund
      // capacity belong to the same balance version as the quoted change.
      const rows = yield* db.all<{
        userId: string;
        balance: number;
        multiplier: number;
        highest: number | null;
        groups: number;
        pending: number;
      }>(sql`
      select r.value userId,coalesce(b.balance,${definition.initialBalance}) balance,
        coalesce(b.multiplier,1) multiplier,max(g.multiplier) highest,count(g.group_id) as groups,
        (select coalesce(sum(amount),0) from points_reservations where definition=${name}
          and platform=${platform} and user_id=r.value and status='reserved') pending
      from json_each(${JSON.stringify(ordered)}) r
      left join points_balances b on b.definition=${name} and b.platform=${platform} and b.user_id=r.value
      left join user_group_members m on ${Number(useMultipliers)}=1 and m.platform=${platform} and m.user_id=r.value
      left join points_group_multipliers g on g.definition=${name} and g.group_id=m.group_id
      group by r.key order by r.key`);
      const changes = rows.map((row) => {
        const multiplier = useMultipliers
          ? effectiveMultiplier(
              row.multiplier,
              row.highest ?? undefined,
              row.groups,
            )
          : 1;
        const delta = Math.trunc(amount * multiplier);
        const after = checkedBalance(row.balance + delta);
        if (after > row.balance) checkedRefundRoom(after, row.pending);
        return {
          userId: row.userId,
          before: row.balance,
          amount: delta,
          after,
        };
      });
      const preview = fingerprint([request, definition.revision, changes]);
      if (operation.type === "update-bulk") {
        if (operation.preview !== preview)
          throw new RequestError(
            "Balances, recipients or award policy changed. Preview the selection again.",
            409,
          );
        const json = JSON.stringify(changes);
        yield* db.run(sql`insert into points_balances(definition,platform,user_id,balance)
        select ${name},${platform},value->>'userId',value->>'after' from json_each(${json}) where true
        on conflict(definition,platform,user_id) do update set balance=excluded.balance`);
        yield* db.run(
          sql`insert into points_bulk_updates values(${name},${transactionId},${request},${preview})`,
        );
        yield* db.run(sql`insert into points_bulk_receipts
        select ${name},${transactionId},${platform},value->>'userId',value->>'before',value->>'amount',value->>'after'
        from json_each(${json})`);
      }
      return result(preview, changes, false);
    }),
  );
