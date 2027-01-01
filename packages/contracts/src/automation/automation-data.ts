import { defineCatalog, catalogSchema } from "./automation-catalog-core";
import * as Schema from "effect/Schema";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
export const AutomationQuoteMetadataSchema = Schema.Struct({
  platform: Schema.Literals(["", "twitch", "youtube", "kick"]),
  userId: text(200),
  game: text(200),
  recordedAt: Schema.Number.check(
    Schema.isBetween({ minimum: 0, maximum: 253_402_214_400_000 }),
  ),
});
export type AutomationQuoteMetadata = Schema.Schema.Type<
  typeof AutomationQuoteMetadataSchema
>;
export const AutomationQuoteOperationSchemas = defineCatalog({
  add: Schema.Struct({
    type: Schema.Literal("add"),
    text: text(2000),
    author: text(200),
  }),
  show: Schema.Struct({ type: Schema.Literal("show"), id: text(100) }),
  get: Schema.Struct({ type: Schema.Literal("get"), id: text(100) }),
  random: Schema.Struct({ type: Schema.Literal("random") }),
  count: Schema.Struct({ type: Schema.Literal("count") }),
  search: Schema.Struct({
    type: Schema.Literal("search"),
    by: Schema.Literals(["text", "position", "id"]),
    query: text(500),
  }),
  remove: Schema.Struct({
    type: Schema.Literal("remove"),
    id: text(100),
    expectedRevision: Schema.optional(text(100)),
  }),
});
export const AutomationQuoteOperationSchema = catalogSchema(
  AutomationQuoteOperationSchemas,
);
export const AutomationQuoteSchema = Schema.Struct({
  id: Schema.Number,
  text: text(2000),
  author: text(200),
  metadata: Schema.optional(AutomationQuoteMetadataSchema),
  revision: Schema.Number,
  createdAt: Schema.Number,
});
export type AutomationQuoteOperation = Schema.Schema.Type<
  typeof AutomationQuoteOperationSchema
>;
export type AutomationQuote = Schema.Schema.Type<typeof AutomationQuoteSchema>;
