import * as Schema from "effect/Schema";

export const nativeCompanionLimit = 8 * 1024 * 1024;
export const managedCompanionHours = 8;
export const managedCompanionRetries = 3;
export const CompanionPlatformSchema = Schema.Literals([
  "darwin-arm64",
  "win32-x64",
  "linux-x64",
]);
export const ArtifactDigestSchema = Schema.String.check(
  Schema.isPattern(/^[a-f0-9]{64}$/u),
);
const common = {
  version: Schema.String.check(
    Schema.isMaxLength(80),
    Schema.isPattern(
      /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u,
    ),
  ),
  sha256: ArtifactDigestSchema,
  capabilities: Schema.Array(
    Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(120),
      Schema.isPattern(/^[^\p{C}]+$/u),
    ),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(12)),
  health: Schema.Literal("companion.status"),
};
export const ManagedCompanionSchema = Schema.Union([
  Schema.Struct({
    ...common,
    runtime: Schema.Literal("node"),
    entry: Schema.String.check(
      Schema.isPattern(/^companion\/[A-Za-z0-9_-]{1,80}\.mjs$/u),
    ),
  }),
  Schema.Struct({
    ...common,
    runtime: Schema.Literal("native"),
    platform: CompanionPlatformSchema,
    entry: Schema.String.check(
      Schema.isPattern(/^[A-Za-z0-9_-]{1,80}(?:\.exe)?$/u),
    ),
  }),
]);
export type ManagedCompanion = typeof ManagedCompanionSchema.Type;
export const ManagedCompanionCommandSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("start"),
    approveOperatingSystemAccess: Schema.Literal(true),
    sha256: ArtifactDigestSchema,
    nativeFile: Schema.optional(
      Schema.String.check(
        Schema.isMinLength(4),
        Schema.isMaxLength(Math.ceil(nativeCompanionLimit / 3) * 4),
      ),
    ),
  }),
  Schema.Struct({
    type: Schema.Literal("restart"),
    sha256: ArtifactDigestSchema,
  }),
  Schema.Struct({ type: Schema.Literal("stop") }),
  Schema.Struct({
    type: Schema.Literal("resolve"),
    id: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,128}$/u)),
    decision: Schema.Literals(["completed", "rejected", "retry"]),
  }),
]);
const time = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
);
export const ManagedCompanionStatusSchema = Schema.Struct({
  state: Schema.Literals([
    "unsupported",
    "stopped",
    "starting",
    "healthy",
    "restarting",
    "failed",
    "unresponsive",
    "expired",
  ]),
  crashes: Schema.Array(time).check(Schema.isMaxLength(8)),
  restarts: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: managedCompanionRetries }),
  ),
  grantId: Schema.NullOr(Schema.String),
  uncertain: Schema.NullOr(Schema.String),
  lastContact: Schema.NullOr(time),
});
export type ManagedCompanionStatus = typeof ManagedCompanionStatusSchema.Type;
