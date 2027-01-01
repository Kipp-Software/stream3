import * as Schema from "effect/Schema";
const uuid = Schema.String.check(
  Schema.isPattern(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  ),
);
const integer = (minimum: number, maximum = Number.MAX_SAFE_INTEGER) =>
  Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }));
const time = integer(0);
export const twitchModeratorRestorationTerminalPhases = [
  "restored",
  "failed",
  "superseded",
  "abandoned",
] as const;
export const TwitchModeratorRestorationPhaseSchema = Schema.Literals([
  "prepared",
  "demoting",
  "demoted",
  "timing-out",
  "waiting",
  "restoring",
  "needs-attention",
  ...twitchModeratorRestorationTerminalPhases,
]);
export const TwitchModeratorRestorationDescriptorSchema = Schema.Union([
  Schema.Struct({
    requested: Schema.Literal(true),
    was_moderator: Schema.Literal(false),
  }),
  Schema.Struct({
    requested: Schema.Literal(true),
    was_moderator: Schema.Literal(true),
    job_id: uuid,
  }),
]);
export const TwitchModeratorRestorationJobSchema = Schema.Struct({
  id: uuid,
  revision: integer(1),
  accountId: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  targetId: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,511}$/)),
  targetLogin: Schema.NullOr(
    Schema.String.check(Schema.isPattern(/^[a-z0-9_]{1,25}$/)),
  ),
  duration: integer(1, 1209600),
  createdAt: time,
  updatedAt: time,
  timeoutCreatedAt: Schema.NullOr(time),
  endsAt: Schema.NullOr(time),
  nextCheckAt: Schema.NullOr(time),
  phase: TwitchModeratorRestorationPhaseSchema,
  reasonCode: Schema.NullOr(
    Schema.Literals([
      "provider-rejected",
      "outcome-unknown",
      "confirmation-invalid",
      "interrupted",
      "account-unavailable",
      "current-ban",
      "superseded",
      "restored-backup",
      "persistence-unconfirmed",
      "user-abandoned",
    ]),
  ),
  uncertainStage: Schema.NullOr(
    Schema.Literals(["demotion", "timeout", "restoration"]),
  ),
  lastAttemptId: Schema.NullOr(uuid),
  supersededBy: Schema.NullOr(uuid),
});
export type TwitchModeratorRestorationJob =
  typeof TwitchModeratorRestorationJobSchema.Type;
export const TwitchModeratorRestorationHistorySchema = Schema.Struct({
  jobs: Schema.Array(TwitchModeratorRestorationJobSchema).check(
    Schema.isMaxLength(456),
  ),
  activeLimit: Schema.Literal(256),
  terminalLimit: Schema.Literal(200),
  accountId: Schema.NullOr(
    TwitchModeratorRestorationJobSchema.fields.accountId,
  ),
  authorized: Schema.Boolean,
}).check(
  Schema.makeFilter((history) => {
    const terminal = history.jobs.filter((job) =>
      twitchModeratorRestorationTerminalPhases.some(
        (phase) => phase === job.phase,
      ),
    ).length;
    return (
      (terminal <= 200 &&
        history.jobs.length - terminal <= 256 &&
        new Set(history.jobs.map((job) => job.id)).size ===
          history.jobs.length) ||
      "Restoration history exceeds its retained job bounds."
    );
  }),
);

export type TwitchModeratorRestorationHistory =
  typeof TwitchModeratorRestorationHistorySchema.Type;
const recoveryIdentity = { jobId: uuid, expectedRevision: integer(1) };
export const TwitchModeratorRestorationRecoverySchema = Schema.Union([
  Schema.Struct({ ...recoveryIdentity, action: Schema.Literal("reconcile") }),
  Schema.Struct({
    ...recoveryIdentity,
    action: Schema.Literals(["restore", "abandon"]),
    confirmed: Schema.Literal(true),
  }),
]);
export type TwitchModeratorRestorationRecovery =
  typeof TwitchModeratorRestorationRecoverySchema.Type;
export const TwitchModeratorRestorationReceiptSchema = Schema.Struct({
  job: TwitchModeratorRestorationJobSchema,
});
