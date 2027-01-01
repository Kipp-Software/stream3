import * as Schema from "effect/Schema";
import { youtubeModerationIdentityByteLimit } from "../youtube/youtube-moderation";

export const AutomationScalarSchema = Schema.Union([
  Schema.String.check(Schema.isMaxLength(2000)),
  Schema.Number.check(Schema.isFinite()),
  Schema.Boolean,
  Schema.Null,
]);
const token = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(100),
);
export const OwnerControlTargetSchema = Schema.Struct({
  pluginId: token,
  pluginRevision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  controlId: token,
});
export const OwnerControlSubmissionSchema = Schema.Struct({
  ...OwnerControlTargetSchema.fields,
  confirmed: Schema.Boolean,
  selections: Schema.Record(token, token).check(
    Schema.makeFilter(
      (values) => Object.keys(values).length <= 5 || "Too many selections",
    ),
  ),
});
// YouTube supplies opaque chat and message IDs. Neither may be truncated
// before comparing the displayed choice to its authenticated source.
const messageKey = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(
    "youtube::".length + youtubeModerationIdentityByteLimit * 2,
  ),
);
export const OwnerControlOptionsSchema = Schema.Record(
  token,
  Schema.Array(
    Schema.Struct({
      value: messageKey,
      label: Schema.String.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(2500),
      ),
      cells: Schema.optional(
        Schema.Array(Schema.String.check(Schema.isMaxLength(200))).check(
          Schema.isMaxLength(5),
        ),
      ),
      token,
    }),
  ).check(Schema.isMaxLength(500)),
);
const identity = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(youtubeModerationIdentityByteLimit),
);
/** Added by the host only after resolving the current authenticated feed entry. */
export const OwnerMessageReferenceSchema = Schema.Struct({
  id: messageKey,
  provider: Schema.Literals(["twitch", "youtube", "kick"]),
  messageId: identity,
  channelId: identity,
  accountId: identity,
  authorId: identity,
  token,
});
export type OwnerMessageReference = typeof OwnerMessageReferenceSchema.Type;
export const AutomationFieldsSchema = Schema.Record(
  Schema.String.check(Schema.isMaxLength(100)),
  AutomationScalarSchema,
).check(
  Schema.makeFilter(
    (value) => Object.keys(value).length <= 64 || "Use at most 64 fields",
  ),
);
