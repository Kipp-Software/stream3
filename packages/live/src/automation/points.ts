import {
  checkedBalance,
  checkedRefundRoom,
  receiptId,
  integer,
  multiplierValue,
  exactUserId,
  effectiveMultiplier,
  fingerprint,
  cutoffOperator,
} from "./points-rules.ts";
import { pointsPage } from "./points-page.ts";
import { isPayout, type PayoutSubmit } from "./payout-work.ts";
import { payoutRules } from "../loyalty.ts";
import * as Effect from "effect/Effect";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import type {
  AccountProvider,
  ApiInput,
  AutomationRuntimeFields,
  AutomationPointsOperation,
} from "@stream3/contracts";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { EventResources } from "../event-resources.ts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  pointsBalances as balances,
  pointsAwards as awards,
  pointsReservations as reservations,
  pointsSpends as spends,
  pointsDefinitions as definitions,
  pointsGroupMultipliers as multipliers,
} from "./points-schema.ts";
import {
  userGroups as groups,
  userGroupMembers as members,
} from "../user-groups-schema.ts";
import { observedKnownUsers } from "../observed-users-schema.ts";

type User = { platform: AccountProvider; userId: string };
/** Live owns balances. Every bulk update and transfer commits as one transaction. */
export function automationPoints(
  store: Pick<EventResources, "orm">,
  submitPayout?: PayoutSubmit,
) {
  const inTransaction = (
    db: EffectSQLiteNodeDatabase,
    operation: AutomationPointsOperation,
    reviewedAmount?: number,
  ): Workflow<AutomationRuntimeFields> =>
    workflow(
      Effect.gen(function* () {
        if (isPayout(operation))
          throw new RequestError(
            "Managed payouts require a running automation.",
            409,
          );
        if (operation.type === "definitions") {
          const rows = yield* db
            .select({
              definition: definitions.name,
              initial_balance: definitions.initialBalance,
              revision: definitions.revision,
            })
            .from(definitions)
            .orderBy(asc(definitions.name))
            .limit(64);
          return { definitions: rows } as AutomationRuntimeFields;
        }
        if (
          operation.type === "payout-rules" ||
          operation.type === "payout-state"
        )
          return yield* payoutRules(db, operation);
        const name = operation.definition.trim();
        if (!name || name.length > 100)
          throw new RequestError("Enter a points definition name.", 422);
        const definition = yield* db
          .select()
          .from(definitions)
          .where(eq(definitions.name, name))
          .get();
        if (operation.type === "definition-save") {
          const initialBalance = integer(operation.initialBalance);
          if (
            !definition &&
            ((yield* db.select({ n: count() }).from(definitions).get())?.n ??
              0) >= 64
          )
            throw new RequestError(
              "Points definition capacity reached (64).",
              409,
            );
          const row = {
            name,
            initialBalance,
            revision: (definition?.revision ?? 0) + 1,
          };
          yield* db
            .insert(definitions)
            .values(row)
            .onConflictDoUpdate({ target: definitions.name, set: row });
          return {
            definition: name,
            initial_balance: initialBalance,
            revision: row.revision,
          };
        }
        if (!definition)
          throw new RequestError(
            "Create this points definition before running the action.",
            404,
          );
        if (operation.type === "definition-get")
          return {
            definition: name,
            initial_balance: definition.initialBalance,
            revision: definition.revision,
          };
        if (
          operation.type === "definition-reset" ||
          operation.type === "delete" ||
          operation.type === "reset" ||
          operation.type === "set"
        ) {
          const pending = yield* db
            .select({ id: reservations.transactionId })
            .from(reservations)
            .where(
              and(
                eq(reservations.definition, name),
                eq(reservations.status, "reserved"),
                operation.type === "definition-reset"
                  ? undefined
                  : and(
                      eq(reservations.platform, operation.platform),
                      eq(reservations.userId, operation.userId.trim()),
                    ),
              ),
            )
            .get();
          if (pending)
            throw new RequestError(
              "Settle reserved points before replacing balances.",
              409,
            );
        }
        if (operation.type === "definition-reset") {
          yield* db
            .update(balances)
            .set({ balance: definition.initialBalance })
            .where(eq(balances.definition, name));
          const { affected } = (yield* db.get<{ affected: number }>(
            sql`select changes() as affected`,
          ))!;
          return { definition: name, affected };
        }
        const whereUser = (user: User) =>
          and(
            eq(balances.definition, name),
            eq(balances.platform, user.platform),
            eq(balances.userId, user.userId),
          );
        const read = (user: User) =>
          Effect.gen(function* () {
            exactUserId(user.userId);
            return (
              (yield* db
                .select()
                .from(balances)
                .where(whereUser(user))
                .get()) ?? {
                definition: name,
                ...user,
                balance: definition.initialBalance,
                multiplier: 1,
              }
            );
          });
        const write = (user: User, balance: number, multiplier: number) =>
          Effect.gen(function* () {
            checkedBalance(balance);
            const exists = yield* db
              .select({ balance: balances.balance })
              .from(balances)
              .where(whereUser(user))
              .get();
            // Credits, including transfers and bulk awards, must leave room
            // for all pending refunds across apps on this viewer's account.
            if (exists && balance > exists.balance) {
              const pending = yield* db
                .select({
                  total:
                    sql<number>`coalesce(sum(${reservations.amount}), 0)`.mapWith(
                      Number,
                    ),
                })
                .from(reservations)
                .where(
                  and(
                    eq(reservations.definition, name),
                    eq(reservations.platform, user.platform),
                    eq(reservations.userId, user.userId),
                    eq(reservations.status, "reserved"),
                  ),
                )
                .get();
              checkedRefundRoom(balance, pending?.total ?? 0);
            }
            yield* db
              .insert(balances)
              .values({ definition: name, ...user, balance, multiplier })
              .onConflictDoUpdate({
                target: [
                  balances.definition,
                  balances.platform,
                  balances.userId,
                ],
                set: { balance, multiplier },
              });
          });
        const multiplierFor = (user: User, userMultiplier: number) =>
          Effect.gen(function* () {
            const rows = yield* db
              .select({ multiplier: multipliers.multiplier })
              .from(members)
              .innerJoin(
                multipliers,
                and(
                  eq(multipliers.groupId, members.groupId),
                  eq(multipliers.definition, name),
                ),
              )
              .where(
                and(
                  eq(members.platform, user.platform),
                  eq(members.userId, user.userId),
                ),
              )
              .limit(257);
            return effectiveMultiplier(
              userMultiplier,
              rows.length
                ? Math.max(...rows.map((r) => r.multiplier))
                : undefined,
              rows.length,
            );
          });
        const requireGroup = (groupName: string) =>
          Effect.gen(function* () {
            const row = yield* db
              .select()
              .from(groups)
              .where(eq(groups.name, groupName.trim()))
              .get();
            if (!row)
              throw new RequestError(
                "Create this exact user group before running the action.",
                404,
              );
            return row;
          });
        if (
          operation.type === "group-multiplier-get" ||
          operation.type === "group-multiplier-set" ||
          operation.type === "group-multiplier-remove"
        ) {
          const group = yield* requireGroup(operation.groupName);
          const where = and(
            eq(multipliers.definition, name),
            eq(multipliers.groupId, group.id),
          );
          if (operation.type === "group-multiplier-set") {
            const multiplier = multiplierValue(operation.multiplier);
            yield* db
              .insert(multipliers)
              .values({ definition: name, groupId: group.id, multiplier })
              .onConflictDoUpdate({
                target: [multipliers.definition, multipliers.groupId],
                set: { multiplier },
              });
            return { definition: name, group_name: group.name, multiplier };
          }
          if (operation.type === "group-multiplier-remove") {
            yield* db.delete(multipliers).where(where);
            return {
              definition: name,
              group_name: group.name,
              multiplier: 1,
            };
          }
          return {
            definition: name,
            group_name: group.name,
            multiplier:
              (yield* db.select().from(multipliers).where(where).get())
                ?.multiplier ?? 1,
          };
        }
        if (operation.type === "receipts") {
          const user = operation.userId.trim(),
            platform = operation.platform;
          const rows = yield* db.all<{
            kind: string;
            id: string;
            appId: string;
            status: string;
            amount: number;
            points: number;
            sort: string;
          }>(sql`
              with receipts(kind,id,appId,status,amount,points) as (
              select 'award',award_id,'','credited',awarded_amount,balance from points_awards where definition=${name} and platform=${platform} and user_id=${user}
              union all select 'bulk',tx,'','applied',delta,balance from points_bulk_receipts where definition=${name} and platform=${platform} and user_id=${user}
              union all select 'spend',spend_id,'','debited',amount,balance from points_spends where definition=${name} and platform=${platform} and user_id=${user}
              union all select 'hold',transaction_id,app_id,status,amount,balance from points_reservations where definition=${name} and platform=${platform} and user_id=${user})
              select *,kind||length(appId)||':'||appId||id sort from receipts where sort>${operation.cursor} order by sort limit ${operation.limit + 1}
            `);
          return {
            receipts: rows
              .slice(0, operation.limit)
              .map(({ sort: _sort, ...receipt }) => receipt),
            nextCursor:
              rows.length > operation.limit
                ? rows[operation.limit - 1]!.sort
                : null,
          } as AutomationRuntimeFields;
        }
        if (operation.type === "cutoff") {
          const { platform, comparison, cursor, limit } = operation;
          const cutoff = integer(operation.cutoff);
          const { version } = (yield* db.get<{ version: number }>(
            sql`select version from points_versions where definition=${name} and platform=${platform}`,
          )) ?? { version: 0 };
          const scope = fingerprint([
            name,
            platform,
            version,
            comparison,
            cutoff,
          ]);
          let after = sql``;
          if (cursor) {
            const stale = () =>
              new RequestError(
                "Points changed or cursor is invalid. Restart the cutoff read.",
                409,
              );
            let parsed: unknown;
            try {
              parsed = JSON.parse(
                Buffer.from(cursor, "base64url").toString("utf8"),
              );
            } catch {
              throw stale();
            }
            if (
              !Array.isArray(parsed) ||
              parsed.length !== 3 ||
              parsed[0] !== scope ||
              !Number.isSafeInteger(parsed[1]) ||
              typeof parsed[2] !== "string"
            )
              throw stale();
            const [, points, id] = parsed;
            after = sql`and (balance<${points} or (balance=${points} and user_id>${id}))`;
          }
          const compare = cutoffOperator[comparison];
          const rows = yield* db.all<{ userId: string; points: number }>(sql`
            select user_id userId,balance points from points_balances where definition=${name}
            and platform=${platform} and balance ${compare} ${cutoff} ${after}
            order by balance desc,user_id limit ${limit + 1}`);
          const users = rows.slice(0, limit);
          const last = users.at(-1);
          return {
            definition: name,
            platform,
            users,
            userIds: users.map((u) => u.userId),
            nextCursor:
              rows.length > limit && last
                ? Buffer.from(
                    JSON.stringify([scope, last.points, last.userId]),
                  ).toString("base64url")
                : null,
          } as AutomationRuntimeFields;
        }
        if (
          operation.type === "preview-bulk" ||
          operation.type === "update-bulk"
        )
          return yield* pointsPage(db, definition, operation, "single");
        if (operation.type === "selected") {
          const { platform, userIds } = operation;
          if (
            !userIds.length ||
            userIds.length > 40 ||
            new Set(userIds).size !== userIds.length ||
            userIds.some((id) => id.trim() !== id)
          )
            throw new RequestError(
              "Choose 1 to 40 distinct, exact viewer IDs.",
              422,
            );
          const users = [];
          for (const userId of userIds)
            users.push({
              userId,
              points: (yield* read({ platform, userId })).balance,
            });
          return {
            definition: name,
            platform,
            userIds: [...userIds],
            users,
          } as AutomationRuntimeFields;
        }
        if (operation.type === "leaderboard") {
          const offset = integer(operation.offset);
          if (offset > 10000)
            throw new RequestError(
              "Use a leaderboard offset of at most 10,000.",
              422,
            );
          const rows = yield* db
            .select()
            .from(balances)
            .where(eq(balances.definition, name))
            .orderBy(
              desc(balances.balance),
              asc(balances.platform),
              asc(balances.userId),
            )
            .limit(operation.limit)
            .offset(offset);
          return {
            definition: name,
            count: rows.length,
            users: rows.map((row, index) => ({
              rank: offset + index + 1,
              platform: row.platform,
              user_id: row.userId,
              points: row.balance,
            })),
          };
        }
        if (
          operation.type === "award-all" ||
          operation.type === "award-group"
        ) {
          const amount = integer(operation.amount);
          const targets = new Map<string, User>();
          const add = (user: User) =>
            targets.set(`${user.platform}:${user.userId}`, user);
          if (operation.type === "award-group") {
            const group = yield* requireGroup(operation.groupName);
            const users = yield* db
              .select({ platform: members.platform, userId: members.userId })
              .from(members)
              .where(eq(members.groupId, group.id))
              .limit(10001);
            for (const user of users) {
              if (
                user.platform !== "twitch" &&
                user.platform !== "youtube" &&
                user.platform !== "kick"
              )
                throw new RequestError(
                  "Unsupported group member platform.",
                  422,
                );
              add({ ...user, platform: user.platform });
            }
          } else {
            for (const user of yield* db
              .select({
                platform: balances.platform,
                userId: balances.userId,
              })
              .from(balances)
              .where(eq(balances.definition, name))
              .limit(10001))
              add(user);
            for (const user of yield* db
              .selectDistinct({
                platform: observedKnownUsers.platform,
                userId: observedKnownUsers.userId,
              })
              .from(observedKnownUsers)
              .where(
                inArray(observedKnownUsers.platform, [
                  "twitch",
                  "youtube",
                  "kick",
                ]),
              )
              .limit(10001))
              if (user.platform !== "joysticktv")
                add({ ...user, platform: user.platform });
          }
          if (targets.size > 10000)
            throw new RequestError(
              "Bulk points recipient capacity exceeded (10000).",
              409,
            );
          for (const user of targets.values()) {
            const row = yield* read(user);
            const multiplier = operation.useMultipliers
              ? yield* multiplierFor(user, row.multiplier)
              : 1;
            yield* write(
              user,
              checkedBalance(row.balance + Math.floor(amount * multiplier)),
              row.multiplier,
            );
          }
          return { definition: name, affected: targets.size };
        }
        const user = {
          platform: operation.platform,
          userId: operation.userId.trim(),
        };
        const row = yield* read(user);
        const result = (balance: number): AutomationRuntimeFields => ({
          definition: name,
          platform: user.platform,
          user_id: user.userId,
          points: balance,
        });
        if (operation.type === "rank") {
          // Same deterministic ordinal as the cross-platform leaderboard.
          const position = yield* db.get<{
            rank: number | null;
            total: number;
          }>(sql`
            select (select count(*) from points_balances where definition=${name}) total,
            case when exists(select 1 from points_balances where definition=${name} and platform=${user.platform} and user_id=${user.userId}) then
              1+(select count(*) from points_balances where definition=${name} and
                (balance>${row.balance} or (balance=${row.balance} and (platform,user_id)<(${user.platform},${user.userId}))))
            else null end rank`);
          return {
            ...result(row.balance),
            rank: position!.rank,
            total: position!.total,
          };
        }
        if (operation.type === "reserve" || operation.type === "settle") {
          const appId = operation.appId.trim();
          if (!appId) throw new RequestError("Enter a reservation owner.", 422);
          const transactionId = receiptId(operation.transactionId, "spend");
          const identity = and(
            eq(reservations.definition, name),
            eq(reservations.appId, appId),
            eq(reservations.transactionId, transactionId),
          );
          const prior = yield* db
            .select()
            .from(reservations)
            .where(identity)
            .get();
          if (
            prior &&
            (prior.platform !== user.platform ||
              prior.userId !== user.userId ||
              (reviewedAmount !== undefined &&
                prior.amount !== reviewedAmount) ||
              (operation.type === "reserve" &&
                integer(operation.amount) !== prior.amount))
          )
            throw new RequestError(
              "Transaction ID already used for another viewer or amount.",
              409,
            );
          const receipt = (
            value: typeof reservations.$inferSelect,
            replayed: boolean,
          ) => ({
            ...result(value.balance),
            transaction_id: transactionId,
            status: value.status,
            amount: value.amount,
            replayed,
          });
          if (operation.type === "settle") {
            if (!prior)
              throw new RequestError(
                "No reservation for this app and transaction.",
                404,
              );
            const status =
              operation.decision === "refund" ? "refunded" : "committed";
            if (prior.status === status) return receipt(prior, true);
            if (prior.status !== "reserved")
              throw new RequestError(
                "This reservation is already closed.",
                409,
              );
            const balance =
              status === "refunded"
                ? checkedBalance(row.balance + prior.amount)
                : row.balance;
            yield* db
              .update(reservations)
              .set({ balance, status })
              .where(identity);
            // Exclude this hold from the refund capacity check. Failure of
            // either change rolls back both the receipt and the credit.
            if (status === "refunded")
              yield* write(user, balance, row.multiplier);
            return receipt({ ...prior, balance, status }, false);
          }
          if (prior) return receipt(prior, true);
          const amount = integer(operation.amount);
          if (!amount)
            throw new RequestError("Reserve at least one point.", 422);
          if (
            ((yield* db.select({ n: count() }).from(reservations).get())?.n ??
              0) >= 100000
          )
            throw new RequestError(
              "Reservation capacity reached (100000). Existing transactions can still settle.",
              409,
            );
          const sufficient = row.balance >= amount;
          const balance = sufficient ? row.balance - amount : row.balance;
          if (sufficient) yield* write(user, balance, row.multiplier);
          const value: typeof reservations.$inferSelect = {
            definition: name,
            appId,
            transactionId,
            ...user,
            amount,
            balance,
            status: sufficient ? "reserved" : "insufficient",
          };
          yield* db.insert(reservations).values(value);
          return receipt(value, false);
        }
        if (operation.type === "spend-once") {
          const spendId = receiptId(operation.spendId, "spend"),
            amount = integer(operation.amount);
          const previous = yield* db
            .select()
            .from(spends)
            .where(
              and(eq(spends.definition, name), eq(spends.spendId, spendId)),
            )
            .get();
          if (previous) {
            if (
              previous.platform !== user.platform ||
              previous.userId !== user.userId ||
              previous.amount !== amount
            )
              throw new RequestError(
                "Spend ID already belongs to a different recipient or amount.",
                409,
              );
            return {
              ...result(previous.balance),
              spent: true,
              spend_id: spendId,
              spent_amount: previous.amount,
              replayed: true,
            };
          }
          if (row.balance < amount)
            return {
              ...result(row.balance),
              spent: false,
              spend_id: spendId,
              spent_amount: 0,
              replayed: false,
            };
          if (
            ((yield* db.select({ n: count() }).from(spends).get())?.n ?? 0) >=
            100000
          )
            throw new RequestError(
              "Durable points spend capacity reached (100000); existing spends remain replayable.",
              409,
            );
          const balance = checkedBalance(row.balance - amount);
          yield* write(user, balance, row.multiplier);
          yield* db.insert(spends).values({
            definition: name,
            spendId,
            platform: user.platform,
            userId: user.userId,
            amount,
            balance,
          });
          return {
            ...result(balance),
            spent: true,
            spend_id: spendId,
            spent_amount: amount,
            replayed: false,
          };
        }
        if (operation.type === "award-once") {
          const awardId = receiptId(operation.awardId, "award"),
            amount = integer(operation.amount);
          const policy = operation.stream
            ? JSON.stringify([
                operation.stream.id,
                operation.stream.maximum,
                operation.stream.tier?.groupName,
                operation.stream.tier?.multiplier,
              ])
            : null;
          const previous = yield* db
            .select()
            .from(awards)
            .where(
              and(eq(awards.definition, name), eq(awards.awardId, awardId)),
            )
            .get();
          if (previous) {
            if (
              previous.platform !== user.platform ||
              previous.userId !== user.userId ||
              previous.amount !== amount ||
              previous.useMultipliers !== operation.useMultipliers ||
              ((yield* db.get<{ policy: string }>(
                sql`select policy from points_stream_awards where definition=${name} and award_id=${awardId}`,
              ))?.policy ?? null) !== policy
            )
              throw new RequestError(
                "Award ID already belongs to a different recipient or amount.",
                409,
              );
            return {
              ...result(previous.balance),
              award_id: awardId,
              awarded_amount: previous.awardedAmount,
              replayed: true,
            };
          }
          if (
            ((yield* db.select({ n: count() }).from(awards).get())?.n ?? 0) >=
            100000
          )
            throw new RequestError(
              "Durable points award capacity reached (100000); existing awards remain replayable.",
              409,
            );
          const multiplier = operation.useMultipliers
            ? yield* multiplierFor(user, row.multiplier)
            : 1;
          const stream = operation.stream;
          let factor = 1;
          if (stream?.tier) {
            const group = yield* requireGroup(stream.tier.groupName);
            const match = yield* db
              .select()
              .from(members)
              .where(
                and(
                  eq(members.groupId, group.id),
                  eq(members.platform, user.platform),
                  eq(members.userId, user.userId),
                ),
              )
              .get();
            if (match) factor = stream.tier.multiplier;
          }
          const awardedAmount = checkedBalance(
            Math.trunc(amount * multiplier * factor),
          );
          if (stream) {
            const sum = yield* db.get<{ spent: number }>(
              sql`select coalesce(sum(amount),0) spent from points_stream_awards where definition=${name} and stream_id=${stream.id} and platform=${user.platform} and user_id=${user.userId}`,
            );
            if ((sum?.spent ?? 0) > stream.maximum - awardedAmount)
              throw new RequestError(
                "The viewer's stream award limit would be exceeded.",
                409,
              );
            yield* db.run(
              sql`insert into points_stream_awards values (${name},${awardId},${stream.id},${policy},${user.platform},${user.userId},${awardedAmount})`,
            );
          }
          const balance = checkedBalance(row.balance + awardedAmount);
          yield* write(user, balance, row.multiplier);
          yield* db.insert(awards).values({
            definition: name,
            awardId,
            platform: user.platform,
            userId: user.userId,
            amount,
            useMultipliers: operation.useMultipliers,
            awardedAmount,
            balance,
          });
          return {
            ...result(balance),
            award_id: awardId,
            awarded_amount: awardedAmount,
            replayed: false,
          };
        }
        switch (operation.type) {
          case "get":
            return result(row.balance);
          case "check":
            return {
              ...result(row.balance),
              sufficient: row.balance >= integer(operation.amount),
            };
          case "user-multiplier-get":
            return {
              ...result(row.balance),
              multiplier: yield* multiplierFor(user, row.multiplier),
            };
          case "user-multiplier-set": {
            const multiplier = multiplierValue(operation.multiplier);
            yield* write(user, row.balance, multiplier);
            return { ...result(row.balance), multiplier };
          }
          case "delete":
            yield* db.delete(balances).where(whereUser(user));
            return { ...result(definition.initialBalance), deleted: true };
          case "reset":
            yield* write(user, definition.initialBalance, row.multiplier);
            return result(definition.initialBalance);
          case "set": {
            const amount = integer(operation.amount);
            yield* write(user, amount, row.multiplier);
            return result(amount);
          }
          case "award":
          case "update": {
            const amount = integer(
              operation.amount,
              operation.type === "update",
            );
            const multiplier = operation.useMultipliers
              ? yield* multiplierFor(user, row.multiplier)
              : 1;
            const balance = checkedBalance(
              row.balance + Math.trunc(amount * multiplier),
            );
            yield* write(user, balance, row.multiplier);
            return result(balance);
          }
          case "spend": {
            const amount = integer(operation.amount);
            if (row.balance < amount)
              return { ...result(row.balance), spent: false };
            yield* write(user, row.balance - amount, row.multiplier);
            return { ...result(row.balance - amount), spent: true };
          }
          case "transfer": {
            const target = {
              platform: operation.targetPlatform,
              userId: operation.targetUserId.trim(),
            };
            if (
              target.platform === user.platform &&
              target.userId === user.userId
            )
              throw new RequestError(
                "Choose a different transfer recipient.",
                422,
              );
            const amount = integer(operation.amount);
            const targetRow = yield* read(target);
            if (row.balance < amount)
              return {
                ...result(row.balance),
                target_points: targetRow.balance,
                transferred: false,
              };
            const nextTarget = checkedBalance(targetRow.balance + amount);
            yield* write(user, row.balance - amount, row.multiplier);
            yield* write(target, nextTarget, targetRow.multiplier);
            return {
              ...result(row.balance - amount),
              target_points: nextTarget,
              transferred: true,
            };
          }
        }
      }),
    );
  const apply = (op: AutomationPointsOperation, reviewed?: number) =>
    workflow(store.orm.transaction((db) => inTransaction(db, op, reviewed)));
  return {
    inTransaction,
    execute: (
      operation: AutomationPointsOperation,
      automationId?: string,
      parentId?: string,
    ): Workflow<AutomationRuntimeFields> =>
      isPayout(operation) && submitPayout && automationId
        ? submitPayout(operation, automationId, parentId)
        : apply(operation),
    pending: ({ offset }: ApiInput<"/api/automations/reservations">) =>
      workflow(
        Effect.gen(function* () {
          const rows = yield* store.orm
            .select({
              definition: reservations.definition,
              appId: reservations.appId,
              transactionId: reservations.transactionId,
              platform: reservations.platform,
              userId: reservations.userId,
              amount: reservations.amount,
            })
            .from(reservations)
            .where(eq(reservations.status, "reserved"))
            .orderBy(
              asc(reservations.definition),
              asc(reservations.appId),
              asc(reservations.transactionId),
            )
            .limit(21)
            .offset(offset);
          return { pending: rows.slice(0, 20), hasMore: rows.length > 20 };
        }),
      ),
    settleReviewed: ({
      amount,
      ...selection
    }: ApiInput<"/api/automations/reservations/settle">) =>
      apply({ ...selection, type: "settle" }, amount).pipe(
        Effect.map((receipt) => ({ replayed: receipt.replayed === true })),
      ),
  };
}
