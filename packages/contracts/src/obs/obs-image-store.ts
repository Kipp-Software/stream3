import * as Schema from "effect/Schema";
export const obsImageStoreLimits = {
  maxImageBytes: 8388608,
  maxChunkBytes: 65536,
  maxFiles: 128,
  maxStoreBytes: 268435456,
  idleMs: 30000,
} as const;
const integer = (max: number) =>
  Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: max }),
  );
export const ObsImageDigestSchema = Schema.String.check(
  Schema.isPattern(/^[a-f0-9]{64}$/),
);
export const ObsImageTransferIdSchema = Schema.String.check(
  Schema.isPattern(
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
  ),
);
export const ObsImageFormatSchema = Schema.Literals([
  "png",
  "jpeg",
  "gif",
  "webp",
]);
const identity = {
  digest: ObsImageDigestSchema,
  format: ObsImageFormatSchema,
  size: integer(obsImageStoreLimits.maxImageBytes).check(
    Schema.isGreaterThan(0),
  ),
};
export const ObsImageIdentitySchema = Schema.Struct(identity);
export type ObsImageIdentity = typeof ObsImageIdentitySchema.Type;
export const ObsImageAssetSchema = Schema.Struct({
  ...identity,
  path: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(2000),
    Schema.makeFilter((value) => {
      for (let i = 0; i < value.length; i++)
        if (value.charCodeAt(i) < 32 || value.charCodeAt(i) === 127)
          return false;
      return true;
    }),
  ),
});
export type ObsImageAsset = typeof ObsImageAssetSchema.Type;
export const ObsImageTransferSchema = Schema.Struct({
  transferId: ObsImageTransferIdSchema,
  ...identity,
  received: integer(obsImageStoreLimits.maxImageBytes),
}).check(Schema.makeFilter((value) => value.received <= value.size));
export type ObsImageTransfer = typeof ObsImageTransferSchema.Type;
export const ObsImageImportIdentitySchema = Schema.Struct({
  transferId: ObsImageTransferIdSchema,
  ...identity,
});
export const ObsImageStoreErrorSchema = Schema.Struct({
  assetProtocol: Schema.Literal(1),
  success: Schema.Literal(false),
  error: Schema.Literals([
    "invalid",
    "busy",
    "conflict",
    "not-found",
    "quota",
    "expired",
    "io",
    "storage-layout",
    "closing",
    "unsupported",
  ]),
});
const ok = { assetProtocol: Schema.Literal(1), success: Schema.Literal(true) };
export const ObsImageStoreLimitsSchema = Schema.Struct({
  maxImageBytes: Schema.Literal(8388608),
  maxChunkBytes: Schema.Literal(65536),
  maxFiles: Schema.Literal(128),
  maxStoreBytes: Schema.Literal(268435456),
  idleMs: Schema.Literal(30000),
});
export const ObsImageStoreReplies = {
  imageStoreStatus: Schema.Union([
    ObsImageStoreErrorSchema,
    Schema.Struct({
      ...ok,
      fileCount: integer(128),
      totalBytes: integer(268435456),
      transfer: Schema.NullOr(ObsImageTransferSchema),
      limits: ObsImageStoreLimitsSchema,
    }),
  ]),
  imageStoreList: Schema.Union([
    ObsImageStoreErrorSchema,
    Schema.Struct({
      ...ok,
      assets: Schema.Array(ObsImageAssetSchema).check(Schema.isMaxLength(128)),
    }).check(
      Schema.makeFilter(
        (value) =>
          new Set(value.assets.map((asset) => asset.digest)).size ===
            value.assets.length &&
          value.assets.reduce((sum, asset) => sum + asset.size, 0) <= 268435456,
      ),
    ),
  ]),
  imageStoreBegin: Schema.Union([
    ObsImageStoreErrorSchema,
    Schema.Struct({
      ...ok,
      transfer: ObsImageTransferSchema,
      asset: Schema.Null,
    }),
    Schema.Struct({ ...ok, transfer: Schema.Null, asset: ObsImageAssetSchema }),
  ]),
  imageStoreChunk: Schema.Union([
    ObsImageStoreErrorSchema,
    Schema.Struct({ ...ok, transfer: ObsImageTransferSchema }),
  ]),
  imageStoreCommit: Schema.Union([
    ObsImageStoreErrorSchema,
    Schema.Struct({ ...ok, asset: ObsImageAssetSchema }),
  ]),
  imageStoreAbort: Schema.Union([
    ObsImageStoreErrorSchema,
    Schema.Struct({ ...ok, aborted: Schema.Boolean }),
  ]),
  imageStoreDelete: Schema.Union([
    ObsImageStoreErrorSchema,
    Schema.Struct({ ...ok, deleted: Schema.Boolean }),
  ]),
};
export type ObsImageStoreStatus = Extract<
  Schema.Schema.Type<typeof ObsImageStoreReplies.imageStoreStatus>,
  { success: true }
>;

const hostToken = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(200),
);
export const ObsManagedImagesSchema = Schema.Union([
  Schema.Struct({ status: Schema.Literal("disconnected") }),
  Schema.Struct({
    status: Schema.Literal("unavailable"),
    message: Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(1000),
    ),
  }),
  Schema.Struct({
    status: Schema.Literal("ready"),
    hostToken,
    assets: Schema.Array(ObsImageIdentitySchema).check(Schema.isMaxLength(128)),
    transfer: Schema.NullOr(ObsImageTransferSchema),
    limits: ObsImageStoreLimitsSchema,
  }),
]);
export type ObsManagedImages = typeof ObsManagedImagesSchema.Type;
export const ObsManagedImageDeleteSchema = Schema.Struct({
  hostToken,
  digest: ObsImageDigestSchema,
  confirmed: Schema.Literal(true),
});
export type ObsManagedImageDelete = typeof ObsManagedImageDeleteSchema.Type;
export const ObsManagedImageAbortSchema = Schema.Struct({
  hostToken,
  transferId: ObsImageTransferIdSchema,
});
export type ObsManagedImageAbort = typeof ObsManagedImageAbortSchema.Type;
