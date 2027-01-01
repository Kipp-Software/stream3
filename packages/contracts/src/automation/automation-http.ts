import * as Schema from "effect/Schema";

const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const entries = (max: number, length: number) =>
  Schema.Record(text(100), text(length)).check(
    Schema.makeFilter(
      (value) =>
        Object.keys(value).length <= max || `Use at most ${max} entries`,
    ),
  );
/** Explicit bounded projections keep unselected network payloads out of durable run history. */
export const AutomationHttpRequestSchema = Schema.Struct({
  url: text(2000).check(Schema.isMinLength(1)),
  method: Schema.Literals(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  headers: Schema.optional(entries(16, 2000)),
  body: Schema.optional(text(65536)),
  select: entries(32, 200),
});
export const AutomationHttpRequestDraftSchema = Schema.Struct({
  ...AutomationHttpRequestSchema.fields,
  url: text(2000),
});
export type AutomationHttpRequest = Schema.Schema.Type<
  typeof AutomationHttpRequestSchema
>;
