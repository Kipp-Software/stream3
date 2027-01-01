import * as Schema from "effect/Schema";
import {
  TwitchPredictionEventWireSchema,
  type Activity,
} from "@stream3/contracts";
import {
  isProviderTimestamp,
  providerInstantNanoseconds,
} from "./provider-time.ts";
export const twitchPredictionTypes = [
  "channel.prediction.begin",
  "channel.prediction.progress",
  "channel.prediction.lock",
  "channel.prediction.end",
] as const;
export type TwitchPredictionType = (typeof twitchPredictionTypes)[number];
export const isTwitchPredictionType = (
  value: string,
): value is TwitchPredictionType =>
  twitchPredictionTypes.some((type) => type === value);
/** A single bounded snapshot supplies canonical metrics, alerts, and automation fields. */
export function projectTwitchPrediction(
  type: TwitchPredictionType,
  payload: unknown,
  observedAt: number,
): Partial<Activity> {
  const phase =
    type === "channel.prediction.end"
      ? "end"
      : type === "channel.prediction.lock"
        ? "lock"
        : "scheduled";
  const forbidden =
    phase === "end"
      ? ["locks_at", "locked_at"]
      : phase === "lock"
        ? ["locks_at", "ended_at", "status", "winning_outcome_id"]
        : ["locked_at", "ended_at", "status", "winning_outcome_id"];
  if (
    payload !== null &&
    typeof payload === "object" &&
    forbidden.some((key) => Object.hasOwn(payload, key))
  )
    throw Error("Prediction payload contains contradictory lifecycle fields.");
  const wire = Schema.decodeUnknownSync(TwitchPredictionEventWireSchema)(
    payload,
  );
  if (
    (phase === "end") !== "ended_at" in wire ||
    (phase === "lock") !== "locked_at" in wire
  )
    throw Error("Prediction time fields do not match its event type.");
  const at =
    "ended_at" in wire
      ? wire.ended_at
      : "locked_at" in wire
        ? wire.locked_at
        : wire.locks_at;
  if (
    !isProviderTimestamp(wire.started_at) ||
    !isProviderTimestamp(at) ||
    !Number.isSafeInteger(observedAt)
  )
    throw Error("Invalid prediction timestamps.");
  const elapsed =
    providerInstantNanoseconds(at) -
    providerInstantNanoseconds(wire.started_at);
  if (elapsed < 0n || (phase === "scheduled" && elapsed === 0n))
    throw Error("Invalid prediction time order.");
  if (
    new Set(wire.outcomes.map((item) => item.id)).size !== wire.outcomes.length
  )
    throw Error("Duplicate prediction outcome identity.");
  const total = wire.outcomes.reduce(
    (sum, item) => sum + (item.channel_points ?? 0),
    0,
  );
  if (!Number.isSafeInteger(total))
    throw Error("Prediction aggregate exceeds supported range.");
  const winner =
    "winning_outcome_id" in wire && wire.status === "resolved"
      ? wire.outcomes.find((item) => item.id === wire.winning_outcome_id)
      : undefined;
  if ("status" in wire && wire.status === "resolved" && !winner)
    throw Error("Prediction winner is not an outcome.");
  return {
    type:
      type === "channel.prediction.begin"
        ? "prediction_begin"
        : type === "channel.prediction.progress"
          ? "prediction_progress"
          : type === "channel.prediction.lock"
            ? "prediction_lock"
            : "prediction_end",
    name: wire.broadcaster_user_name,
    resourceId: wire.id,
    status:
      "status" in wire ? wire.status : phase === "lock" ? "locked" : "active",
    fields: {
      title: wire.title,
      interaction_id: wire.id,
      option_count: wire.outcomes.length,
      total_points: total,
      ...Object.fromEntries(
        wire.outcomes.flatMap((item, index) => [
          [`option_${index + 1}_title`, item.title],
          [`option_${index + 1}_votes`, item.users ?? 0],
          [`option_${index + 1}_points`, item.channel_points ?? 0],
        ]),
      ),
      ...(phase === "end" ? { winning_option: winner?.title ?? "" } : {}),
      "prediction.Id": wire.id,
      "prediction.Title": wire.title,
      "prediction.CreatedAt": wire.started_at,
      ...(phase === "scheduled"
        ? {
            "prediction.LocksAt": at,
            "prediction.PredictionWindow": Number(elapsed) / 1e9,
          }
        : phase === "lock"
          ? {
              "prediction.LockedAt": at,
              "prediction.ElapsedDuration": Number(elapsed) / 1e9,
            }
          : {
              "prediction.EndedAt": at,
              "prediction.ElapsedDuration": Number(elapsed) / 1e9,
            }),
      ...(winner
        ? {
            "prediction.winningOutcome.id": winner.id,
            "prediction.winningOutcome.title": winner.title,
            "prediction.winningOutcome.color": winner.color.toUpperCase(),
            ...(winner.users !== undefined
              ? { "prediction.winningOutcome.users": winner.users }
              : {}),
            ...(winner.channel_points !== undefined
              ? { "prediction.winningOutcome.points": winner.channel_points }
              : {}),
          }
        : {}),
    },
    structuredFields: {
      prediction: {
        ...wire,
        outcomes: wire.outcomes.map((item) => ({ ...item })),
      },
    },
  };
}
