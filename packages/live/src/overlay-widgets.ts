import * as Effect from "effect/Effect";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  layerVisible,
  remainingMs,
  widgetLimits,
  type Activity,
  type LayerOf,
  type Overlay,
  type OverlayLayer,
  type SupporterRow,
  type WidgetCommand,
  type WidgetControl,
  type WidgetValue,
} from "@stream3/contracts";
import { workflow, type DatabaseConnection } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { activities } from "./event-schema.ts";

type DB = EffectSQLiteNodeDatabase;
type WidgetLayer = LayerOf<"counter" | "timer" | "supporters">;
export const widgetSql =
  "CREATE TABLE IF NOT EXISTS overlay_widgets(overlay_id TEXT NOT NULL,layer_id TEXT NOT NULL,generation INTEGER NOT NULL,revision INTEGER NOT NULL,value TEXT NOT NULL,PRIMARY KEY(overlay_id,layer_id))";
const widgets = sqliteTable(
  "overlay_widgets",
  {
    overlayId: text("overlay_id").notNull(),
    layerId: text("layer_id").notNull(),
    generation: integer().notNull(),
    revision: integer().notNull(),
    value: text({ mode: "json" }).$type<WidgetValue>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.overlayId, t.layerId] })],
);
type Row = typeof widgets.$inferSelect;
const isWidget = (layer: OverlayLayer): layer is WidgetLayer =>
  layer.kind === "supporters" ||
  layer.kind === "timer" ||
  layer.kind === "counter";
const key = (overlayId: string, layerId: string) =>
  and(eq(widgets.overlayId, overlayId), eq(widgets.layerId, layerId));

/** Only public, normalized provider activity can reach a widget. Do not forward
 * raw event detail, message, identity or arbitrary custom payloads to an output. */
function support(event: Activity) {
  if (
    event.test ||
    event.origin !== "live" ||
    event.originalEventId ||
    !event.platform ||
    event.platform === "custom"
  )
    return;
  let action: string;
  let subscriptions = 0;
  switch (event.type) {
    case "follow":
      action = "Followed";
      break;
    case "subscription":
      action = "Subscribed";
      subscriptions = 1;
      break;
    case "resub":
      action = "Renewed";
      subscriptions = 1;
      break;
    case "upgrade":
      action = "Upgraded membership";
      break;
    case "gift":
      subscriptions =
        event.quantity &&
        Number.isSafeInteger(event.quantity) &&
        event.quantity > 0
          ? event.quantity
          : 0;
      action = subscriptions
        ? `Gifted ${subscriptions} ${subscriptions === 1 ? "sub" : "subs"}`
        : "Gifted subscriptions";
      break;
    case "cheer":
      action = event.quantity ? `Cheered ${event.quantity} Bits` : "Cheered";
      break;
    case "super_chat":
      action = "Sent a Super Chat";
      break;
    case "super_sticker":
      action = "Sent a Super Sticker";
      break;
    case "kicks":
      action = "Sent Kicks";
      break;
    case "jewels":
      action = "Sent Jewels";
      break;
    case "charity":
      action = "Donated to charity";
      break;
    default:
      return;
  }
  return {
    provider: event.platform,
    accountId:
      event.platform === "youtube" ? event.youtubeAccountId : event.channelId,
    subscriptions,
    row: {
      name: event.anonymous ? "Anonymous" : event.name.slice(0, 120),
      action,
    },
  };
}
type Support = NonNullable<ReturnType<typeof support>>;
function supporters(
  layer: LayerOf<"supporters">,
  events: readonly Support[],
  existing: readonly SupporterRow[] = [],
) {
  const { account } = layer.supporters;
  const rows: SupporterRow[] = [];
  for (const event of events) {
    if (
      account &&
      (account.provider !== event.provider || account.id !== event.accountId)
    )
      continue;
    rows.push(event.row);
    if (rows.length === 5) break;
  }
  return rows.length ? rows.concat(existing).slice(0, 5) : existing;
}
function initial(layer: WidgetLayer, history: readonly Support[]): WidgetValue {
  switch (layer.kind) {
    case "counter":
      return { kind: "counter", value: layer.counter.initial };
    case "timer":
      return {
        kind: "timer",
        clock: { status: "paused", remainingMs: layer.timer.minutes * 60000 },
      };
    case "supporters":
      return { kind: "supporters", rows: supporters(layer, history) };
  }
}
function keepValue(before: OverlayLayer | undefined, layer: WidgetLayer) {
  if (before?.kind !== layer.kind) return false;
  if (layer.kind === "supporters")
    return (
      before.supporters?.account?.id === layer.supporters.account?.id &&
      before.supporters?.account?.provider ===
        layer.supporters.account?.provider
    );
  return true;
}

/** Part of the publication transaction. An edit to layout or appearance must
 * not restart the show. Only Reset applies a changed starting value. */
export const publishWidgets = Effect.fn(function* (
  db: DB,
  overlayId: string,
  generation: number,
  previous: Overlay | undefined,
  next: Overlay | undefined,
) {
  const layers = next?.layers.filter(isWidget) ?? [];
  if (!layers.length && !previous?.layers.some(isWidget)) return;
  const existing = yield* db
    .delete(widgets)
    .where(eq(widgets.overlayId, overlayId))
    .returning();
  if (!layers.length) return;
  const rows: Row[] = [];
  let history: Support[] | undefined;
  for (const layer of layers) {
    const before = previous?.layers.find((item) => item.id === layer.id);
    const retained = keepValue(before, layer)
      ? existing.find((row) => row.layerId === layer.id)?.value
      : undefined;
    if (!retained && layer.kind === "supporters" && !history) {
      const recent = yield* db
        .select({ event: activities.json })
        .from(activities)
        .orderBy(desc(sql`rowid`))
        .limit(1000);
      history = recent.flatMap(({ event }) => support(event) ?? []);
    }
    rows.push({
      overlayId,
      layerId: layer.id,
      generation,
      revision: 0,
      value: retained ?? initial(layer, history ?? []),
    });
  }
  yield* db.insert(widgets).values(rows);
});

function extend(
  clock: Extract<WidgetValue, { kind: "timer" }>["clock"],
  ms: number,
  now: number,
): WidgetValue {
  const max = widgetLimits.minutes * 60000;
  return {
    kind: "timer",
    clock:
      clock.status === "paused"
        ? {
            status: "paused",
            remainingMs: Math.min(max, clock.remainingMs + ms),
          }
        : {
            status: "running",
            endsAt: Math.min(now + max, Math.max(clock.endsAt, now) + ms),
          },
  };
}
const save = (db: DB, row: Row, value: WidgetValue) =>
  db
    .update(widgets)
    .set({ value, revision: row.revision + 1 })
    .where(key(row.overlayId, row.layerId));

/** One update per affected published layer in the same transaction as the
 * provider receipt. Browser connections and scene visibility never admit events. */
export const applyWidgetEvents = Effect.fn(function* (
  db: DB,
  overlays: readonly Overlay[],
  added: readonly Activity[],
) {
  const events = added.flatMap((event) => support(event) ?? []).reverse();
  if (!events.length) return;
  const bonus = events.reduce((n, item) => n + item.subscriptions, 0);
  const now = Date.now();
  for (const overlay of overlays) {
    const layers = overlay.layers.filter(
      (layer) =>
        (layer.kind === "supporters" ||
          (layer.kind === "timer" && bonus && layer.timer.perSubscription)) &&
        layerVisible(overlay, layer),
    );
    if (!layers.length) continue;
    const states = yield* db
      .select()
      .from(widgets)
      .where(eq(widgets.overlayId, overlay.id));
    for (const layer of layers) {
      const row = states.find((row) => row.layerId === layer.id);
      if (!row) continue;
      const value = row.value;
      if (layer.kind === "supporters" && value.kind === "supporters") {
        const rows = supporters(layer, events, value.rows);
        if (rows !== value.rows)
          yield* save(db, row, { kind: "supporters", rows });
      } else if (
        layer.kind === "timer" &&
        value.kind === "timer" &&
        value.clock.status === "running" &&
        value.clock.endsAt > now
      ) {
        yield* save(
          db,
          row,
          extend(value.clock, bonus * layer.timer.perSubscription * 1000, now),
        );
      }
    }
  }
});

export function widgetChange(
  layer: LayerOf<"timer" | "counter">,
  value: WidgetValue,
  action: WidgetCommand["action"],
  now: number,
): WidgetValue | undefined {
  if (action === "reset") return initial(layer, []);
  if (
    layer.kind === "counter" &&
    value.kind === "counter" &&
    (action === "increment" || action === "decrement")
  ) {
    const next =
      value.value + (action === "increment" ? 1 : -1) * layer.counter.step;
    if (Math.abs(next) <= widgetLimits.count)
      return { kind: "counter", value: next };
  }
  if (layer.kind === "timer" && value.kind === "timer") {
    const clock = value.clock;
    const ms = remainingMs(clock, now);
    if (action === "pause" && clock.status === "running")
      return { kind: "timer", clock: { status: "paused", remainingMs: ms } };
    if (action === "start" && clock.status === "paused" && ms > 0)
      return { kind: "timer", clock: { status: "running", endsAt: now + ms } };
    if (action === "addMinute" && ms < widgetLimits.minutes * 60000)
      return extend(
        ms === 0 ? { status: "paused", remainingMs: 0 } : clock,
        60000,
        now,
      );
  }
}
export const commandWidget = (
  db: DatabaseConnection["Service"],
  current: (
    id: string,
  ) => Effect.Effect<
    | { generation: number; publication: { overlay: Overlay } | null }
    | undefined,
    unknown
  >,
  input: WidgetCommand,
  changed: (overlayId: string) => void,
) =>
  workflow(
    db.transaction(() =>
      Effect.gen(function* () {
        const active = yield* current(input.overlayId);
        const overlay = active?.publication?.overlay;
        const layer = overlay?.layers.find((l) => l.id === input.layerId);
        const row = yield* db
          .select()
          .from(widgets)
          .where(key(input.overlayId, input.layerId))
          .get();
        if (
          !overlay ||
          !layer ||
          !layerVisible(overlay, layer) ||
          (layer.kind !== "timer" && layer.kind !== "counter") ||
          active?.generation !== input.generation ||
          !row ||
          row.generation !== input.generation ||
          row.revision !== input.revision
        )
          return yield* Effect.fail(
            new RequestError(
              "This live control changed. Review its current value.",
              409,
            ),
          );
        const next = widgetChange(layer, row.value, input.action, Date.now());
        if (!next)
          return yield* Effect.fail(
            new RequestError(
              "This action is unavailable for the current value.",
              409,
            ),
          );
        yield* save(db, row, next);
        yield* db.$client.afterCommit(
          Effect.sync(() => changed(row.overlayId)),
        );
        return { ok: true as const };
      }),
    ),
  );

export const widgetControls = Effect.fn(function* (
  db: DB,
  publications: readonly {
    generation: number;
    publication: { overlay: Overlay } | null;
  }[],
) {
  const result: WidgetControl[] = [];
  if (
    !publications.some((p) =>
      p.publication?.overlay.layers.some(
        (l) => l.kind === "counter" || l.kind === "timer",
      ),
    )
  )
    return result;
  // Publication inserts rows in layer order. Keep identical names in that
  // order as their values change so the operator can tell them apart.
  const rows = yield* db
    .select()
    .from(widgets)
    .orderBy(sql`rowid`);
  const active = new Map(
    publications.map((p) => [p.publication?.overlay.id, p]),
  );
  for (const { value, ...target } of rows) {
    const current = active.get(target.overlayId);
    const overlay = current?.publication?.overlay;
    const layer = overlay?.layers.find((layer) => layer.id === target.layerId);
    if (
      !layer ||
      !overlay ||
      current?.generation !== target.generation ||
      !layerVisible(overlay, layer)
    )
      continue;
    const control =
      layer.kind === "counter" && value.kind === "counter"
        ? { ...value, ...layer.counter }
        : layer.kind === "timer" && value.kind === "timer"
          ? { ...value, ...layer.timer }
          : undefined;
    if (control)
      result.push({
        ...target,
        overlayName: overlay.name,
        layerName: layer.name,
        label: layer.text,
        control,
      });
  }
  return result;
});
export const outputWidgets = Effect.fn(function* (
  db: DB,
  overlay: Overlay,
  generation: number,
) {
  if (!overlay.layers.some(isWidget)) return {};
  const rows = yield* db
    .select()
    .from(widgets)
    .where(
      and(
        eq(widgets.overlayId, overlay.id),
        eq(widgets.generation, generation),
      ),
    );
  const entries: [string, WidgetValue][] = [];
  for (const row of rows) {
    const layer = overlay.layers.find((l) => l.id === row.layerId);
    if (!layer || !layerVisible(overlay, layer)) continue;
    const value = row.value;
    entries.push([
      row.layerId,
      value.kind === "supporters" && layer.supporters?.display === "latest"
        ? { kind: "supporters", rows: value.rows.slice(0, 1) }
        : value,
    ]);
  }
  return Object.fromEntries(entries);
});
