import * as Schema from "effect/Schema";
import { AssetSchema } from "../editor/assets";
import { OverlaySchema } from "../editor/overlay";

const identity = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(160),
);
const revision = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
/** A live activation is independent of a document's editable revision. */
export const PublicationActivationSchema = Schema.Struct({
  operationId: identity,
  overlayId: identity,
  expectedGeneration: revision,
  // Only explicit user retry advances this; transport retries retain it.
  preparationAttempt: Schema.optional(revision),
  // A corrected snapshot must name the exact safe/released operation it replaces.
  replacesOperationId: Schema.optional(identity),
  publication: Schema.NullOr(
    Schema.Struct({
      overlay: OverlaySchema,
      revision,
      version: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
      token: identity,
      assets: Schema.Array(AssetSchema).check(Schema.isMaxLength(1024)),
    }),
  ),
});
export type PublicationActivation = Schema.Schema.Type<
  typeof PublicationActivationSchema
>;
export const PublicationReceiptSchema = Schema.Struct({
  operationId: identity,
  overlayId: identity,
  generation: revision,
  contentHash: Schema.String,
  activatedAt: Schema.Number,
});
export type PublicationReceipt = Schema.Schema.Type<
  typeof PublicationReceiptSchema
>;
const deployment = {
  operationId: identity,
  version: Schema.NullOr(revision),
};
export const PublicationDeploymentSchema = Schema.Union([
  Schema.Struct({ status: Schema.Literal("none") }),
  Schema.Struct({
    status: Schema.Literals(["pending", "released"]),
    ...deployment,
  }),
  Schema.Struct({
    status: Schema.Literal("active"),
    ...deployment,
    generation: revision,
  }),
  Schema.Struct({
    status: Schema.Literals(["failed", "rejected"]),
    ...deployment,
    error: Schema.String,
  }),
]);
export type PublicationDeployment = Schema.Schema.Type<
  typeof PublicationDeploymentSchema
>;
export const publicationLimits = {
  manifestBytes: 32 * 1024 * 1024,
  assetBytes: 20 * 1024 * 1024,
  overlays: 8192,
} as const;
