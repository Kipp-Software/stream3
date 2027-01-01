import * as Schema from "effect/Schema";
import {
  TwitchGuestStarSettingsResultSchema,
  TwitchGuestStarSessionIdSchema,
  TwitchGuestStarReadSlotSchema,
  TwitchGuestStarLayoutSchema,
  TwitchGuestStarInviteSchema,
  twitchGuestStarGuestFacts,
  twitchGuestStarGuestLimit,
  twitchGuestStarInviteLimit,
  type TwitchGuestStarSettingsResult,
  type TwitchGuestStarSessionResult,
  type TwitchGuestStarInvitesResult,
  type TwitchGuestStarSessionDetails,
} from "@stream3/contracts";
import { isProviderTimestamp } from "./provider-time";

/** Never include decoder input in errors: settings may contain a browser capability. */
export class TwitchGuestStarPayloadError extends Error {
  constructor() {
    super("Twitch returned invalid or unsupported Guest Star details.");
  }
}
const settingsResponse = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      ...TwitchGuestStarSettingsResultSchema.fields,
      layout: Schema.optional(TwitchGuestStarLayoutSchema),
    }),
  ).check(Schema.isBetweenLength(1, 1)),
});
const sessionResponse = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: TwitchGuestStarSessionIdSchema,
      guests: Schema.Array(
        Schema.Struct({
          slot_id: Schema.optional(TwitchGuestStarReadSlotSchema),
          id: Schema.optional(TwitchGuestStarReadSlotSchema),
          ...twitchGuestStarGuestFacts,
        }),
      ).check(Schema.isMaxLength(twitchGuestStarGuestLimit)),
    }),
  ).check(Schema.isMaxLength(1)),
});
const inviteResponse = Schema.Struct({
  data: Schema.Array(TwitchGuestStarInviteSchema).check(
    Schema.isMaxLength(twitchGuestStarInviteLimit),
  ),
});
function alias(
  primary: string | undefined,
  alternate: string | undefined,
): string | undefined {
  if (primary !== undefined && alternate !== undefined && primary !== alternate)
    throw new TwitchGuestStarPayloadError();
  return primary ?? alternate;
}
export function projectTwitchGuestStarSettings(
  value: unknown,
): TwitchGuestStarSettingsResult {
  try {
    const { layout, group_layout, ...facts } =
      Schema.decodeUnknownSync(settingsResponse)(value).data[0]!;
    const selected = alias(group_layout, layout);
    return {
      ...facts,
      ...(selected !== undefined ? { group_layout: selected } : {}),
    };
  } catch {
    throw new TwitchGuestStarPayloadError();
  }
}
export function projectTwitchGuestStarSession(
  value: unknown,
): TwitchGuestStarSessionResult {
  try {
    const session = Schema.decodeUnknownSync(sessionResponse)(value).data[0];
    if (!session) return { found: false, guests: [] };
    const guests = session.guests.map(({ slot_id, id, ...facts }) => {
      const slot = alias(slot_id, id);
      if (slot === undefined) throw new TwitchGuestStarPayloadError();
      if (
        facts.assigned_at !== undefined &&
        !isProviderTimestamp(facts.assigned_at)
      )
        throw new TwitchGuestStarPayloadError();
      return { slot_id: slot, ...facts };
    });
    if (new Set(guests.map((guest) => guest.slot_id)).size !== guests.length)
      throw new TwitchGuestStarPayloadError();
    return { found: true, session_id: session.id, guests };
  } catch {
    throw new TwitchGuestStarPayloadError();
  }
}
export function projectTwitchGuestStarInvites(
  value: unknown,
  sessionId: string,
): TwitchGuestStarInvitesResult {
  try {
    const captured = Schema.decodeUnknownSync(TwitchGuestStarSessionIdSchema)(
      sessionId,
    );
    const rows = Schema.decodeUnknownSync(inviteResponse)(value).data;
    if (
      rows.some(
        (row) =>
          row.invited_at !== undefined && !isProviderTimestamp(row.invited_at),
      )
    )
      throw new TwitchGuestStarPayloadError();
    if (new Set(rows.map((invite) => invite.user_id)).size !== rows.length)
      throw new TwitchGuestStarPayloadError();
    return { found: true, session_id: captured, invites: [...rows] };
  } catch {
    throw new TwitchGuestStarPayloadError();
  }
}

/** Observed details never determine whether an exact HTTP 200 was acknowledged. */
export function projectTwitchGuestStarSessionDetails(
  value: unknown,
  expectedSessionId?: string,
): TwitchGuestStarSessionDetails {
  const selected = projectTwitchGuestStarSession(value);
  if (
    !selected.found ||
    (expectedSessionId !== undefined &&
      selected.session_id !== expectedSessionId)
  )
    throw new TwitchGuestStarPayloadError();
  return { session_id: selected.session_id, guests: selected.guests };
}
