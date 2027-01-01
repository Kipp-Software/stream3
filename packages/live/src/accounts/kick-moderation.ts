import { createHash } from "node:crypto";
import type { AutomationInput, PlatformEvent } from "@stream3/contracts";
import { projectKickModeration } from "@stream3/providers/kick-moderation";
import * as Effect from "effect/Effect";
import { workflow } from "@stream3/workflows";
import type { ActivityJournal } from "../activity-journal.ts";

export function kickModerationInput(event: PlatformEvent) {
  const projected = projectKickModeration(event.payload);
  const accountId = projected.fields.broadcaster_user_id;
  return {
    id: createHash("sha256")
      .update(JSON.stringify(["kick-moderation", accountId, event.id]))
      .digest("hex"),
    type: "event",
    source: "kick",
    event: projected.eventType,
    userId: projected.userId,
    fields: { ...projected.fields, account_id: accountId },
  } satisfies AutomationInput;
}

/** Receipt reconciliation precedes age/current-owner checks; new staging is generation-fenced. */
export function admitKickModeration(
  journal: ActivityJournal,
  event: PlatformEvent,
  guard: (accountId: string) => () => boolean,
  reconcileOnly = false,
) {
  return workflow(
    Effect.gen(function* () {
      const input = kickModerationInput(event);
      const current = guard(input.fields.account_id);
      const prior = yield* journal.reconcileUniqueInput(
        input,
        event.observedAt,
      );
      if (prior === "accepted") return true;
      if (reconcileOnly) return false;
      yield* journal.acceptKickModeration(
        input,
        event.observedAt,
        input.fields.account_id,
        current,
      );
      return true;
    }),
  );
}
