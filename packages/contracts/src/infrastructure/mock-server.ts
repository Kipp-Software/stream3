import * as Schema from "effect/Schema";

/** Non-secret form defaults for the isolated desktop. Never taken from a URL. */
export const mockIntegrationDefaults = {
  streamElementsRoom: "000000000000000000001001",
  discordName: "Lab Discord",
} as const;

/** Validate the explicit local integration sandbox without reading process state. */
export function parseMockServer(value: string | undefined): URL | undefined {
  if (!value) return undefined;
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("STREAM3_MOCK_URL must be an HTTP loopback origin");
  return url;
}
const label = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(256),
);
const count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** Project only the fields the developer inspector needs. Never forward
 * raw event payloads or provider request data to the renderer. */
export const mockReceiptsSchema = Schema.Struct({
  receipts: Schema.Array(
    Schema.Struct({
      id: label,
      at: count,
      source: label,
      event: label,
      label,
      accepted: Schema.Boolean,
      duplicate: Schema.Boolean,
      matched: count,
      runs: Schema.Array(label).check(Schema.isMaxLength(1024)),
    }),
  ).check(Schema.isMaxLength(256)),
});
export type MockReceipt = Schema.Schema.Type<
  typeof mockReceiptsSchema
>["receipts"][number];
