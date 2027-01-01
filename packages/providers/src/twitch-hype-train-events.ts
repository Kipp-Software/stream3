import * as Schema from "effect/Schema";
import {
  TwitchHypeTrainBeginWireSchema,
  TwitchHypeTrainProgressWireSchema,
  TwitchHypeTrainEndWireSchema,
  twitchHypeTrainTypes,
  type Activity,
  type MetricValue,
} from "@stream3/contracts";
import { isProviderTimestamp } from "./provider-time.ts";
export const isTwitchHypeTrainType = (
  value: string,
): value is (typeof twitchHypeTrainTypes)[number] =>
  twitchHypeTrainTypes.some((type) => type === value);
export function projectTwitchHypeTrain(
  type: string,
  payload: unknown,
): Partial<Activity> {
  const wire =
    type === "channel.hype_train.begin"
      ? Schema.decodeUnknownSync(TwitchHypeTrainBeginWireSchema)(payload)
      : type === "channel.hype_train.progress"
        ? Schema.decodeUnknownSync(TwitchHypeTrainProgressWireSchema)(payload)
        : type === "channel.hype_train.end"
          ? Schema.decodeUnknownSync(TwitchHypeTrainEndWireSchema)(payload)
          : (() => {
              throw Error("Unknown Hype Train event.");
            })();
  const times = [
    wire.started_at,
    ...("expires_at" in wire
      ? [wire.expires_at]
      : [wire.ended_at, wire.cooldown_ends_at]),
  ];
  if (times.some((time) => !isProviderTimestamp(time)))
    throw Error("Invalid Hype Train timestamp.");
  const fields: Record<string, MetricValue> = {
    id: wire.id,
    event_level: wire.level,
    level: wire.level,
    total: wire.total,
    started_at: wire.started_at,
    startedAt: wire.started_at,
    trainType: wire.type,
    isGoldenKappaTrain: wire.type === "golden_kappa",
    isTreasureTrain: wire.type === "treasure",
    isSharedTrain: wire.is_shared_train,
    ...(wire.shared_train_participants === null
      ? { shared_train_participants: null }
      : {}),
  };
  for (const contribution of wire.top_contributions) {
    const prefix = `top.${contribution.type}`;
    fields[`${prefix}.total`] = contribution.total;
    fields[`${prefix}.user`] = contribution.user_name;
    fields[`${prefix}.userId`] = contribution.user_id;
    fields[`${prefix}.userName`] = contribution.user_login;
  }
  if ("expires_at" in wire) {
    const duration =
      (Date.parse(wire.expires_at) - Date.parse(wire.started_at)) / 1000;
    if (!Number.isFinite(duration) || duration < 0)
      throw Error("Hype Train expiry precedes start.");
    Object.assign(fields, {
      progress: wire.progress,
      goal: wire.goal,
      expires_at: wire.expires_at,
      expiresAt: wire.expires_at,
      duration,
    });
    if (wire.goal > 0)
      Object.assign(fields, {
        percentDecimal: wire.progress / wire.goal,
        percent: (wire.progress / wire.goal) * 100,
      });
  } else
    Object.assign(fields, {
      ended_at: wire.ended_at,
      cooldown_ends_at: wire.cooldown_ends_at,
    });
  if ("all_time_high_level" in wire && "all_time_high_total" in wire)
    Object.assign(fields, {
      allTimeHighLevel: wire.all_time_high_level,
      allTimeHighTotal: wire.all_time_high_total,
    });
  return {
    type:
      type === "channel.hype_train.begin"
        ? "hype_train_begin"
        : type === "channel.hype_train.progress"
          ? "hype_train_progress"
          : "hype_train_end",
    name: wire.broadcaster_user_name,
    actor: null,
    fields,
    structuredFields: {
      top_contributions: wire.top_contributions.map((row) => ({ ...row })),
      ...(wire.shared_train_participants == null
        ? {}
        : {
            shared_train_participants: wire.shared_train_participants.map(
              (row) => ({ ...row }),
            ),
          }),
    },
  };
}
