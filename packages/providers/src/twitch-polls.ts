import * as Schema from "effect/Schema";
import {
  TwitchPollWireSchema,
  TwitchPollPayloadSchema,
  type Activity,
} from "@stream3/contracts";
import {
  isProviderTimestamp,
  providerInstantNanoseconds,
} from "./provider-time.ts";
export const twitchPollTypes = [
  "channel.poll.begin",
  "channel.poll.progress",
  "channel.poll.end",
] as const;
export type TwitchPollType = (typeof twitchPollTypes)[number];
export const isTwitchPollType = (value: string): value is TwitchPollType =>
  twitchPollTypes.some((type) => type === value);
/** One validated snapshot supplies canonical activity and automation fields atomically. */
export function projectTwitchPoll(
  type: TwitchPollType,
  payload: unknown,
  observedAt: number,
): Partial<Activity> {
  const ending = type === "channel.poll.end";
  if (
    payload !== null &&
    typeof payload === "object" &&
    (ending
      ? Object.hasOwn(payload, "ends_at")
      : Object.hasOwn(payload, "ended_at") || Object.hasOwn(payload, "status"))
  )
    throw new Error("Poll payload contains contradictory lifecycle fields.");
  const wire = Schema.decodeUnknownSync(TwitchPollWireSchema)(payload);
  if (ending !== "ended_at" in wire)
    throw new Error("Poll time fields do not match its event type.");
  const end = "ended_at" in wire ? wire.ended_at : wire.ends_at;
  if (
    !isProviderTimestamp(wire.started_at) ||
    !isProviderTimestamp(end) ||
    !Number.isSafeInteger(observedAt)
  )
    throw new Error("Invalid poll timestamps.");
  const startNs = providerInstantNanoseconds(wire.started_at);
  const endNs = providerInstantNanoseconds(end);
  const durationNs = endNs - startNs;
  if (durationNs < 0n || (!ending && durationNs === 0n))
    throw new Error("Invalid poll time order.");
  if (
    new Set(wire.choices.map((choice) => choice.id)).size !==
    wire.choices.length
  )
    throw new Error("Duplicate poll choice identity.");
  for (const choice of wire.choices) {
    if (choice.bits_votes !== undefined && choice.bits_votes !== 0)
      throw new Error("Bits poll voting is unsupported.");
    if (
      type !== "channel.poll.begin" &&
      (choice.votes === undefined ||
        choice.channel_points_votes === undefined ||
        choice.bits_votes === undefined)
    )
      throw new Error("Poll counts are missing.");
    if (
      choice.votes !== undefined &&
      choice.channel_points_votes !== undefined &&
      choice.channel_points_votes > choice.votes
    )
      throw new Error("Poll vote counts are inconsistent.");
  }
  const complete = wire.choices.every(
    (choice) =>
      choice.votes !== undefined &&
      choice.channel_points_votes !== undefined &&
      choice.bits_votes !== undefined,
  );
  const sum = (key: "votes" | "channel_points_votes") => {
    const value = wire.choices.reduce(
      (total, choice) => total + (choice[key] ?? 0),
      0,
    );
    if (!Number.isSafeInteger(value))
      throw new Error("Poll aggregate exceeds supported range.");
    return value;
  };
  const total = sum("votes");
  const reward = sum("channel_points_votes");
  const ranked = [...wire.choices].sort(
    (a, b) => (b.votes ?? 0) - (a.votes ?? 0),
  );
  const winner =
    "status" in wire &&
    wire.status === "completed" &&
    complete &&
    (ranked[0]?.votes ?? 0) > 0 &&
    (ranked[0]?.votes ?? 0) > (ranked[1]?.votes ?? 0)
      ? ranked[0]
      : undefined;
  const poll = Schema.decodeUnknownSync(TwitchPollPayloadSchema)({
    ...wire,
    ...(complete
      ? {
          total_votes: total,
          regular_votes: total - reward,
          channel_points_votes: reward,
        }
      : {}),
    ...(ending
      ? {
          winning_choice: winner
            ? { id: winner.id, title: winner.title, votes: winner.votes }
            : null,
        }
      : {}),
  });
  const remainingNs = endNs - BigInt(observedAt) * 1000000n;
  const remaining =
    Number(
      remainingNs < 0n
        ? 0n
        : remainingNs > durationNs
          ? durationNs
          : remainingNs,
    ) / 1000000;
  return {
    type: ending
      ? "poll_end"
      : type === "channel.poll.begin"
        ? "poll_begin"
        : "poll_progress",
    name: wire.broadcaster_user_name,
    status: "status" in wire ? wire.status : "active",
    resourceId: wire.id,
    fields: {
      title: wire.title,
      interaction_id: wire.id,
      option_count: wire.choices.length,
      total_votes: total,
      ...Object.fromEntries(
        wire.choices.flatMap((choice, index) => [
          [`option_${index + 1}_title`, choice.title],
          [`option_${index + 1}_votes`, choice.votes ?? 0],
        ]),
      ),
      ...(ending ? { winning_option: winner?.title ?? "" } : {}),
      "poll.Id": wire.id,
      "poll.Title": wire.title,
      "poll.StartedAt": wire.started_at,
      "poll.choices.count": wire.choices.length,
      ...(complete
        ? {
            "poll.votes": total - reward,
            "poll.rewardVotes": reward,
            "poll.totalVotes": total,
          }
        : {}),
      ...(ending
        ? {
            "poll.endedAt": end,
            "poll.DurationRemaining": 0,
            "poll.ElapsedDuration": Number(durationNs) / 1e9,
          }
        : {
            "poll.EndsAt": end,
            "poll.Duration": Number(durationNs) / 1e9,
            "poll.DurationRemaining": remaining,
          }),
    },
    structuredFields: {
      poll: { ...poll, choices: poll.choices.map((choice) => ({ ...choice })) },
    },
  };
}
