import * as Schema from "effect/Schema";
import { parseWholeDecimal } from "../infrastructure/whole-decimal";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
export const KickRewardIdSchema = Schema.String.check(
  Schema.isPattern(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i),
);
const positive = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
);
const text = Schema.String.check(Schema.isMaxLength(2000));
export const KickRewardSettingsSchema = Schema.Struct({
  title: Schema.optional(text),
  prompt: Schema.optional(text),
  cost: Schema.optional(Schema.Union([Schema.Number, text])),
  backgroundColor: Schema.optional(text),
  enabled: Schema.optional(Schema.Boolean),
  paused: Schema.optional(Schema.Boolean),
  userInputRequired: Schema.optional(Schema.Boolean),
  skipRequestQueue: Schema.optional(Schema.Boolean),
});
export type KickRewardSettings = typeof KickRewardSettingsSchema.Type;
export type KickRewardOperation = Extract<
  AutomationPlatformOperation,
  {
    type:
      | "reward-create"
      | "reward-update"
      | "reward-configure"
      | "reward-get-info";
  }
> & { provider: "kick" };
export const isKickRewardOperation = (
  op: AutomationPlatformOperation,
): op is KickRewardOperation =>
  op.provider === "kick" &&
  (op.type === "reward-create" ||
    op.type === "reward-update" ||
    op.type === "reward-configure" ||
    op.type === "reward-get-info");
const templated = (value: unknown) =>
  typeof value === "string" && value.includes("{{");
export function kickRewardSettingsError(
  settings: KickRewardSettings,
  resolved = false,
): string | undefined {
  if (!Object.values(settings).some((value) => value !== undefined))
    return "Choose at least one reward setting to change.";
  if (
    settings.title !== undefined &&
    (resolved || !templated(settings.title)) &&
    (!settings.title.trim() || Array.from(settings.title).length > 50)
  )
    return "Kick reward titles require 1–50 Unicode characters.";
  if (
    settings.prompt !== undefined &&
    (resolved || !templated(settings.prompt)) &&
    Array.from(settings.prompt).length > 200
  )
    return "Kick reward descriptions allow up to 200 Unicode characters.";
  if (settings.cost !== undefined && (resolved || !templated(settings.cost))) {
    try {
      if (
        !Schema.is(positive)(
          parseWholeDecimal(settings.cost, "Kick reward cost"),
        )
      )
        throw Error();
    } catch {
      return "Kick reward cost must be a positive safe whole number.";
    }
  }
  if (
    settings.backgroundColor !== undefined &&
    (resolved || !templated(settings.backgroundColor)) &&
    !/^#[0-9a-fA-F]{6}$/.test(settings.backgroundColor)
  )
    return "Enter a six-digit hex reward color, such as #00e701.";
}
export function kickRewardOperationError(
  op: KickRewardOperation,
  resolved = false,
): string | undefined {
  if (
    op.type !== "reward-create" &&
    (resolved || !templated(op.rewardId)) &&
    !Schema.is(KickRewardIdSchema)(op.rewardId)
  )
    return "Enter an exact Kick reward ULID or template.";
  if (op.type === "reward-get-info") return;
  return kickRewardSettingsError(
    op.type === "reward-configure" ? op.settings : op,
    resolved,
  );
}
/** Only documented profile fields. Kick does not report ownership on this endpoint. */
export const KickRewardProfileSchema = Schema.Struct({
  reward_id: KickRewardIdSchema,
  title: Schema.String.check(
    Schema.isMinLength(1),
    Schema.makeFilter((value) => Array.from(value).length <= 50),
  ),
  cost: positive,
  prompt: Schema.String.check(
    Schema.makeFilter((value) => Array.from(value).length <= 200),
  ),
  background_color: Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/)),
  enabled: Schema.Boolean,
  paused: Schema.Boolean,
  user_input_required: Schema.Boolean,
  skip_request_queue: Schema.Boolean,
});
export type KickRewardProfile = typeof KickRewardProfileSchema.Type;
export const KickRewardWriteResultSchema = Schema.Union([
  Schema.Struct({
    ...KickRewardProfileSchema.fields,
    confirmed: Schema.Literal(true),
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(true),
  }),
  Schema.Struct({
    confirmed: Schema.Literal(true),
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(false),
    reward_id: Schema.optional(KickRewardIdSchema),
  }),
]);
export const kickRewardExample: KickRewardProfile = {
  reward_id: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
  title: "Song request",
  cost: 500,
  prompt: "Choose a song for the next break.",
  background_color: "#00e701",
  enabled: true,
  paused: false,
  user_input_required: true,
  skip_request_queue: false,
};
export function kickRewardPreview(op: KickRewardOperation) {
  const profile = {
    ...kickRewardExample,
    ...(op.type === "reward-create" ||
    op.rewardId.includes("{{") ||
    !Schema.is(KickRewardIdSchema)(op.rewardId)
      ? {}
      : { reward_id: op.rewardId }),
  };
  return op.type === "reward-get-info"
    ? profile
    : {
        ...profile,
        confirmed: true,
        acknowledged: true,
        details_available: true,
      };
}
export function kickRewardCapacity(op: KickRewardOperation) {
  const profile = {
    ...kickRewardExample,
    title: "\0".repeat(100),
    prompt: "\0".repeat(400),
    cost: Number.MAX_SAFE_INTEGER,
  };
  return op.type === "reward-get-info"
    ? profile
    : {
        ...profile,
        confirmed: true,
        acknowledged: true,
        details_available: true,
      };
}
