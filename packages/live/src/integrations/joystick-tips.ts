import { createHash } from "node:crypto";
import { and, count, eq, ne, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import type {
  AutomationInput,
  AutomationRuntimeFields,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { TipCounter } from "./joysticktv.ts";
import {
  joystickTipCounters as tips,
  integrationConnections,
} from "./schema.ts";

// Only called inside the activity journal transaction, after the immutable
// provider receipt is checked. Both projections and their totals commit together.
export const projectJoystickTip = Effect.fn(function* (
  orm: EffectSQLiteNodeDatabase,
  input: AutomationInput,
) {
  const {
    account_id: channelId,
    event_id: eventId,
    item_id: itemId,
    item_title: title,
    viewer_id: viewerId,
    amount,
  } = input.fields;
  if (
    typeof channelId !== "string" ||
    !channelId ||
    typeof eventId !== "string" ||
    input.id !== JSON.stringify(["joysticktv", channelId, eventId])
  )
    return [input];
  const by = typeof itemId === "string" && itemId ? "id" : "title";
  const key = by === "id" ? itemId : title;
  if (typeof key !== "string" || !key) return [input];
  const fields = { ...input.fields, counter_by: by, counter_key: key };
  if (
    typeof amount === "number" &&
    Number.isSafeInteger(amount) &&
    amount >= 0
  ) {
    // A title is a label bucket only. Do not infer an item from price or a
    // viewer ID from a screen name. Aggregate and viewer resets are independent.
    const increment = (viewer: string) =>
      Effect.gen(function* () {
        const [row] = yield* orm
          .insert(tips)
          .values({ channelId, by, key, viewer, total: 1, tokens: amount })
          .onConflictDoUpdate({
            target: [tips.channelId, tips.by, tips.key, tips.viewer],
            set: {
              total: sql`${tips.total} + 1`,
              tokens: sql`${tips.tokens} + ${amount}`,
            },
          })
          .returning({ total: tips.total, tokens: tips.tokens });
        if (row.total === 1) {
          const [size] = yield* orm
            .select({ n: count() })
            .from(tips)
            .where(eq(tips.channelId, channelId));
          if (size.n > 50000)
            throw new RequestError(
              "JoystickTV item history is full. Reset unused counters before reconnecting.",
              503,
            );
        }
        return row;
      });
    const item = yield* increment("");
    Object.assign(fields, { counter: item.total, item_tokens: item.tokens });
    if (typeof viewerId === "string" && viewerId) {
      const viewer = yield* increment(viewerId);
      Object.assign(fields, {
        viewer_counter: viewer.total,
        viewer_tokens: viewer.tokens,
      });
    }
  }
  return [
    { ...input, fields },
    {
      ...input,
      fields,
      event: "tip_menu_item_tipped",
      id: createHash("sha256")
        .update(JSON.stringify([input.id, "tip_menu_item_tipped"]))
        .digest("hex"),
    },
  ];
});

export function joystickCounter(
  orm: EffectSQLiteNodeDatabase,
  op: TipCounter,
  current: () => boolean,
) {
  return workflow(
    orm.transaction(() =>
      Effect.gen(function* () {
        const connection = yield* orm
          .select()
          .from(integrationConnections)
          .where(eq(integrationConnections.id, "joysticktv"))
          .get();
        if (
          !current() ||
          !connection?.enabled ||
          connection.accountId !== op.channelId
        )
          throw new RequestError(
            "JoystickTV channel changed. Check the selected channel.",
            409,
          );
        const where = and(
          eq(tips.channelId, op.channelId),
          "itemKey" in op
            ? and(eq(tips.by, op.matchBy), eq(tips.key, op.itemKey))
            : undefined,
          op.type === "joystick-item-viewers-reset"
            ? ne(tips.viewer, "")
            : eq(tips.viewer, "viewerId" in op ? op.viewerId : ""),
        );
        switch (op.type) {
          case "joystick-item-counter":
          case "joystick-item-viewer-counter": {
            const result = yield* orm.select().from(tips).where(where).get();
            return {
              count: result?.total ?? 0,
              tokens: result?.tokens ?? 0,
            } as AutomationRuntimeFields;
          }
          case "joystick-item-counter-reset":
          case "joystick-item-viewers-reset":
          case "joystick-item-viewer-reset":
          case "joystick-viewer-reset":
            yield* orm.delete(tips).where(where);
            return { acknowledged: true } as AutomationRuntimeFields;
        }
      }),
    ),
  );
}
