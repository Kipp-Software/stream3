import * as Schema from "effect/Schema";
import {
  TwitchGuestStarSessionBeginWireSchema,
  TwitchGuestStarSessionEndWireSchema,
  TwitchGuestStarGuestUpdateWireSchema,
  TwitchGuestStarSettingsUpdateWireSchema,
  type TwitchGuestStarEventType,
} from "@stream3/contracts";
import { isProviderTimestamp } from "./provider-time.ts";

export function projectTwitchGuestStar(
  type: TwitchGuestStarEventType,
  payload: unknown,
) {
  const projected = (() => {
    switch (type) {
      case "channel.guest_star_session.begin": {
        const wire = Schema.decodeUnknownSync(
          TwitchGuestStarSessionBeginWireSchema,
        )(payload);
        if (!isProviderTimestamp(wire.started_at))
          throw Error("Invalid Guest Star start time.");
        return {
          ...wire,
          sessionId: wire.session_id,
          startedAt: wire.started_at,
        };
      }
      case "channel.guest_star_session.end": {
        const wire = Schema.decodeUnknownSync(
          TwitchGuestStarSessionEndWireSchema,
        )(payload);
        if (
          !isProviderTimestamp(wire.started_at) ||
          !isProviderTimestamp(wire.ended_at)
        )
          throw Error("Invalid Guest Star session time.");
        return {
          ...wire,
          sessionId: wire.session_id,
          startedAt: wire.started_at,
          endedAt: wire.ended_at,
        };
      }
      case "channel.guest_star_guest.update": {
        const wire = Schema.decodeUnknownSync(
          TwitchGuestStarGuestUpdateWireSchema,
        )(payload);
        return {
          ...wire,
          sessionId: wire.session_id,
          slotId: wire.slot_id,
          guestUserId: wire.guest_user_id,
          guestUserLogin: wire.guest_user_login,
          guestUserName: wire.guest_user_name,
          moderatorUserId: wire.moderator_user_id,
          moderatorUserLogin: wire.moderator_user_login,
          moderatorUserName: wire.moderator_user_name,
          hostAudioEnabled: wire.host_audio_enabled,
          hostVideoEnabled: wire.host_video_enabled,
          hostVolume: wire.host_volume,
        };
      }
      case "channel.guest_star_settings.update": {
        const wire = Schema.decodeUnknownSync(
          TwitchGuestStarSettingsUpdateWireSchema,
        )(payload);
        return {
          ...wire,
          groupLayout: wire.group_layout,
          isBrowserSourceAudioEnabled: wire.is_browser_source_audio_enabled,
          isModeratorSendLiveEnabled: wire.is_moderator_send_live_enabled,
          slotCount: wire.slot_count,
        };
      }
    }
  })();
  return { eventType: type, userId: "", fields: projected };
}
