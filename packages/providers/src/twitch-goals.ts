import * as Schema from "effect/Schema";
import {
  TwitchGoalBeginProgressWireSchema,
  TwitchGoalEndWireSchema,
  type TwitchGoalEventType,
} from "@stream3/contracts";
import { isProviderTimestamp } from "./provider-time.ts";
export type { TwitchGoalEventType } from "@stream3/contracts";
export function projectTwitchGoal(type: TwitchGoalEventType, payload: unknown) {
  const fields =
    type === "channel.goal.end"
      ? Schema.decodeUnknownSync(TwitchGoalEndWireSchema)(payload)
      : Schema.decodeUnknownSync(TwitchGoalBeginProgressWireSchema)(payload);
  if (
    !isProviderTimestamp(fields.started_at) ||
    (fields.ended_at !== undefined && !isProviderTimestamp(fields.ended_at))
  )
    throw Error("Invalid goal timestamp.");
  return {
    eventType: type,
    userId: "",
    fields: {
      ...fields,
      "goal.id": fields.id,
      "goal.type": fields.type,
      "goal.description": fields.description,
      "goal.currentAmount": fields.current_amount,
      "goal.targetAmount": fields.target_amount,
      "goal.startedAt": fields.started_at,
      ...(fields.ended_at !== undefined
        ? { "goal.endedAt": fields.ended_at }
        : {}),
    },
  };
}
