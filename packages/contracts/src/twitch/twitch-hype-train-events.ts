import * as Schema from "effect/Schema";
import type {
  AutomationRuntimeFields,
  AutomationValue,
} from "../automation/automation-value";
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const identity = {
  broadcaster_user_id: text(512),
  broadcaster_user_login: text(100),
  broadcaster_user_name: text(200),
};
export const TwitchHypeTrainContributionSchema = Schema.Struct({
  user_id: text(512),
  user_login: text(100),
  user_name: text(200),
  type: Schema.Literals(["bits", "subscription", "other"]),
  total: count,
});
export const TwitchHypeTrainParticipantSchema = Schema.Struct(identity);
const base = {
  id: text(512),
  ...identity,
  total: count,
  level: count,
  top_contributions: Schema.Array(TwitchHypeTrainContributionSchema).check(
    Schema.isMaxLength(3),
    Schema.makeFilter(
      (rows) =>
        new Set(rows.map((row) => row.type)).size === rows.length ||
        "Use one top contributor per contribution type.",
    ),
  ),
  shared_train_participants: Schema.optional(
    Schema.NullOr(
      Schema.Array(TwitchHypeTrainParticipantSchema).check(
        Schema.isMaxLength(100),
      ),
    ),
  ),
  started_at: text(100),
  type: Schema.Literals(["regular", "treasure", "golden_kappa"]),
  is_shared_train: Schema.Boolean,
};
const running = {
  ...base,
  progress: count,
  goal: count,
  expires_at: text(100),
};
export const TwitchHypeTrainBeginWireSchema = Schema.Struct({
  ...running,
  all_time_high_level: count,
  all_time_high_total: count,
});
export const TwitchHypeTrainProgressWireSchema = Schema.Struct(running);
export const TwitchHypeTrainEndWireSchema = Schema.Struct({
  ...base,
  ended_at: text(100),
  cooldown_ends_at: text(100),
});
export const twitchHypeTrainTypes = [
  "channel.hype_train.begin",
  "channel.hype_train.progress",
  "channel.hype_train.end",
] as const;
export type TwitchHypeTrainType = (typeof twitchHypeTrainTypes)[number];
export const twitchHypeTrainFilterSchema = (draft: boolean) =>
  Schema.Union([
    Schema.Struct({ event: Schema.Literal("update") }),
    Schema.Struct({
      event: Schema.Literal("level-up"),
      min: Schema.optional(
        draft
          ? Schema.Union([count, Schema.String.check(Schema.isMaxLength(100))])
          : count,
      ),
      max: Schema.optional(
        draft
          ? Schema.Union([count, Schema.String.check(Schema.isMaxLength(100))])
          : count,
      ),
    }).check(
      Schema.makeFilter(
        (value) =>
          draft ||
          value.min === undefined ||
          value.max === undefined ||
          Number(value.min) <= Number(value.max) ||
          "Minimum level must not exceed maximum level.",
      ),
    ),
  ]);
export const TwitchHypeTrainTriggerFilterSchema =
  twitchHypeTrainFilterSchema(false);
export type TwitchHypeTrainTriggerFilter =
  typeof TwitchHypeTrainTriggerFilterSchema.Type;
export function matchesTwitchHypeTrain(
  filter: TwitchHypeTrainTriggerFilter,
  fields: AutomationRuntimeFields,
): boolean {
  if (
    fields.providerType !== "channel.hype_train.progress" ||
    fields.hypeTrainTransition !== filter.event
  )
    return false;
  if (filter.event === "update") return true;
  if (typeof filter.min === "string" || typeof filter.max === "string")
    return false;
  const level = fields.event_level;
  if (typeof level !== "number") return false;
  return filter.min === undefined
    ? filter.max === undefined || level === filter.max
    : level >= filter.min && (filter.max === undefined || level <= filter.max);
}
export function twitchHypeTrainExample(
  phase: "begin" | "progress" | "end",
  transition: "update" | "level-up" = "update",
): Record<string, AutomationValue> {
  const level = transition === "level-up" ? 3 : 2;
  const fields: Record<string, AutomationValue> = {
    providerType: `channel.hype_train.${phase}`,
    event_level: level,
    id: "train-example",
    level,
    started_at: "2026-10-23T12:00:00Z",
    startedAt: "2026-10-23T12:00:00Z",
    trainType: "regular",
    isGoldenKappaTrain: false,
    isTreasureTrain: false,
    isSharedTrain: false,
    isInSharedChat: false,
    isSharedChatHost: false,
    "top.bits.total": 1500,
    "top.bits.user": "Viewer",
    "top.bits.userId": "23456",
    "top.bits.userName": "viewer",
    total: 3500,
    top_contributions: [
      {
        user_id: "23456",
        user_login: "viewer",
        user_name: "Viewer",
        type: "bits",
        total: 1500,
      },
    ],
    shared_train_participants: null,
  };
  if (phase !== "end")
    Object.assign(fields, {
      progress: 500,
      goal: 1000,
      percent: 50,
      percentDecimal: 0.5,
      duration: 300,
      expires_at: "2026-10-23T12:05:00Z",
      expiresAt: "2026-10-23T12:05:00Z",
    });
  if (phase === "end")
    Object.assign(fields, {
      ended_at: "2026-10-23T12:05:00Z",
      cooldown_ends_at: "2026-10-23T13:05:00Z",
    });
  if (phase === "begin")
    Object.assign(fields, { allTimeHighLevel: 5, allTimeHighTotal: 10000 });
  if (phase === "progress")
    Object.assign(fields, {
      hypeTrainTransition: transition,
      ...(transition === "level-up" ? { prevLevel: 2 } : {}),
    });
  return fields;
}
export const TwitchHypeTrainObservationStatusSchema = Schema.Struct({
  accountId: text(100),
  retainedCount: count,
  installationCount: count,
  limit: Schema.Literal(1024),
  generation: Schema.NullOr(text(512)),
});
export const TwitchHypeTrainObservationResetSchema = Schema.Struct({
  scope: Schema.Literals(["account", "all"]),
  expectedAccountId: text(100),
  expectedGeneration: Schema.NullOr(text(512)),
  confirmed: Schema.Literal(true),
});
export const twitchHypeTrainFieldLabels: Record<string, string> = {
  top_contributions: "Top contributors",
  shared_train_participants: "Train participants",
  hypeTrainTransition: "Observed transition",
  allTimeHighLevel: "Record level",
  allTimeHighTotal: "Record points",
  isGoldenKappaTrain: "Golden Kappa train",
  isTreasureTrain: "Treasure train",
  isSharedTrain: "Shared train",
  isInSharedChat: "In shared chat",
  isSharedChatHost: "Shared-chat host",
  percentDecimal: "Level fraction",
  percent: "Level percent",
  duration: "Scheduled seconds",
  expiresAt: "Expiry",
  startedAt: "Started",
  prevLevel: "Previous level",
  event_level: "Current level",
  "top.bits.userName": "Top Bits login",
  "top.bits.userId": "Top Bits ID",
  "top.bits.user": "Top Bits name",
  "top.bits.total": "Top Bits total",
  "top.subscription.userName": "Top sub login",
  "top.subscription.userId": "Top sub ID",
  "top.subscription.user": "Top sub name",
  "top.subscription.total": "Top sub points",
  "top.other.userName": "Top other login",
  "top.other.userId": "Top other ID",
  "top.other.user": "Top other name",
  "top.other.total": "Top other total",
};
