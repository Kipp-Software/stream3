import * as Schema from "effect/Schema";
import {
  communityAppLimits,
  CommunityAppManifestSchema,
  CompiledCommunityAppSchema,
} from "./apps";

const text = (maximum: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maximum));
export const CommunityAppRequestIdSchema = text(100);
export const CommunityAppRevisionSchema = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(1),
  Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
);
const metadata = CommunityAppManifestSchema.fields.metadata.fields;
export const CommunityAppPluginRevisionsSchema = Schema.Record(
  metadata.id,
  Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(0),
    Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
  ),
).check(
  Schema.makeFilter(
    (values) =>
      Object.keys(values).length <= communityAppLimits.plugins ||
      "A package owns one component catalog",
  ),
);
const InstalledCommunityPluginSchema = Schema.Struct({
  id: metadata.id,
  status: Schema.Literal("installed"),
  revision: CommunityAppRevisionSchema,
});
const PendingCommunityPluginSchema = Schema.Struct({
  id: metadata.id,
  status: Schema.Literal("pending"),
  revision: Schema.Null,
});
export const CommunityAppPluginInstallationSchema = Schema.Union([
  PendingCommunityPluginSchema,
  InstalledCommunityPluginSchema,
]);
const fields = {
  requestId: CommunityAppRequestIdSchema,
  installationId: CommunityAppRequestIdSchema,
  revision: CommunityAppRevisionSchema,
  appId: metadata.id,
  name: metadata.name,
  version: metadata.version,
  upgradePlanId: Schema.optional(CommunityAppRequestIdSchema),
  operation: Schema.Literals(["install", "update", "remove"]),
  digest: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
  actionIds: Schema.Array(text(100)).check(
    Schema.isMaxLength(communityAppLimits.actions),
    Schema.makeFilter(
      (ids) =>
        new Set(ids).size === ids.length ||
        "Installed action IDs must be unique",
    ),
  ),
};
export const CommunityAppInstallationSchema = Schema.Union([
  Schema.Struct({
    ...fields,
    status: Schema.Literal("pending"),
    plugins: Schema.Array(CommunityAppPluginInstallationSchema).check(
      Schema.isMaxLength(communityAppLimits.plugins),
    ),
    error: Schema.NullOr(text(1000)),
  }),
  Schema.Struct({
    ...fields,
    status: Schema.Literal("removed"),
    operation: Schema.Literal("remove"),
    plugins: Schema.Tuple([]),
    error: Schema.Null,
  }),
  Schema.Struct({
    ...fields,
    status: Schema.Literal("complete"),
    operation: Schema.Literals(["install", "update"]),
    plugins: Schema.Array(InstalledCommunityPluginSchema).check(
      Schema.isMaxLength(communityAppLimits.plugins),
    ),
    error: Schema.Null,
  }),
]).check(
  Schema.makeFilter(
    (value) =>
      new Set(value.plugins.map((plugin) => plugin.id)).size ===
        value.plugins.length || "Installed plugin IDs must be unique",
  ),
);
export type CommunityAppInstallation = Schema.Schema.Type<
  typeof CommunityAppInstallationSchema
>;

export const CommunityPermissionsSchema = Schema.Array(text(8192)).check(
  Schema.isMaxLength(4096),
);
export const CommunitySummarySchema = Schema.Struct({
  updates: CommunityAppManifestSchema.fields.updates,
  previousVersion: Schema.optional(Schema.String),
  metadata: Schema.optional(CommunityAppManifestSchema.fields.metadata),
  settingsVersion: Schema.optional(Schema.Int),
  installation: CommunityAppInstallationSchema,
  permissions: CommunityPermissionsSchema,
  samples: CompiledCommunityAppSchema.fields.samples,
  readme: Schema.optional(Schema.String),
  templates: Schema.Array(Schema.Struct({ id: text(100), name: text(200) })),
  assets: Schema.Array(
    Schema.Struct({ path: text(240), mime: text(120), bytes: Schema.Int }),
  ),
  companion: CommunityAppManifestSchema.fields.companion,
});
export const CommunityAppUpdateSchema = Schema.Struct({
  requestId: CommunityAppRequestIdSchema,
  expectedRevision: CommunityAppRevisionSchema,
  app: CompiledCommunityAppSchema,
  expectedPluginRevisions: CommunityAppPluginRevisionsSchema,
  approvedPermissions: Schema.optional(CommunityPermissionsSchema),
});
export const CommunityUpgradePlanInputSchema = Schema.Struct({
  planId: CommunityAppRequestIdSchema,
  expectedRevision: Schema.optional(CommunityAppRevisionSchema),
  updates: Schema.Array(CommunityAppUpdateSchema).check(
    Schema.isMinLength(2),
    Schema.isMaxLength(8),
  ),
});
export const CommunityUpgradePlanSchema = Schema.Struct({
  planId: CommunityAppRequestIdSchema,
  revision: CommunityAppRevisionSchema,
  status: Schema.Literals(["pending", "complete"]),
  installations: Schema.Array(CommunityAppInstallationSchema).check(
    Schema.isMinLength(2),
    Schema.isMaxLength(8),
  ),
});
export type CommunityUpgradePlan = typeof CommunityUpgradePlanSchema.Type;

export function communityGrantName(installationId: string) {
  return "Plugin companion · " + installationId;
}
