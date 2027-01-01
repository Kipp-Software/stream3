import * as Schema from "effect/Schema";
import {
  TwitchCheerWireSchema,
  TwitchIncomingRaidWireSchema,
  twitchCheerRaidTypes,
  type Activity,
} from "@stream3/contracts";
export const isTwitchCheerRaidType = (
  value: string,
): value is (typeof twitchCheerRaidTypes)[number] =>
  twitchCheerRaidTypes.some((type) => type === value);
export function projectTwitchCheerRaid(
  type: string,
  payload: unknown,
): Partial<Activity> {
  switch (type) {
    case "channel.cheer": {
      const wire = Schema.decodeUnknownSync(TwitchCheerWireSchema)(payload);
      return {
        type: "cheer",
        channelId: wire.broadcaster_user_id,
        actor: wire.is_anonymous
          ? null
          : { provider: "twitch", userId: wire.user_id },
        name: wire.is_anonymous ? "Anonymous" : wire.user_name,
        anonymous: wire.is_anonymous,
        quantity: wire.bits,
        unit: "bits",
        message: wire.message,
        fields: {
          bits: wire.bits,
          ...(wire.is_anonymous ? {} : { user_login: wire.user_login }),
        },
      };
    }
    case "channel.raid": {
      const wire = Schema.decodeUnknownSync(TwitchIncomingRaidWireSchema)(
        payload,
      );
      return {
        type: "raid",
        channelId: wire.to_broadcaster_user_id,
        actor: { provider: "twitch", userId: wire.from_broadcaster_user_id },
        name: wire.from_broadcaster_user_name,
        quantity: wire.viewers,
        unit: "viewers",
        fields: {
          viewers: wire.viewers,
          from_broadcaster_user_login: wire.from_broadcaster_user_login,
          to_broadcaster_user_id: wire.to_broadcaster_user_id,
          to_broadcaster_user_login: wire.to_broadcaster_user_login,
          to_broadcaster_user_name: wire.to_broadcaster_user_name,
        },
      };
    }
    default:
      throw Error("Unknown Twitch Cheer or incoming Raid event.");
  }
}
