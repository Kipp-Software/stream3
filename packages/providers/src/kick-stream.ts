import * as Schema from "effect/Schema";
import { KickStreamStatusWireSchema } from "@stream3/contracts";
import {
  isProviderTimestamp,
  providerInstantNanoseconds,
} from "./provider-time";
export class KickStreamPayloadError extends Error {
  constructor() {
    super(
      "Kick stream status has invalid or unsupported public identity, state or timestamps.",
    );
    this.name = "KickStreamPayloadError";
  }
}
/** Project one source notification without guessing absent category or profile data. */
export function projectKickStream(payload: unknown) {
  try {
    const value = Schema.decodeUnknownSync(KickStreamStatusWireSchema)(payload);
    if (
      !isProviderTimestamp(value.started_at) ||
      (!value.is_live &&
        (!isProviderTimestamp(value.ended_at) ||
          providerInstantNanoseconds(value.ended_at) <
            providerInstantNanoseconds(value.started_at)))
    )
      throw new KickStreamPayloadError();
    const id = String(value.broadcaster.user_id);
    const fields = {
      account_id: id,
      broadcaster_user_id: id,
      broadcaster_username: value.broadcaster.username,
      broadcastUser: value.broadcaster.username,
      broadcastUserId: id,
      broadcastUsername: value.broadcaster.username,
      ...(value.broadcaster.profile_picture === undefined
        ? {}
        : { broadcastUserProfileImage: value.broadcaster.profile_picture }),
      title: value.title,
      started_at: value.started_at,
      startedAt: value.started_at,
    };
    return value.is_live
      ? {
          type: "stream_online" as const,
          name: value.broadcaster.username,
          fields: {
            ...fields,
            is_live: true as const,
            ended_at: null,
            category_status: "unavailable" as const,
          },
        }
      : {
          type: "stream_offline" as const,
          name: value.broadcaster.username,
          fields: {
            ...fields,
            is_live: false as const,
            ended_at: value.ended_at,
            endedAt: value.ended_at,
          },
        };
  } catch {
    throw new KickStreamPayloadError();
  }
}
