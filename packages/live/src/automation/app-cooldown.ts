import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import { and, count, inArray, sql } from "drizzle-orm";
import type {
  AutomationCoreOperation,
  AutomationRun,
} from "@stream3/contracts";
import type { EventResources } from "../event-resources.ts";
import { RequestError } from "@stream3/workflows/errors";
import { automationClocks as clocks } from "./schema.ts";

type Db = EventResources["orm"];
type Policy = NonNullable<
  Extract<AutomationCoreOperation, { type: "community-action" }>["cooldown"]
>;
type Bucket = { id: string; ms: number };
const hash = (parts: readonly string[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const active = sql`EXISTS (SELECT 1 FROM automation_runs WHERE id=substr(automation_clocks.id,10,36) AND status IN ('queued','running','waiting'))`;

/** One absolute deadline per bucket. Repeated checks never move the refill
 * schedule. A pending success occupies a credit, without starting its timer. */
export const reviewAppCooldown = Effect.fn(function* (
  db: Db,
  policy: Policy,
  parent: AutomationRun,
  namespace: readonly string[],
) {
  const viewer = parent.input.userId
    ? hash([parent.input.source, parent.input.userId])
    : policy.viewer;
  if (policy.viewerSeconds && !viewer)
    throw new RequestError("Choose a viewer for the per-viewer cooldown.", 422);
  const owner = hash(namespace);
  const bucket = (suffix: string, seconds: number): Bucket => ({
    id: owner + ":" + hash([policy.group, suffix]),
    ms: seconds * 1000,
  });
  const buckets = [
    bucket("global", policy.globalSeconds),
    bucket("viewer:" + viewer, policy.viewerSeconds),
  ].filter((row) => row.ms > 0);
  const now = Date.now();
  let remainingSeconds = 0;
  let pending = false;
  if (buckets.length) {
    const deadlines = yield* db
      .select()
      .from(clocks)
      .where(
        inArray(
          clocks.id,
          buckets.map((row) => "app-debt:" + row.id),
        ),
      );
    const reserved = yield* db
      .select({ id: clocks.id })
      .from(clocks)
      .where(
        and(sql`${clocks.id} GLOB ${"app-hold:*:" + owner + ":*"}`, active),
      );
    for (const { id, ms } of buckets) {
      const held = reserved.filter((row) => row.id.endsWith(":" + id)).length;
      const debt =
        deadlines.find((row) => row.id === "app-debt:" + id)?.time ?? 0;
      if (held >= policy.credits) pending = true;
      else
        remainingSeconds = Math.max(
          remainingSeconds,
          Math.ceil((debt - now - (policy.credits - held - 1) * ms) / 1000),
        );
    }
    if (!policy.checkOnly && !pending && !remainingSeconds) {
      const used = yield* db
        .select({ n: count() })
        .from(clocks)
        .where(
          and(
            sql`${clocks.id} GLOB ${"app-debt:" + owner + ":*"}`,
            sql`${clocks.time} > ${now}`,
          ),
        )
        .get();
      if ((used?.n ?? 0) + reserved.length + buckets.length > 2048)
        throw new RequestError(
          "Too many active cooldowns for this action slot. Wait for a credit to refill.",
          409,
        );
    }
  }
  return {
    result: {
      limited: pending || remainingSeconds > 0,
      pending,
      remainingSeconds,
    },
    record: (runId: string | null) =>
      Effect.gen(function* () {
        if (!runId && policy.consume !== "attempt") return;
        for (const b of buckets) {
          if (policy.consume === "success") {
            yield* db
              .insert(clocks)
              .values({ id: "app-hold:" + runId + ":" + b.id, time: b.ms })
              .run();
          } else yield* charge(db, b, now);
        }
      }),
  };
});

const charge = (db: Db, b: Bucket, now: number) =>
  db
    .insert(clocks)
    .values({ id: "app-debt:" + b.id, time: now + b.ms })
    .onConflictDoUpdate({
      target: clocks.id,
      set: { time: sql`max(${clocks.time},${now})+${b.ms}` },
    })
    .run();

/** Same transaction as the final run transition. Active reservations survive
 * queue pause and restart. Failed or cancelled runs release without charging. */
export const settleAppCooldown = Effect.fn(function* (
  db: Db,
  run: AutomationRun,
) {
  const prefix = "app-hold:" + run.id + ":";
  const rows = yield* db
    .delete(clocks)
    .where(sql`${clocks.id} GLOB ${prefix + "*"}`)
    .returning();
  if (run.status === "completed")
    for (const row of rows)
      yield* charge(
        db,
        { id: row.id.slice(prefix.length), ms: row.time },
        run.finishedAt ?? Date.now(),
      );
});

export const expiredAppCooldowns = (now: number) => sql`(
  (${clocks.id} GLOB 'app-debt:*' AND ${clocks.time} <= ${now})
  OR (${clocks.id} GLOB 'app-hold:*' AND NOT ${active})
)`;
