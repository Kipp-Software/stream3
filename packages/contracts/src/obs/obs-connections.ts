import * as Schema from "effect/Schema";

/** External targets have immutable IDs. Absence of a target means native production. */
export const maxObsConnections = 8;
export const ObsConnectionIdSchema = Schema.String.check(Schema.isUUID());
export const ObsConnectionAddressSchema = Schema.String.check(
  Schema.isMaxLength(2000),
  Schema.makeFilter((address) => {
    if (!/^wss?:\/\/[^/?#@\\\s]+(?:\/[^?#\\\s]*)?$/i.test(address))
      return false;
    try {
      const url = new URL(address);
      return Boolean(
        url.hostname && !url.username && !url.password && url.port !== "0",
      );
    } catch {
      return false;
    }
  }),
);
export const ObsConnectionDefinitionSchema = Schema.Struct({
  id: ObsConnectionIdSchema,
  name: Schema.String.check(
    Schema.isMaxLength(100),
    Schema.makeFilter((name) => name.trim().length > 0),
  ),
  address: ObsConnectionAddressSchema,
});
export const ObsConnectionDefinitionsSchema = Schema.Array(
  ObsConnectionDefinitionSchema,
).check(Schema.isMaxLength(maxObsConnections));
export type ObsConnectionDefinition = Schema.Schema.Type<
  typeof ObsConnectionDefinitionSchema
>;

export const ObsConnectionsSchema = Schema.Struct({
  /** No ID selects the built-in show. A missing saved target stays unavailable. */
  showSource: Schema.optional(ObsConnectionIdSchema),
  connections: Schema.Array(
    Schema.Struct({
      ...ObsConnectionDefinitionSchema.fields,
      connected: Schema.Boolean,
      error: Schema.NullOr(Schema.String),
    }),
  ).check(Schema.isMaxLength(maxObsConnections)),
});
