import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import * as Effect from "effect/Effect";
import { sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import type {
  ApiInput,
  ApiOutput,
  AutomationCoreOperation,
  AutomationPointsOperation,
  AutomationInput,
  CommunitySettingValues,
  CurrencyDefinition,
} from "@stream3/contracts";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  getChannelOrdinal,
  getWatchMinutes,
  type AudienceChannel,
} from "./audience.ts";

type Currency = AudienceChannel & { appId: string; currency: string };
type Viewer = Currency & { userId: string };
type Row = Currency & {
  id: number;
  definition: string;
  enrolled: number;
  enabled: number;
  next_delivery: number;
};
type Spend = Extract<AutomationCoreOperation, { type: "currency-spend" }>;
type Refund = Extract<
  ApiInput<"/api/audience/manage">["action"],
  { kind: "refund" }
>;
type Redemption = Omit<
  ApiOutput<"/api/audience/wallet">["receipts"][number],
  "pending"
>;
type Receipt = Omit<Redemption, "status"> & {
  status: Redemption["status"] | "insufficient";
};
type Origin = {
  input: Pick<AutomationInput, "valueTriggerChain">;
  automationId: string;
};
type Delivery = (
  key: string,
  value: { id: string; name: string; at: number; balance: number },
  origin?: Origin,
) => Workflow<void>;
const select = sql`select id,app as appId,currency,platform,account as accountId,definition,enrolled,enabled,next_delivery from loyalty_currencies`;
const where = (p: Currency) =>
  sql`app=${p.appId} and currency=${p.currency} and platform=${p.platform} and account=${p.accountId}`;
const definition = (row: Row): CurrencyDefinition => JSON.parse(row.definition);
const conflict = (msg: string) => new RequestError(msg, 409);
const find = Effect.fn(function* (db: Db, p: Currency) {
  const row = yield* db.get<Row>(
    sql`${select} where ${where(p)} and attached=1`,
  );
  if (!row)
    throw new RequestError(
      "Currency unavailable for this app and channel.",
      403,
    );
  return row;
});
export function listCurrencies(db: Db, c: AudienceChannel) {
  return workflow(
    Effect.gen(function* () {
      const rows = yield* db.all<Row>(
        sql`${select} where platform=${c.platform} and account=${c.accountId} and attached=1 order by app,currency`,
      );
      return rows.map((r) => ({
        appId: r.appId,
        definition: definition(r),
        enabled: !!r.enabled,
        enrolled: !!r.enrolled,
      }));
    }),
  );
}
// Periods track rate changes and pauses in channel sample ordinals. At each
// boundary the old entitlement freezes. A new period never reuses old minutes.
const closePeriod = Effect.fn(function* (db: Db, row: Row) {
  const end = yield* getChannelOrdinal(db, row);
  yield* db.run(
    sql`delete from loyalty_periods where owner=${row.id} and start=${end} and stop is null`,
  );
  yield* db.run(
    sql`update loyalty_periods set stop=${end} where owner=${row.id} and stop is null`,
  );
});
const openPeriod = Effect.fn(function* (db: Db, row: Row) {
  const d = definition(row),
    watch = d.earn.find((p) => p.type === "watch-time");
  if (!watch) return;
  if (
    yield* db.get(
      sql`select 1 from loyalty_rule_controls where owner=${row.id} and watch=0`,
    )
  )
    return;
  const last = yield* db.get<{ stop: number; points: number; minutes: number }>(
    sql`select stop,points,minutes from loyalty_periods where owner=${row.id} order by start desc limit 1`,
  );
  const start =
    !row.enrolled && d.enrollment === "include-history"
      ? 0
      : yield* getChannelOrdinal(db, row);
  if (!row.enrolled)
    yield* db.run(
      sql`update loyalty_currencies set enrolled=1 where id=${row.id}`,
    );
  if (
    last?.stop === start &&
    last.minutes === watch.minutes &&
    last.points === watch.points
  ) {
    yield* db.run(
      sql`update loyalty_periods set stop=null where owner=${row.id} and stop=${start}`,
    );
    return;
  }
  yield* db.run(
    sql`insert into loyalty_periods(owner,start,minutes,points) values(${row.id},${start},${watch.minutes},${watch.points})`,
  );
});
// Disabling a policy, changing channels or uninstalling must revoke any
// uncommitted deliveries. Return reserved points in that same transaction.
const refundPending = Effect.fn(function* (db: Db, id: number) {
  const queued = yield* db.all<{ viewer: string; amount: number }>(
    sql`select viewer,sum(amount) as amount from loyalty_receipts where owner=${id} and pending=1 group by viewer`,
  );
  for (const r of queued) yield* change(db, id, r.viewer, r.amount);
  if (queued.length)
    yield* db.run(
      sql`update loyalty_receipts set pending=0,status='refunded',origin=null where owner=${id} and pending=1`,
    );
});
/** Called in the transaction which changes the manifest or its account binding. */
export const configureCurrencies = Effect.fn(function* (
  db: Db,
  appId: string,
  definitions: readonly CurrencyDefinition[],
  settings: CommunitySettingValues,
) {
  const previous = yield* db.all<Row>(
    sql`${select} where app=${appId} and attached=1`,
  );
  const pending = new Set(definitions);
  for (const row of previous) {
    const d = definitions.find(
      (x) =>
        x.id === row.currency &&
        x.platform === row.platform &&
        settings[x.accountSetting] === row.accountId,
    );
    if (d && isDeepStrictEqual(d, definition(row))) {
      pending.delete(d);
      continue;
    }
    yield* refundPending(db, row.id);
    if (row.enabled) yield* closePeriod(db, row);
    yield* db.run(
      sql`update loyalty_currencies set attached=0 where id=${row.id}`,
    );
  }
  for (const d of pending) {
    const accountId = settings[d.accountSetting];
    if (typeof accountId !== "string" || !accountId) continue;
    const target = { appId, currency: d.id, platform: d.platform, accountId };
    const old = yield* db.get<Row>(sql`${select} where ${where(target)}`);
    const enabled =
      d.enrollment === "include-history" &&
      (!old || !isDeepStrictEqual(d, definition(old)))
        ? 0
        : (old?.enabled ?? 1);
    const chat = d.earn.find((p) => p.type === "chat");
    if (
      d.deliveryKey &&
      (yield* db.get(
        sql`select 1 from loyalty_currencies where delivery_key=${d.deliveryKey} and attached=1`,
      ))
    )
      throw conflict(
        "Another currency uses this overlay value. Choose a unique delivery key.",
      );
    yield* db.run(sql`insert into loyalty_currencies(app,currency,platform,account,definition,attached,enabled,delivery_key,bonus,cooldown_ms,live_only,exclude_commands)
 values(${appId},${d.id},${d.platform},${accountId},${JSON.stringify(d)},1,${enabled},${d.deliveryKey ?? null},${chat?.points ?? null},${chat ? chat.cooldownMinutes * 60000 : null},${Number(chat?.liveOnly ?? false)},${Number(chat?.excludeCommands ?? false)})
 on conflict(app,currency,platform,account) do update set definition=excluded.definition,attached=1,enabled=excluded.enabled,delivery_key=excluded.delivery_key,bonus=excluded.bonus,cooldown_ms=excluded.cooldown_ms,live_only=excluded.live_only,exclude_commands=excluded.exclude_commands`);
    const attached = yield* find(db, target);
    // A changed or reinstalled policy invalidates outstanding rule edits.
    yield* db.run(sql`insert into loyalty_rule_controls(owner,revision,chat,watch) values(${attached.id},${randomUUID()},1,1)
      on conflict(owner) do update set revision=excluded.revision,chat=1,watch=1`);
    if (enabled) yield* openPeriod(db, attached);
  }
});
export function setCurrencyEnabled(
  db: Db,
  p: Currency & { enabled: boolean; expectedDefinition: CurrencyDefinition },
) {
  return workflow(
    db.transaction(() =>
      Effect.gen(function* () {
        const row = yield* find(db, p);
        if (
          !isDeepStrictEqual(p.expectedDefinition, definition(row)) ||
          !!row.enabled === p.enabled
        )
          throw conflict(
            "Currency changed. Review the earning rules and try again.",
          );
        if (p.enabled) yield* openPeriod(db, row);
        else {
          yield* closePeriod(db, row);
          yield* refundPending(db, row.id);
        }
        yield* db.run(
          sql`update loyalty_currencies set enabled=${Number(p.enabled)} where id=${row.id}`,
        );
        yield* db.run(
          sql`update loyalty_rule_controls set revision=${randomUUID()} where owner=${row.id}`,
        );
        return { enabled: p.enabled };
      }),
    ),
  );
}
/** Per-rule edits run inside the points transaction. They never grant enrollment,
 * pause spending, cancel deliveries or attach a different currency. */
export const payoutRules = Effect.fn(function* (
  db: Db,
  op: Extract<
    AutomationPointsOperation,
    { type: "payout-rules" | "payout-state" }
  >,
) {
  const row = yield* find(db, op);
  const policy = definition(row);
  const control = yield* db.get<{
    revision: string;
    chat: number;
    watch: number;
  }>(
    sql`select revision,chat,watch from loyalty_rule_controls where owner=${row.id}`,
  );
  if (!control) throw conflict("No payout rules for this currency.");
  if (op.type === "payout-state") {
    if (!row.enabled)
      throw conflict(
        "Enable this currency in Studio before changing its payout rules.",
      );
    if (op.expectedRevision !== control.revision)
      throw conflict("Payout rules changed. Read the current rules again.");
    if (!policy.earn.some((rule) => rule.type === op.rule))
      throw new RequestError("Unknown payout rule for this currency.", 404);
    const key = op.rule === "chat" ? "chat" : "watch";
    if (!!control[key] !== op.enabled) {
      if (key === "watch" && !op.enabled) yield* closePeriod(db, row);
      control[key] = Number(op.enabled);
      control.revision = randomUUID();
      yield* db.run(
        sql`update loyalty_rule_controls set revision=${control.revision},watch=${control.watch},chat=${control.chat} where owner=${row.id}`,
      );
      if (key === "watch" && op.enabled) yield* openPeriod(db, row);
    }
  }
  return {
    platform: row.platform,
    accountId: row.accountId,
    appId: row.appId,
    currency: row.currency,
    revision: control.revision,
    currencyEnabled: !!row.enabled,
    rules: policy.earn.map((rule) => ({
      rule: rule.type,
      points: rule.points,
      minutes: rule.type === "watch-time" ? rule.minutes : rule.cooldownMinutes,
      enabled: !!control[rule.type === "chat" ? "chat" : "watch"],
      liveOnly: rule.type === "watch-time" || rule.liveOnly,
      excludeCommands: rule.type === "chat" && rule.excludeCommands,
    })),
  };
});
function checked(balance: number) {
  if (!Number.isSafeInteger(balance) || balance < 0)
    throw conflict("Balance outside the supported range.");
  return balance;
}
const read = Effect.fn(function* (db: Db, row: Row, p: Viewer) {
  const wallet = yield* db.get<{ delta: number }>(
    sql`select delta from loyalty_wallets where owner=${row.id} and viewer=${p.userId}`,
  );
  let total = wallet?.delta ?? 0;
  const periods = yield* db.all<{
    points: number;
    minutes: number;
    start: number;
    stop: number | null;
  }>(
    sql`select points,minutes,start,stop from loyalty_periods where owner=${row.id} order by start`,
  );
  const accrued = new Map<string, number>();
  for (const period of periods) {
    const minutes = yield* getWatchMinutes(db, {
      ...p,
      from: period.start,
      to: period.stop ?? undefined,
    });
    const id = period.points + "/" + period.minutes;
    const available = (accrued.get(id) ?? 0) + minutes;
    total += Math.floor(available / period.minutes) * period.points;
    accrued.set(id, available % period.minutes);
  }
  return checked(total);
});
export function currencyBalance(db: Db, p: Viewer) {
  return workflow(
    db.transaction(() =>
      Effect.gen(function* () {
        return { balance: yield* read(db, yield* find(db, p), p) };
      }),
    ),
  );
}
function change(db: Db, owner: number, user: string, delta: number) {
  return db.run(sql`insert into loyalty_wallets(owner,viewer,delta) values(${owner},${user},${delta})
 on conflict(owner,viewer) do update set delta=delta+excluded.delta`);
}
export function adjustCurrency(
  db: Db,
  p: Viewer & { expectedBalance: number; delta: number },
) {
  return workflow(
    db.transaction(() =>
      Effect.gen(function* () {
        const row = yield* find(db, p);
        const before = yield* read(db, row, p);
        if (before !== p.expectedBalance)
          throw conflict("Balance changed. Refresh and try again.");
        const balance = checked(before + p.delta);
        yield* change(db, row.id, p.userId, p.delta);
        return { balance };
      }),
    ),
  );
}
export function currencyReceipts(db: Db, p: Viewer) {
  return workflow(
    Effect.gen(function* () {
      const row = yield* find(db, p);
      const rows = yield* db.all<Redemption & { pending: number }>(
        sql`select tx as transactionId,amount,at,status,pending from loyalty_receipts
          where owner=${row.id} and viewer=${p.userId} and status!='insufficient' order by id desc limit 20`,
      );
      return rows.map((r) => ({ ...r, pending: !!r.pending }));
    }),
  );
}
export function refundCurrency(db: Db, p: Refund) {
  return workflow(
    db.transaction(() =>
      Effect.gen(function* () {
        const row = yield* find(db, p);
        const receipt = yield* db.get<Pick<Receipt, "amount" | "status">>(
          sql`select amount,status from loyalty_receipts where owner=${row.id} and tx=${p.transactionId} and viewer=${p.userId}
            and amount=${p.expectedAmount} and pending=${Number(p.expectedPending)}`,
        );
        if (!receipt)
          throw conflict(
            "The purchase changed. Review its delivery and amount again.",
          );
        if (receipt.status !== "redeemed")
          throw conflict("This purchase is unavailable or already refunded.");
        const balance = checked((yield* read(db, row, p)) + receipt.amount);
        yield* change(db, row.id, p.userId, receipt.amount);
        yield* db.run(
          sql`update loyalty_receipts set status='refunded',pending=0,origin=null where owner=${row.id} and tx=${p.transactionId}`,
        );
        return { balance };
      }),
    ),
  );
}

const spacingMs = 8000;
const maxQueued = 64;
type Purchase = Receipt & {
  origin: string | null;
  id: number;
  name: string | null;
  balance: number;
  userId: string;
};
const purchase = sql`select id,origin,viewer as userId,tx as transactionId,amount,at,status,name,balance from loyalty_receipts`;
const send = Effect.fn(function* (
  db: Db,
  owner: number,
  key: string,
  item: Pick<Purchase, "origin" | "id" | "transactionId" | "balance" | "name">,
  publish: Delivery,
  now: number,
) {
  if (!item.name) throw conflict("The queued purchase has no display name.");
  yield* publish(
    key,
    {
      id: item.transactionId,
      name: item.name,
      at: now,
      balance: item.balance,
    },
    item.origin ? (JSON.parse(item.origin) as Origin) : undefined,
  );
  yield* db.run(
    sql`update loyalty_receipts set pending=0,origin=null where id=${item.id}`,
  );
  yield* db.run(
    sql`update loyalty_currencies set next_delivery=${now + spacingMs} where id=${owner}`,
  );
});

/** Caller owns the value mutation lock and database transaction. A receipt
 * doubles as the durable pending delivery until the value write commits. */
export function spendCurrency(
  db: Db,
  p: Spend,
  publish: Delivery,
  now = Date.now(),
  source?: Origin,
) {
  return workflow(
    Effect.gen(function* () {
      const row = yield* find(db, p);
      const key = definition(row).deliveryKey;
      const prior = yield* db.get<Purchase>(
        sql`${purchase} where owner=${row.id} and tx=${p.transactionId}`,
      );
      const name = p.delivery?.name ?? null;
      if (prior) {
        if (
          prior.userId !== p.userId ||
          prior.amount !== p.amount ||
          prior.name !== name
        )
          throw conflict(
            "Transaction ID already used for a different purchase.",
          );
        return { balance: prior.balance, status: prior.status, replayed: true };
      }
      if (!row.enabled)
        throw conflict("Earning and spending are paused for this currency.");
      if (!!key !== !!name)
        throw new RequestError(
          "Provide a display name exactly when this currency delivers an overlay effect.",
          422,
        );
      const before = yield* read(db, row, p);
      const status =
        before < p.amount ? ("insufficient" as const) : ("redeemed" as const);
      const balance =
        status === "redeemed" ? checked(before - p.amount) : before;
      const deliver = key && status === "redeemed";
      const queue = deliver
        ? (yield* db.get<{ n: number }>(
            sql`select count(*) n from loyalty_receipts where owner=${row.id} and pending=1`,
          ))!.n
        : 0;
      if (queue >= maxQueued)
        throw conflict(
          "The overlay queue is full. This purchase was not charged.",
        );
      if (status === "redeemed") yield* change(db, row.id, p.userId, -p.amount);
      // Only persist the writer and recursion fence. Chat payloads stay in the originating journal.
      const origin =
        deliver && source
          ? JSON.stringify({
              automationId: source.automationId,
              input: { valueTriggerChain: source.input.valueTriggerChain },
            })
          : null;
      const saved = yield* db.get<{
        id: number;
      }>(sql`insert into loyalty_receipts(owner,viewer,tx,amount,at,status,balance,name,origin,pending)
 values(${row.id},${p.userId},${p.transactionId},${p.amount},${now},${status},${balance},${name},${origin},${deliver ? 1 : 0}) returning id`);
      if (key && deliver && !queue && row.next_delivery <= now)
        yield* send(
          db,
          row.id,
          key,
          {
            id: saved!.id,
            transactionId: p.transactionId,
            name,
            balance,
            origin,
          },
          publish,
          now,
        );
      return { status, balance, replayed: false };
    }),
  );
}
export function dueDeliveries(db: Db, now: number) {
  return workflow(
    db.all<{
      id: number;
    }>(sql`select id from loyalty_currencies c where attached=1 and delivery_key is not null and next_delivery<=${now}
 and exists(select 1 from loyalty_receipts r where r.owner=c.id and pending=1)
 order by next_delivery,id limit 20`),
  );
}
export function deliverNext(
  db: Db,
  id: number,
  now: number,
  publish: Delivery,
) {
  return workflow(
    Effect.gen(function* () {
      const row = yield* db.get<{ key: string }>(
        sql`select delivery_key as key from loyalty_currencies where id=${id} and attached=1 and next_delivery<=${now}`,
      );
      if (!row?.key) return;
      const item = yield* db.get<Purchase>(
        sql`${purchase} where owner=${id} and pending=1 order by id limit 1`,
      );
      if (item) yield* send(db, id, row.key, item, publish, now);
    }),
  );
}

// An unavailable destination keeps its head receipt. Give other currencies
// their turn and report the failure through Live's scheduler diagnostics.
export function drainDeliveries(
  db: Db,
  now: number,
  run: (work: (publish: Delivery) => Workflow<void>) => Workflow<void>,
) {
  return workflow(
    Effect.gen(function* () {
      const due = yield* dueDeliveries(db, now);
      let failures = 0;
      for (const item of due) {
        yield* run((publish) => deliverNext(db, item.id, now, publish)).pipe(
          Effect.catch(() =>
            Effect.gen(function* () {
              failures++;
              yield* db.run(
                sql`update loyalty_currencies set next_delivery=${now + 15000} where id=${item.id} and next_delivery<=${now}`,
              );
            }),
          ),
        );
      }
      if (failures)
        throw conflict(
          "Queued currency delivery unavailable. Retrying in 15 seconds.",
        );
    }),
  );
}
