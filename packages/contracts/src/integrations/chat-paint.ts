import * as Schema from "effect/Schema";
const color = Schema.String.check(Schema.isPattern(/^#[a-f0-9]{8}$/iu));
const stops = Schema.Array(
  Schema.Struct({
    at: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
    color,
  }),
).check(Schema.isBetweenLength(2, 8));
const opacity = Schema.Number.check(
  Schema.isBetween({ minimum: 0, maximum: 1 }),
);
const layer = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("color"), opacity, color }),
  Schema.Struct({
    kind: Schema.Literal("linear"),
    opacity,
    angle: Schema.Int,
    repeating: Schema.Boolean,
    stops,
  }),
  Schema.Struct({
    kind: Schema.Literal("radial"),
    opacity,
    shape: Schema.Literals(["circle", "ellipse"]),
    repeating: Schema.Boolean,
    stops,
  }),
  Schema.Struct({
    kind: Schema.Literal("image"),
    opacity,
    image: Schema.String.check(
      Schema.isPattern(/^\/chat-assets\/[a-f0-9]{64}$/),
    ),
    animated: Schema.Boolean,
  }),
]);
/** Normalized presentation data only. No provider CSS, remote URLs or viewer identities. */
export const ChatNamePaintSchema = Schema.Struct({
  provider: Schema.Literal("7tv"),
  id: Schema.String.check(Schema.isBetweenLength(1, 100)),
  name: Schema.String.check(Schema.isBetweenLength(1, 100)),
  layers: Schema.Array(layer).check(Schema.isBetweenLength(1, 4)),
  shadows: Schema.Array(
    Schema.Struct({
      color,
      blur: Schema.Number,
      offsetX: Schema.Number,
      offsetY: Schema.Number,
    }),
  ).check(Schema.isMaxLength(3)),
});
export type ChatNamePaint = typeof ChatNamePaintSchema.Type;
