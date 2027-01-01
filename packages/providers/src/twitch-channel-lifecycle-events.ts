import * as Schema from "effect/Schema";
import {
  TwitchFollowWireSchema,
  TwitchStreamOnlineWireSchema,
  TwitchStreamOfflineWireSchema,
  TwitchChannelUpdateWireSchema,
  TwitchShoutoutReceiveWireSchema,
  twitchChannelLifecycleTypes,
  type Activity,
} from "@stream3/contracts";
import { isProviderTimestamp } from "./provider-time.ts";
export const isTwitchChannelLifecycleType = (
  value: string,
): value is (typeof twitchChannelLifecycleTypes)[number] =>
  twitchChannelLifecycleTypes.some((type) => type === value);
const timestamp = (value: string) => {
  if (!isProviderTimestamp(value))
    throw Error("Invalid Twitch lifecycle timestamp.");
  return value;
};
export function projectTwitchChannelLifecycle(
  type: string,
  payload: unknown,
  observedAt: number,
): Partial<Activity> {
  switch (type) {
    case "channel.follow": {
      const wire = Schema.decodeUnknownSync(TwitchFollowWireSchema)(payload);
      return {
        type: "follow",
        actor: { provider: "twitch", userId: wire.user_id },
        name: wire.user_name,
        quantity: 1,
        unit: "followers",
        fields: {
          followed_at: timestamp(wire.followed_at),
          user_login: wire.user_login,
        },
      };
    }
    case "channel.shoutout.receive": {
      const wire = Schema.decodeUnknownSync(TwitchShoutoutReceiveWireSchema)(
        payload,
      );
      return {
        type: "shoutout",
        actor: { provider: "twitch", userId: wire.from_broadcaster_user_id },
        name: wire.from_broadcaster_user_name,
        quantity: wire.viewer_count,
        unit: "viewers",
        fields: {
          viewerCount: wire.viewer_count,
          started_at: timestamp(wire.started_at),
          from_broadcaster_user_login: wire.from_broadcaster_user_login,
        },
      };
    }
    case "stream.online": {
      const wire = Schema.decodeUnknownSync(TwitchStreamOnlineWireSchema)(
        payload,
      );
      return {
        type: "stream_online",
        actor: null,
        name: wire.broadcaster_user_name,
        fields: {
          stream_id: wire.id,
          stream_type: wire.type,
          startedAt: timestamp(wire.started_at),
          started_at: wire.started_at,
        },
      };
    }
    case "stream.offline": {
      const wire = Schema.decodeUnknownSync(TwitchStreamOfflineWireSchema)(
        payload,
      );
      if (
        !Number.isSafeInteger(observedAt) ||
        !Number.isFinite(new Date(observedAt).getTime())
      )
        throw Error("Invalid offline observation time.");
      return {
        type: "stream_offline",
        actor: null,
        name: wire.broadcaster_user_name,
        fields: {
          stream_id: wire.id,
          endedAt: new Date(observedAt).toISOString(),
        },
      };
    }
    case "channel.update": {
      const wire = Schema.decodeUnknownSync(TwitchChannelUpdateWireSchema)(
        payload,
      );
      if ((wire.category_id === "") !== (wire.category_name === ""))
        throw Error("Inconsistent unset Twitch category.");
      return {
        type: "channel_update",
        actor: null,
        name: wire.broadcaster_user_name,
        fields: {
          title: wire.title,
          category: wire.category_name,
          status: wire.title,
          gameId: wire.category_id,
          gameName: wire.category_name,
          language: wire.language,
        },
        structuredFields: {
          content_classification_labels: [
            ...wire.content_classification_labels,
          ],
        },
      };
    }
    default:
      throw Error("Unknown Twitch channel lifecycle event.");
  }
}
