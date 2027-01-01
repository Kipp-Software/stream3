import { randomUUID } from "node:crypto";
import { and, count, eq, sql } from "drizzle-orm";
import { observedHistoryUserLimit } from "@stream3/contracts";
import * as Effect from "effect/Effect";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type {
  FirstWordsForget,
  FirstWordsRule,
  FirstWordsIdentity,
  FirstWordsResetPlan,
  FirstWordsStatus,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import {
  firstWordsAccounts as accounts,
  firstWordsSeen as seen,
  firstWordsLifecycle as lifecycle,
} from "../event-schema.ts";

/** SQL only: the activity journal owns serialization and the transaction. */
export function firstWords(orm: EffectSQLiteNodeDatabase) {
  const key = (provider: string, accountId: string) =>
    and(eq(accounts.provider, provider), eq(accounts.accountId, accountId));
  const seenKey = (provider: string, accountId: string) =>
    and(eq(seen.provider, provider), eq(seen.accountId, accountId));
  const read = (provider: string, accountId: string) =>
    orm.select().from(accounts).where(key(provider, accountId)).get();
  const capacity = Effect.gen(function* () {
    if (
      ((yield* orm.select({ n: count() }).from(accounts).get())?.n ?? 0) >= 32
    )
      throw new RequestError(
        "First Words history reached 32 accounts; forget disconnected history to continue",
        503,
      );
  });
  const fence = (current: () => boolean) => {
    if (!current())
      throw new RequestError(
        "First Words account changed; reconnect and try again",
        409,
      );
  };
  return {
    start: Effect.fn(function* (runId: string) {
      const prior = yield* orm
        .select()
        .from(lifecycle)
        .where(eq(lifecycle.id, 1))
        .get();
      const now = Date.now();
      if (!Number.isSafeInteger(now) || now < 0)
        throw new RequestError(
          "System clock is invalid; First Words startup stopped",
          409,
        );
      const validStop =
        prior?.state === "stopped" &&
        typeof prior.stoppedAt === "number" &&
        Number.isSafeInteger(prior.stoppedAt) &&
        prior.stoppedAt >= 0;
      const reason: NonNullable<FirstWordsStatus["startup"]>["reason"] = !prior
        ? "no-marker"
        : prior.state === "restored"
          ? "restore"
          : !validStop
            ? "unclean-stop"
            : prior.stoppedAt! > now
              ? "clock-backward"
              : "clean-stop";
      let resetCount = 0;
      if (reason === "clean-stop") {
        const rows = yield* orm.select().from(accounts);
        for (const row of rows) {
          if (
            row.resetAfterHours === null ||
            now - prior!.stoppedAt! < row.resetAfterHours * 3600000
          )
            continue;
          yield* orm.delete(seen).where(seenKey(row.provider, row.accountId));
          yield* orm
            .update(accounts)
            .set({
              epoch: randomUUID(),
              startedAt: now,
              resetAt: now,
              viewerCount: 0,
            })
            .where(key(row.provider, row.accountId));
          resetCount++;
        }
      }
      const startup = { reason, resetCount, at: now };
      const value = {
        id: 1,
        runId,
        state: "running" as const,
        stoppedAt: null,
        startup,
      };
      yield* orm
        .insert(lifecycle)
        .values(value)
        .onConflictDoUpdate({ target: lifecycle.id, set: value });
      return startup;
    }),
    stop: Effect.fn(function* (runId: string) {
      const prior = yield* orm
        .select()
        .from(lifecycle)
        .where(eq(lifecycle.id, 1))
        .get();
      if (prior?.state !== "running" || prior.runId !== runId)
        throw new RequestError(
          "First Words lifecycle owner changed before stopping",
          409,
        );
      const now = Date.now();
      if (
        !Number.isSafeInteger(now) ||
        now < 0 ||
        (prior.startup && now < prior.startup.at)
      )
        throw new RequestError(
          "System clock moved backward; First Words stop could not be recorded",
          409,
        );
      yield* orm
        .update(lifecycle)
        .set({ state: "stopped", stoppedAt: now })
        .where(and(eq(lifecycle.id, 1), eq(lifecycle.runId, runId)));
      return { stopped: true as const };
    }),
    configure: Effect.fn(function* (
      request: FirstWordsRule,
      isCurrent: () => boolean,
    ) {
      fence(isCurrent);
      const row = yield* read(request.provider, request.accountId);
      if ((row?.ruleRevision ?? null) !== request.expectedRuleRevision)
        throw new RequestError(
          "First Words reset rule changed; refresh before editing",
          409,
        );
      const ruleRevision = randomUUID();
      if (row)
        yield* orm
          .update(accounts)
          .set({ ruleRevision, resetAfterHours: request.resetAfterHours })
          .where(key(request.provider, request.accountId));
      else {
        yield* capacity;
        yield* orm.insert(accounts).values({
          provider: request.provider,
          accountId: request.accountId,
          epoch: randomUUID(),
          startedAt: Date.now(),
          resetAt: null,
          ruleRevision,
          resetAfterHours: request.resetAfterHours,
        });
      }
      fence(isCurrent);
      return {
        configured: true as const,
        ruleRevision,
        resetAfterHours: request.resetAfterHours,
      };
    }),
    observe: Effect.fn(function* (
      provider: FirstWordsIdentity["provider"],
      accountId: string,
      userId: string,
      observedAt: number,
    ) {
      let row = yield* read(provider, accountId);
      if (!row) {
        yield* capacity;
        row = {
          provider,
          accountId,
          viewerCount: 0,
          epoch: randomUUID(),
          startedAt: Date.now(),
          resetAt: null,
          ruleRevision: randomUUID(),
          resetAfterHours: null,
        };
        yield* orm.insert(accounts).values(row);
      }
      if (row.resetAt !== null && observedAt <= row.resetAt) return false;
      if (
        yield* orm
          .select()
          .from(seen)
          .where(
            and(
              seenKey(provider, accountId),
              eq(seen.epoch, row.epoch),
              eq(seen.userId, userId),
            ),
          )
          .get()
      )
        return false;
      // Every insertion increments its owning epoch. Summing at most 32 counters
      // keeps the cost independent of both audience size and history length.
      if (
        ((yield* orm
          .select({ n: sql<number>`sum(${accounts.viewerCount})` })
          .from(accounts)
          .get())?.n ?? 0) >= observedHistoryUserLimit
      )
        throw new RequestError(
          `First Words history reached ${observedHistoryUserLimit} viewers. Reset an account or forget disconnected history to continue.`,
          503,
        );
      yield* orm
        .insert(seen)
        .values({ provider, accountId, epoch: row.epoch, userId });
      return true;
    }),
    prepare: Effect.fn(function* (
      provider: FirstWordsIdentity["provider"],
      accountId: string,
      isCurrent: () => boolean,
    ) {
      fence(isCurrent);
      const row = yield* read(provider, accountId);
      if (!row) yield* capacity;
      fence(isCurrent);
      return {
        kind: "first-words-reset",
        provider,
        account_id: accountId,
        expected_epoch: row?.epoch ?? null,
        issued_at: Date.now(),
      } satisfies FirstWordsResetPlan;
    }),
    reset: Effect.fn(function* (
      plan: FirstWordsResetPlan,
      isCurrent: () => boolean,
    ) {
      fence(isCurrent);
      const row = yield* read(plan.provider, plan.account_id);
      if ((row?.epoch ?? null) !== plan.expected_epoch)
        throw new RequestError(
          "First Words history changed; refresh before resetting",
          409,
        );
      if (!row) yield* capacity;
      yield* orm.delete(seen).where(seenKey(plan.provider, plan.account_id));
      const resetAt = Date.now();
      const value = {
        provider: plan.provider,
        accountId: plan.account_id,
        epoch: randomUUID(),
        startedAt: resetAt,
        resetAt,
        viewerCount: 0,
      };
      if (row)
        yield* orm
          .update(accounts)
          .set(value)
          .where(key(plan.provider, plan.account_id));
      else
        yield* orm.insert(accounts).values({
          ...value,
          ruleRevision: randomUUID(),
          resetAfterHours: null,
        });
      fence(isCurrent);
      return { reset: true as const };
    }),
    forget: Effect.fn(function* (
      identity: FirstWordsForget,
      isDisconnected: () => boolean,
    ) {
      fence(isDisconnected);
      const row = yield* read(identity.provider, identity.accountId);
      if (
        !row ||
        row.epoch !== identity.expectedEpoch ||
        row.ruleRevision !== identity.expectedRuleRevision
      )
        throw new RequestError(
          "First Words history changed; refresh before forgetting",
          409,
        );
      yield* orm
        .delete(seen)
        .where(seenKey(identity.provider, identity.accountId));
      yield* orm
        .delete(accounts)
        .where(key(identity.provider, identity.accountId));
      fence(isDisconnected);
      return { forgotten: true as const };
    }),
    history: Effect.fn(function* (
      connected: (
        provider: FirstWordsIdentity["provider"],
        accountId: string,
      ) => boolean,
      connectedAccounts: FirstWordsStatus["connectedAccounts"] = [],
    ) {
      const marker = yield* orm
        .select()
        .from(lifecycle)
        .where(eq(lifecycle.id, 1))
        .get();
      const rows = yield* orm.select().from(accounts);
      const entries = rows.map((row) => ({
        accountId: row.accountId,
        epoch: row.epoch,
        startedAt: row.startedAt,
        ruleRevision: row.ruleRevision,
        resetAfterHours: row.resetAfterHours,
        provider: row.provider as FirstWordsIdentity["provider"],
        viewerCount: row.viewerCount,
        connected: connected(
          row.provider as FirstWordsIdentity["provider"],
          row.accountId,
        ),
      }));
      const viewerCount = rows.reduce((n, t) => n + t.viewerCount, 0);
      return {
        accounts: entries,
        connectedAccounts,
        startup: marker?.startup ?? null,
        accountCount: entries.length,
        viewerCount,
        accountLimit: 32,
        viewerLimit: observedHistoryUserLimit,
        error:
          viewerCount >= observedHistoryUserLimit
            ? "First Words history is full. Reset or forget history to admit new viewers."
            : entries.length >= 32
              ? "First Words tracks 32 accounts. Forget a disconnected account to track another."
              : null,
      } satisfies FirstWordsStatus;
    }),
  };
}
