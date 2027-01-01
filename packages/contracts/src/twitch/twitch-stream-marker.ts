import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
export type TwitchStreamMarkerOperation = Extract<
  AutomationPlatformOperation,
  { type: "stream-marker-create" }
>;
export const isTwitchStreamMarkerOperation = (
  op: AutomationPlatformOperation,
): op is TwitchStreamMarkerOperation => op.type === "stream-marker-create";
export function twitchStreamMarkerDescriptionError(
  value: string,
): string | undefined {
  return Array.from(value).length > 140
    ? "Use at most 140 Unicode characters for the marker description."
    : undefined;
}
export const TwitchStreamMarkerDescriptionSchema = Schema.String.check(
  Schema.makeFilter(twitchStreamMarkerDescriptionError),
);
export const TwitchStreamMarkerPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-stream-marker"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  description: TwitchStreamMarkerDescriptionSchema,
});
export type TwitchStreamMarkerPlan = typeof TwitchStreamMarkerPlanSchema.Type;
export const TwitchStreamMarkerResultSchema = Schema.Union([
  Schema.Struct({
    streamMarkerSuccess: Schema.Literal(true),
    streamMarkerCreatedAt: Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(100),
    ),
    streamMarkerDescription: TwitchStreamMarkerDescriptionSchema,
    streamMarkerId: Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(512),
    ),
    streamMarkerPosition: Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    ),
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(true),
  }),
  Schema.Struct({
    streamMarkerSuccess: Schema.Literal(true),
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(false),
  }),
]);
export type TwitchStreamMarkerResult =
  typeof TwitchStreamMarkerResultSchema.Type;
export const twitchStreamMarkerResultCapacity = {
  streamMarkerSuccess: false,
  streamMarkerCreatedAt: "\0".repeat(100),
  streamMarkerDescription: "\0".repeat(280),
  streamMarkerId: "\0".repeat(512),
  streamMarkerPosition: Number.MAX_SAFE_INTEGER,
  acknowledged: false,
  details_available: false,
};
export const twitchStreamMarkerExample = {
  streamMarkerSuccess: true,
  streamMarkerCreatedAt: "2026-10-23T12:00:00.123456789Z",
  streamMarkerDescription: "A moment to revisit",
  streamMarkerId: "marker-example",
  streamMarkerPosition: 42,
  acknowledged: true,
  details_available: true,
} as const;
export const twitchStreamMarkerResultFields = Object.keys(
  twitchStreamMarkerResultCapacity,
);
