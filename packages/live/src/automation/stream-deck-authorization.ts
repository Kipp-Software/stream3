import * as Effect from "effect/Effect";
import { eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type { AutomationInput } from "@stream3/contracts";
import { automationControls } from "./control-schema.ts";
/** Recheck the explicit grant at admission, before a durable plan is pinned. */
export const allowsStreamDeckInput = Effect.fn(function* (
  orm: EffectSQLiteNodeDatabase,
  input: AutomationInput,
  automationId: string,
) {
  if (
    input.source !== "elgato" ||
    ![
      "stream-deck.dial-rotated",
      "stream-deck.connected",
      "stream-deck.disconnected",
      "stream-deck.info",
    ].includes(input.event)
  )
    return true;
  const id = input.fields.control_id;
  if (typeof id !== "string") return false;
  const grant = yield* orm
    .select()
    .from(automationControls)
    .where(eq(automationControls.id, id))
    .get();
  return grant?.actionIds.includes(automationId) ?? false;
});
