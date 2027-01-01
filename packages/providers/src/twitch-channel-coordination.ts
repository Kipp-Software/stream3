import * as Schema from "effect/Schema";
import {
  TwitchRaidModerationWireSchema,
  TwitchOutgoingRaidWireSchema,
  TwitchSharedChatBeginUpdateWireSchema,
  TwitchSharedChatEndWireSchema,
  twitchSharedChatTypes,
  type AutomationRuntimeFields,
  type TwitchChannelCoordinationEvent,
} from "@stream3/contracts";
export const isTwitchSharedChatType = (
  type: string,
): type is (typeof twitchSharedChatTypes)[number] =>
  twitchSharedChatTypes.some((value) => value === type);
export type TwitchChannelCoordinationProjection = {
  eventType: TwitchChannelCoordinationEvent;
  userId: string;
  channelId: string;
  fields: AutomationRuntimeFields;
};
export type TwitchChannelCoordinationSelection =
  TwitchChannelCoordinationProjection & {
    enrichment:
      | { kind: "raid"; targetId: string }
      | { kind: "host"; hostId: string };
  };
export function projectTwitchChannelCoordination(
  type: string,
  payload: unknown,
): TwitchChannelCoordinationSelection {
  if (type === "channel.moderate") {
    const wire = Schema.decodeUnknownSync(TwitchRaidModerationWireSchema)(
      payload,
    );
    const target = wire.action === "raid" ? wire.raid : wire.unraid;
    return {
      eventType:
        wire.action === "raid"
          ? "channel.raid.start"
          : "channel.raid.cancelled",
      userId: wire.moderator_user_id,
      channelId: wire.broadcaster_user_id,
      fields: {
        ...wire,
        raidUser: target.user_name,
        raidUserId: target.user_id,
        raidUserName: target.user_login,
        ...(wire.action === "raid" ? { viewers: wire.raid.viewer_count } : {}),
      },
      enrichment: { kind: "raid", targetId: target.user_id },
    };
  }
  if (type === "channel.raid") {
    const wire = Schema.decodeUnknownSync(TwitchOutgoingRaidWireSchema)(
      payload,
    );
    return {
      eventType: "channel.raid.send",
      userId: "",
      channelId: wire.from_broadcaster_user_id,
      fields: {
        ...wire,
        raidUser: wire.to_broadcaster_user_name,
        raidUserId: wire.to_broadcaster_user_id,
        raidUserName: wire.to_broadcaster_user_login,
      },
      enrichment: { kind: "raid", targetId: wire.to_broadcaster_user_id },
    };
  }
  if (!isTwitchSharedChatType(type))
    throw Error("Unsupported Twitch channel coordination event.");
  const wire =
    type === "channel.shared_chat.end"
      ? Schema.decodeUnknownSync(TwitchSharedChatEndWireSchema)(payload)
      : Schema.decodeUnknownSync(TwitchSharedChatBeginUpdateWireSchema)(
          payload,
        );
  return {
    eventType: type,
    userId: "",
    channelId: wire.broadcaster_user_id,
    fields: {
      session_id: wire.session_id,
      broadcaster_user_id: wire.broadcaster_user_id,
      broadcaster_user_login: wire.broadcaster_user_login,
      broadcaster_user_name: wire.broadcaster_user_name,
      host_broadcaster_user_id: wire.host_broadcaster_user_id,
      host_broadcaster_user_login: wire.host_broadcaster_user_login,
      host_broadcaster_user_name: wire.host_broadcaster_user_name,
      ...(wire.participants !== undefined
        ? { participants: wire.participants.map((value) => ({ ...value })) }
        : {}),
      "host.userId": wire.host_broadcaster_user_id,
      "host.userLogin": wire.host_broadcaster_user_login,
      "host.userName": wire.host_broadcaster_user_name,
    },
    enrichment: { kind: "host", hostId: wire.host_broadcaster_user_id },
  };
}
