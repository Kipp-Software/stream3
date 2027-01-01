import * as Schema from "effect/Schema";
import { KickMetadataFieldsSchema } from "@stream3/providers/kick-metadata";
import type { Activity } from "@stream3/contracts";
const key = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200));
export const KickMetadataStateSchema = Schema.Struct({
  accountId: key,
  continuity: key,
  eventId: key,
  observedAt: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  fields: KickMetadataFieldsSchema,
});
export type KickMetadataState = typeof KickMetadataStateSchema.Type;
export function enrichKickMetadata(
  activity: Activity,
  previous: KickMetadataState | null,
  identity: Omit<KickMetadataState, "fields">,
) {
  const fields = Schema.decodeUnknownSync(KickMetadataFieldsSchema)(
    activity.fields,
  );
  const sameAccount = previous?.accountId === identity.accountId;
  const older = sameAccount && identity.observedAt < previous.observedAt;
  const continuous =
    sameAccount && previous.continuity === identity.continuity && !older;
  return {
    activity: {
      ...activity,
      fields: {
        ...fields,
        history_status: older
          ? "out_of_order"
          : continuous
            ? "continuous"
            : "baseline",
        ...(continuous
          ? {
              old_title: previous.fields.title,
              old_category_id: previous.fields.category_id,
              old_category: previous.fields.category,
              old_category_thumbnail: previous.fields.category_thumbnail,
              title_updated: previous.fields.title !== fields.title,
              category_updated:
                previous.fields.category_id !== fields.category_id,
            }
          : {}),
      },
    },
    next: older ? undefined : { ...identity, fields },
  };
}
