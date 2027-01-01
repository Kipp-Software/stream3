import * as Schema from "effect/Schema";
export const TwitchViewerCountResultSchema = Schema.Struct({
  viewerCount: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  ),
});
export type TwitchViewerCountResult = typeof TwitchViewerCountResultSchema.Type;
export const twitchViewerCountResultFields = Object.keys(
  TwitchViewerCountResultSchema.fields,
);
export const twitchViewerCountResultCapacity = {
  viewerCount: Number.MAX_SAFE_INTEGER,
};
export const twitchViewerCountExample = { viewerCount: 125 };

export const TwitchViewerStreamSchema = Schema.Struct({
  user_id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
  type: Schema.Literal("live"),
  viewer_count: TwitchViewerCountResultSchema.fields.viewerCount,
});
export const TwitchViewerStreamsSchema = Schema.Struct({
  data: Schema.Array(TwitchViewerStreamSchema).check(Schema.isMaxLength(1)),
});

export const TwitchViewerPollingStreamSchema = Schema.Struct({
  ...TwitchViewerStreamSchema.fields,
  id: Schema.optional(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
  ),
  title: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))),
  game_name: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))),
});
export const TwitchViewerPollingStreamsSchema = Schema.Struct({
  data: Schema.Array(TwitchViewerPollingStreamSchema).check(
    Schema.isMaxLength(1),
  ),
});
