import * as Schema from "effect/Schema";
import type { AutomationRuntimeFields } from "../automation/automation-value";
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const broadcaster = {
  broadcaster_user_id: text(512),
  broadcaster_user_login: text(100),
  broadcaster_user_name: text(200),
};
const cheer = {
  ...broadcaster,
  message: Schema.String.check(Schema.isMaxLength(2000)),
  bits: count.check(Schema.isGreaterThan(0)),
};
export const TwitchCheerWireSchema = Schema.Union([
  Schema.Struct({
    ...cheer,
    is_anonymous: Schema.Literal(true),
    user_id: Schema.Null,
    user_login: Schema.Null,
    user_name: Schema.Null,
  }),
  Schema.Struct({
    ...cheer,
    is_anonymous: Schema.Literal(false),
    user_id: text(512),
    user_login: text(100),
    user_name: text(120),
  }),
]);
export const TwitchIncomingRaidWireSchema = Schema.Struct({
  from_broadcaster_user_id: text(512),
  from_broadcaster_user_login: text(100),
  from_broadcaster_user_name: text(120),
  to_broadcaster_user_id: text(512),
  to_broadcaster_user_login: text(100),
  to_broadcaster_user_name: text(200),
  viewers: count,
});
export const twitchCheerRaidTypes = ["channel.cheer", "channel.raid"] as const;
export type TwitchCheerRaidType = (typeof twitchCheerRaidTypes)[number];
export const twitchCheerRaidFilterSchema = (draft: boolean) =>
  Schema.Struct({
    kind: Schema.Literals(["cheer", "raid"]),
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
      (v) =>
        draft ||
        v.min === undefined ||
        v.max === undefined ||
        Number(v.min) <= Number(v.max) ||
        "Minimum must not exceed maximum.",
    ),
  );
export const TwitchCheerRaidTriggerFilterSchema =
  twitchCheerRaidFilterSchema(false);
export type TwitchCheerRaidTriggerFilter =
  typeof TwitchCheerRaidTriggerFilterSchema.Type;
export function matchesTwitchCheerRaid(
  filter: TwitchCheerRaidTriggerFilter,
  fields: AutomationRuntimeFields,
) {
  const value = filter.kind === "cheer" ? fields.bits : fields.viewers;
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    typeof filter.min === "string" ||
    typeof filter.max === "string"
  )
    return false;
  if (filter.min === undefined)
    return filter.max === undefined || value === filter.max;
  return (
    value >= filter.min && (filter.max === undefined || value <= filter.max)
  );
}
export function twitchCheerRaidExample(
  kind: "cheer" | "raid",
  anonymous = false,
): AutomationRuntimeFields {
  return kind === "cheer"
    ? {
        providerType: "channel.cheer",
        channel_id: "123",
        user_id: anonymous ? "" : "456",
        name: anonymous ? "Anonymous" : "Viewer",
        anonymous,
        message: "Cheer100 Great stream!",
        bits: 100,
        quantity: 100,
        unit: "bits",
        ...(anonymous ? {} : { user_login: "viewer" }),
      }
    : {
        providerType: "channel.raid",
        channel_id: "123",
        user_id: "456",
        name: "Raider",
        viewers: 42,
        quantity: 42,
        unit: "viewers",
        from_broadcaster_user_login: "raider",
      };
}
export const twitchCheerRaidFieldLabels: Record<string, string> = {
  bits: "Bits",
  viewers: "Raid viewers",
  anonymous: "Anonymous",
  user_login: "User login",
  from_broadcaster_user_login: "Raider login",
};
