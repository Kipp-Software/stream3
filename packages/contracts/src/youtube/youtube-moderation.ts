import * as Schema from "effect/Schema";

/** Complete selection is required before any batch mutation; overflow is rejected. */
export const youtubeModerationBroadcastLimit = 16;
export const youtubeModerationIdentityByteLimit = 512;
/** Native identity bound, including discovery and acknowledgements, not an API maximum. */
export const YoutubeModerationIdentitySchema = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(youtubeModerationIdentityByteLimit),
  Schema.makeFilter(
    (value) =>
      (value
        .split("")
        .every(
          (character) =>
            character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127,
        ) &&
        new TextEncoder().encode(value).byteLength <=
          youtubeModerationIdentityByteLimit) ||
      `Use a YouTube identity up to ${youtubeModerationIdentityByteLimit} UTF-8 bytes without control characters.`,
  ),
);
export const youtubeModerationBroadcastSchema = (draft: boolean) =>
  Schema.Union([
    Schema.Struct({ type: Schema.Literal("selected") }),
    Schema.Struct({ type: Schema.Literal("all") }),
    Schema.Struct({
      type: Schema.Literal("broadcast"),
      broadcastId: draft
        ? Schema.String.check(
            Schema.isMaxLength(youtubeModerationIdentityByteLimit),
          )
        : YoutubeModerationIdentitySchema,
    }),
  ]);
export const YoutubeModerationBroadcastResultSchema = Schema.Struct({
  broadcast_id: YoutubeModerationIdentitySchema,
  chat_id: YoutubeModerationIdentitySchema,
  acknowledged: Schema.Boolean,
  details_available: Schema.Boolean,
  ban_id: Schema.optional(YoutubeModerationIdentitySchema),
});
