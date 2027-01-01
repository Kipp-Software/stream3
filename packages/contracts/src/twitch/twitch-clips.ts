import * as Schema from "effect/Schema";
import type {
  AutomationPlatformOperation,
  AutomationPlatformResult,
} from "../automation/automation-platform";
import { isAutomationValue } from "../automation/automation-value";
export type TwitchClipCreateOperation = Extract<
  AutomationPlatformOperation,
  { type: "clip-create" }
>;
export type TwitchClipDownloadOperation = Extract<
  AutomationPlatformOperation,
  { type: "clip-download-urls-get" }
>;
export const isTwitchClipCreateOperation = (
  op: AutomationPlatformOperation,
): op is TwitchClipCreateOperation => op.type === "clip-create";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
export const TwitchClipIdSchema = text(512).check(Schema.isMinLength(1));
export const TwitchClipTitleSchema = text(2000);
export const TwitchClipUrlSchema = text(2000).check(
  Schema.makeFilter((value) => {
    for (let i = 0; i < value.length; i++)
      if (value.charCodeAt(i) <= 32) return false;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  }),
);
export function resolveTwitchClipDuration(
  value: number | string | undefined,
): number {
  if (value === undefined) return 30;
  if (typeof value === "string" && !/^\d+(?:\.\d)?$/.test(value))
    throw new Error("Use 5–60 seconds with at most one decimal place.");
  const duration = Number(value);
  if (
    !Number.isFinite(duration) ||
    duration < 5 ||
    duration > 60 ||
    Math.round(duration * 10) / 10 !== duration
  )
    throw new Error("Use 5–60 seconds with at most one decimal place.");
  return duration;
}
export function twitchClipCreateError(operation: {
  title?: string;
  duration?: number | string;
}): string | undefined {
  if (operation.title !== undefined && operation.title.length > 2000)
    return "Use at most 2,000 characters for the clip title.";
  if (
    typeof operation.duration === "string" &&
    operation.duration.includes("{{")
  )
    return;
  try {
    resolveTwitchClipDuration(operation.duration);
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid clip duration.";
  }
}
export function twitchClipIdsError(ids: readonly string[]): string | undefined {
  if (ids.length < 1 || ids.length > 10) return "Choose 1–10 clip IDs.";
  for (const id of ids)
    if (!id.includes("{{") && !Schema.is(TwitchClipIdSchema)(id))
      return "Enter a clip ID of at most 512 characters.";
  const literals = ids.filter((id) => !id.includes("{{"));
  if (new Set(literals).size !== literals.length) return "Use unique clip IDs.";
}
export const TwitchClipDurationSchema = Schema.Number.check(
  Schema.makeFilter((value) => {
    try {
      return resolveTwitchClipDuration(value) === value;
    } catch {
      return false;
    }
  }),
);
export const TwitchClipCreatePlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-clip-create"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  has_delay: Schema.Boolean,
  title: TwitchClipTitleSchema,
  duration: TwitchClipDurationSchema,
});
export type TwitchClipCreatePlan = typeof TwitchClipCreatePlanSchema.Type;
export const TwitchClipCreateAckSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({ id: TwitchClipIdSchema, edit_url: TwitchClipUrlSchema }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});
export const TwitchClipConfirmationSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: TwitchClipIdSchema,
      broadcaster_id: TwitchClipIdSchema,
      url: TwitchClipUrlSchema,
      created_at: text(100).check(Schema.isMinLength(1)),
    }),
  ).check(Schema.isMaxLength(1)),
});
export const TwitchClipDownloadResponseSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      clip_id: TwitchClipIdSchema,
      landscape_download_url: Schema.NullOr(TwitchClipUrlSchema),
      portrait_download_url: Schema.NullOr(TwitchClipUrlSchema),
    }),
  ).check(Schema.isMaxLength(10)),
});
const ack = {
  status: Schema.Literal("accepted"),
  clip_id: TwitchClipIdSchema,
  clip_edit_url: TwitchClipUrlSchema,
  clip_url: TwitchClipUrlSchema,
  createClipId: TwitchClipIdSchema,
};
const unavailable = {
  clip_availability: Schema.Literal("unconfirmed"),
  confirmation_reason: Schema.Literals([
    "response-incomplete",
    "not-yet-available",
    "lookup-unavailable",
  ]),
  createClipSuccess: Schema.optional(Schema.Never),
  createClipCreatedAt: Schema.optional(Schema.Never),
  createClipUrl: Schema.optional(Schema.Never),
};
export const TwitchClipCreateResultSchema = Schema.Union([
  Schema.Struct({
    ...ack,
    clip_availability: Schema.Literal("available"),
    createClipSuccess: Schema.Literal(true),
    createClipCreatedAt: text(100).check(Schema.isMinLength(1)),
    createClipUrl: TwitchClipUrlSchema,
    confirmation_reason: Schema.optional(Schema.Never),
  }),
  Schema.Struct({ ...ack, ...unavailable }),
  Schema.Struct({
    status: Schema.Literal("accepted"),
    ...unavailable,
    confirmation_reason: Schema.Literal("response-incomplete"),
    clip_id: Schema.optional(Schema.Never),
    clip_edit_url: Schema.optional(Schema.Never),
    clip_url: Schema.optional(Schema.Never),
    createClipId: Schema.optional(Schema.Never),
  }),
]).check(
  Schema.makeFilter(
    (value) =>
      value.clip_id === undefined || value.clip_id === value.createClipId,
  ),
);
export type TwitchClipCreateResult = typeof TwitchClipCreateResultSchema.Type;
export const twitchClipCreateResultCapacity: AutomationPlatformResult = {
  status: "accepted",
  clip_availability: "unconfirmed",
  confirmation_reason: "not-yet-available",
  clip_id: "\0".repeat(512),
  clip_edit_url: "\0".repeat(2000),
  clip_url: "\0".repeat(2000),
  createClipId: "\0".repeat(512),
  createClipSuccess: false,
  createClipCreatedAt: "\0".repeat(100),
  createClipUrl: "\0".repeat(2000),
};
export const twitchClipCreateResultFields = Object.keys(
  twitchClipCreateResultCapacity,
);
export const twitchClipCreateExample = {
  status: "accepted",
  clip_availability: "available",
  clip_id: "clip-example",
  clip_edit_url: "https://clips.twitch.tv/clip-example/edit",
  clip_url: "https://clips.twitch.tv/clip-example",
  createClipId: "clip-example",
  createClipSuccess: true,
  createClipCreatedAt: "2026-10-24T12:00:00.000Z",
  createClipUrl: "https://clips.twitch.tv/clip-example",
} satisfies TwitchClipCreateResult;
export const twitchClipUnconfirmedExample = {
  status: "accepted",
  clip_availability: "unconfirmed",
  confirmation_reason: "response-incomplete",
} satisfies TwitchClipCreateResult;
export const TwitchClipDownloadResultSchema = Schema.Struct({
  clips: Schema.Array(
    Schema.Struct({
      clipId: TwitchClipIdSchema,
      landscapeUrl: Schema.NullOr(TwitchClipUrlSchema),
      portraitUrl: Schema.NullOr(TwitchClipUrlSchema),
    }),
  ).check(Schema.isMaxLength(10), Schema.makeFilter(isAutomationValue)),
  missingClipIds: Schema.Array(TwitchClipIdSchema).check(
    Schema.isMaxLength(10),
  ),
}).check(
  Schema.makeFilter((value) => {
    const ids = [
      ...value.clips.map((clip) => clip.clipId),
      ...value.missingClipIds,
    ];
    return (
      ids.length >= 1 && ids.length <= 10 && new Set(ids).size === ids.length
    );
  }),
);
export type TwitchClipDownloadResult =
  typeof TwitchClipDownloadResultSchema.Type;
// The complete clips collection is separately constrained to 65,536 encoded bytes.
// This synthetic value occupies exactly that budget while obeying runtime value bounds.
export const twitchClipDownloadResultCapacity: AutomationPlatformResult = {
  clips: ["\0".repeat(10000), "\0".repeat(920), "xxxxxx"],
  missingClipIds: Array.from({ length: 10 }, () => "\0".repeat(512)),
};
export const twitchClipDownloadResultFields = ["clips", "missingClipIds"];
export const twitchClipDownloadExample = {
  clips: [
    {
      clipId: "clip-example",
      landscapeUrl: "https://production.assets.clips.twitchcdn.net/example.mp4",
      portraitUrl: null,
    },
  ],
  missingClipIds: [],
} satisfies TwitchClipDownloadResult;
