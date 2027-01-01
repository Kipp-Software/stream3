import { publishedTriggerId } from "./trigger-identity.ts";
import type {
  AutomationDefinition,
  AutomationSaved,
  CoreControlOperation,
  AutomationRuntimeFields,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import { and, count, eq, gt, gte, lt, ne, sql, type SQL } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import { automationDefinitions } from "../event-schema.ts";
import { commandCounters as counters } from "./core-control-schema.ts";
import { automationClocks as clocks } from "./schema.ts";

type Db = EffectSQLiteNodeDatabase;
type CommandOperation = Extract<
  CoreControlOperation,
  { type: "command-counter" | "command-counter-reset" | "command-cooldown" }
>;
type ViewerReset = Extract<
  CoreControlOperation,
  { type: "viewer-counters-reset" }
>;
const fields = (value: AutomationRuntimeFields): AutomationRuntimeFields =>
  value;
const counterLimit = 100_000;
export const cooldownScope = (actionId: string, triggerId?: string) =>
  JSON.stringify([actionId, triggerId ?? null]);
export const globalCooldownId = (scope: string) => "cooldown:" + scope;
// Length-independent, collision-free keys even when a component contains a
// delimiter. The final ':' gives a half-open prefix range without LIKE wildcards.
const userKey = (scope: string) => "user:" + scope;
export const userCooldownId = (
  actionId: string,
  provider: string,
  userId: string,
) => userKey(actionId) + ":" + JSON.stringify([provider, userId]);
const allUserClocks = (actionId: string) =>
  and(
    gte(clocks.id, userKey(actionId) + ":"),
    lt(clocks.id, userKey(actionId) + ";"),
  );

export function commandAt(definition: AutomationDefinition, index: number) {
  const trigger = definition.triggers[index];
  return trigger?.type === "chat" && (trigger.mode ?? "command") === "command"
    ? trigger
    : undefined;
}
export function commandById(
  definition: AutomationDefinition,
  triggerId: string,
) {
  return commandAt(
    definition,
    definition.triggers.findIndex((t) => t.triggerId === triggerId),
  );
}

// Counters and clock rows follow a trigger through a move. A retired
// command or a switch of platform must not leak state into another target.
export const retireChangedCommands = (
  db: Db,
  previous: AutomationDefinition,
  next: AutomationDefinition | undefined,
) =>
  Effect.gen(function* () {
    const action = cooldownScope(previous.id);
    if (!next?.cooldownSeconds) yield* clearCooldowns(db, action, "global");
    if (!next?.userCooldownSeconds) yield* clearCooldowns(db, action, "users");
    for (const index of previous.triggers.keys()) {
      const command = commandAt(previous, index);
      if (!command) continue;
      const triggerId = publishedTriggerId(command);
      const incoming = next && commandById(next, triggerId);
      const retained = incoming?.provider === command.provider;
      const scope = cooldownScope(previous.id, triggerId);
      if (!retained || !(incoming.cooldownSeconds ?? next?.cooldownSeconds))
        yield* clearCooldowns(db, scope, "global");
      if (
        !retained ||
        !(incoming.userCooldownSeconds ?? next?.userCooldownSeconds)
      )
        yield* clearCooldowns(db, scope, "users");
      if (!retained && next)
        yield* db
          .delete(counters)
          .where(
            and(
              eq(counters.actionId, previous.id),
              eq(counters.triggerId, triggerId),
            ),
          );
    }
  });

// Called exactly once per admitted command, inside the receipt transaction.
// Accepted intake can outlive its deployment. A retired command must never
// contribute to a replacement command's counters.
export const recordCommandAdmission = (
  db: Db,
  saved: AutomationSaved,
  triggerId: string,
  provider: string,
  userId: string,
) =>
  Effect.gen(function* () {
    const actionId = saved.definition.id;
    const current = yield* db
      .select({ saved: automationDefinitions.json })
      .from(automationDefinitions)
      .where(eq(automationDefinitions.id, actionId))
      .get();
    if (
      !current ||
      (saved.revision !== current.saved.revision &&
        commandById(current.saved.definition, triggerId)?.provider !== provider)
    )
      return;
    const keys = userId ? ["", userId] : [""];
    yield* db
      .insert(counters)
      .values(
        keys.map((id) => ({
          actionId,
          triggerId,
          provider,
          userId: id,
          total: 1,
        })),
      )
      .onConflictDoUpdate({
        target: [
          counters.actionId,
          counters.triggerId,
          counters.provider,
          counters.userId,
        ],
        set: { total: sql`${counters.total}+1` },
      });
    const usage = yield* db.select({ n: count() }).from(counters).get();
    if ((usage?.n ?? 0) > counterLimit)
      throw new RequestError(
        "Command counters are full. Reset unused command counters to resume admission.",
        503,
      );
  });

const resetCounters = (db: Db, where: SQL | undefined) =>
  Effect.gen(function* () {
    if (!where) throw new RequestError("Choose a counter to reset", 422);
    const rows = yield* db
      .select({ n: count() })
      .from(counters)
      .where(where)
      .get();
    yield* db.delete(counters).where(where);
    return fields({ affected: rows?.n ?? 0 });
  });
export const resetViewerCounters = (db: Db, { target }: ViewerReset) =>
  resetCounters(
    db,
    and(
      eq(counters.provider, target.provider),
      eq(counters.userId, target.userId),
    ),
  );

export const clearCooldowns = (
  db: Db,
  actionId: string,
  scope: "global" | "users",
) =>
  db
    .delete(clocks)
    .where(
      scope === "global"
        ? eq(clocks.id, globalCooldownId(actionId))
        : allUserClocks(actionId),
    );

export const commandControl = (
  db: Db,
  definition: AutomationDefinition,
  op: CommandOperation,
  revision: number,
) =>
  Effect.gen(function* () {
    const { target, actionId, triggerId } = op;
    const command = commandById(definition, triggerId);
    const scope = cooldownScope(actionId, triggerId);
    if (!command) throw new RequestError("Select a chat command trigger", 422);
    if (target.type === "user" && command.provider !== target.provider)
      throw new RequestError("Select a viewer on the command's platform", 422);
    const selected = and(
      eq(counters.actionId, actionId),
      eq(counters.triggerId, triggerId),
      eq(counters.provider, command.provider),
      target.type === "users"
        ? ne(counters.userId, "")
        : eq(counters.userId, target.type === "user" ? target.userId : ""),
    );
    if (op.type === "command-counter-reset")
      return fields({
        ...(yield* resetCounters(db, selected)),
        triggerId,
        revision,
      });
    const durationSeconds =
      target.type === "global"
        ? (command.cooldownSeconds ?? definition.cooldownSeconds)
        : (command.userCooldownSeconds ?? definition.userCooldownSeconds);
    const clock =
      target.type === "users"
        ? allUserClocks(scope)
        : eq(
            clocks.id,
            target.type === "global"
              ? globalCooldownId(scope)
              : userCooldownId(scope, target.provider, target.userId),
          );
    const now = Date.now();
    const active = and(clock, gt(clocks.time, now));
    if (op.type === "command-counter") {
      const row = yield* db
        .select({ n: counters.total })
        .from(counters)
        .where(selected)
        .get();
      const deadline = durationSeconds
        ? yield* db.select().from(clocks).where(active).get()
        : undefined;
      return fields({
        triggerId,
        revision,
        count: row?.n ?? 0,
        durationSeconds,
        remainingSeconds: deadline
          ? Math.ceil((deadline.time - now) / 1000)
          : 0,
      });
    }
    const affected =
      (yield* db.select({ n: count() }).from(clocks).where(active).get())?.n ??
      0;
    const change = op.adjustment;
    if (
      change.type === "remove" ||
      (change.type === "reset" && !durationSeconds)
    )
      yield* db.delete(clocks).where(active);
    else
      yield* db
        .update(clocks)
        .set({
          time:
            change.type === "add"
              ? sql`min(${clocks.time}+${change.seconds * 1000},${now + 86400000})`
              : now + durationSeconds * 1000,
        })
        .where(active);
    return fields({ affected, triggerId, revision });
  });
