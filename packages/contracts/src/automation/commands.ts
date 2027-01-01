import { catalogSchema } from "./automation-catalog-core";
import * as Schema from "effect/Schema";

/** Payload variants carry exactly the fields their operation requires. */
const name = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(200),
);
export const PhoneBroadcastReview = Schema.String.check(
  Schema.isPattern(/^[a-f0-9]{64}$/),
);
export const CommandIdentity = {
  id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  issuedAt: Schema.Number.check(Schema.isFinite()),
};
const automationOperationSchemas = <
  M extends Schema.Struct<Schema.Struct.Fields>,
>(
  name: Schema.String,
  volume: Schema.Number,
  mute: M,
) =>
  ({
    scene: Schema.Struct({ type: Schema.Literal("scene"), name }),
    mute,
    volume: Schema.Struct({
      type: Schema.Literal("volume"),
      name,
      value: volume,
    }),
    record: Schema.Struct({
      type: Schema.Literal("record"),
      value: Schema.Boolean,
    }),
  }) as const;
const remoteOperationSchemas = (name: Schema.String, volume: Schema.Number) =>
  [
    ...Object.values(
      automationOperationSchemas(
        name,
        volume,
        Schema.Struct({
          type: Schema.Literal("mute"),
          name,
          value: Schema.Boolean,
        }),
      ),
    ),
    Schema.Struct({
      type: Schema.Literal("stream"),
      value: Schema.Boolean,
      expectedBroadcast: Schema.optional(PhoneBroadcastReview),
      expectedStream: Schema.optional(
        Schema.Struct({
          sessionId: Schema.NullOr(name),
          observationId: Schema.optional(name),
        }),
      ),
    }),
    Schema.Struct({
      type: Schema.Literal("alert"),
      name: Schema.optional(Schema.String),
      alertType: Schema.optional(
        Schema.Literals(["follow", "subscription", "tip"]),
      ),
    }),
  ] as const;
const automationMute = (name: Schema.String) =>
  Schema.Struct({
    type: Schema.Literal("mute"),
    name,
    value: Schema.Union([Schema.Boolean, Schema.Literal("toggle")]),
    scene: Schema.optional(name),
  });
export const AutomationRemoteOperationSchemas = automationOperationSchemas(
  name,
  Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
  automationMute(name),
);
export const AutomationRemoteOperationSchema = catalogSchema(
  AutomationRemoteOperationSchemas,
);
export const AutomationRemoteOperationDraftSchemas = automationOperationSchemas(
  Schema.String.check(Schema.isMaxLength(200)),
  Schema.Number.check(
    Schema.isFinite(),
    Schema.isBetween({ minimum: -100, maximum: 100 }),
  ),
  automationMute(Schema.String.check(Schema.isMaxLength(200))),
);
export const AutomationRemoteOperationDraftSchema = catalogSchema(
  AutomationRemoteOperationDraftSchemas,
);
const remoteOperations = remoteOperationSchemas(
  name,
  Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
);
export const RemoteOperationDraftSchema = Schema.Union(
  remoteOperationSchemas(
    Schema.String.check(Schema.isMaxLength(200)),
    Schema.Number.check(
      Schema.isFinite(),
      Schema.isBetween({ minimum: -100, maximum: 100 }),
    ),
  ),
);
export const RemoteOperationSchema = Schema.Union(remoteOperations);
const identified = <F extends Schema.Struct.Fields>(
  operation: Schema.Struct<F>,
) => Schema.Struct({ ...CommandIdentity, ...operation.fields });
/** Mapping preserves each member's field modifiers, including optional fields on native clients. */
export function identifiedUnion<
  const S extends readonly Schema.Struct<Schema.Struct.Fields>[],
>(schemas: S) {
  return Schema.Union(
    schemas.map(identified) as {
      [K in keyof S]: S[K] extends Schema.Struct<infer F>
        ? ReturnType<typeof identified<F>>
        : never;
    },
  );
}
export const RemoteCommandSchema = identifiedUnion(remoteOperations);
export type RemoteOperation = Schema.Schema.Type<typeof RemoteOperationSchema>;
export type RemoteCommand = Schema.Schema.Type<typeof RemoteCommandSchema>;
export type ObsOperation = Exclude<RemoteOperation, { type: "alert" }>;

/** A new union member must be handled deliberately by every exhaustive consumer. */
export function unreachable(value: never): never {
  throw new Error(`Unhandled domain variant: ${JSON.stringify(value)}`);
}
