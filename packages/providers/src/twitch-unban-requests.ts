import * as Schema from "effect/Schema";
import { isProviderTimestamp } from "./provider-time.js";

const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const identity = (max: number) => text(max).check(Schema.isMinLength(1));
const commonSchema = Schema.Struct({
  id: identity(512),
  broadcaster_user_id: identity(100),
  broadcaster_user_login: identity(100),
  broadcaster_user_name: identity(200),
  user_id: identity(100),
  user_login: identity(100),
  user_name: identity(200),
});
const creationSchema = Schema.Struct({
  text: text(2000),
  created_at: text(64),
});
const resolutionSchema = Schema.Struct({
  status: Schema.Literals(["approved", "denied", "canceled"]),
  moderator_id: Schema.optional(text(100)),
  moderator_login: Schema.optional(text(100)),
  moderator_name: Schema.optional(text(200)),
  moderator_user_id: Schema.optional(text(100)),
  moderator_user_login: Schema.optional(text(100)),
  moderator_user_name: Schema.optional(text(200)),
  resolution_text: Schema.optional(text(2000)),
});

// Twitch's reference table and notification example document different actor keys.
function actorField(
  canonical: string | undefined,
  example: string | undefined,
) {
  if (canonical !== undefined && example !== undefined && canonical !== example)
    throw new Error("Conflicting Twitch unban request moderator identity.");
  return canonical ?? example;
}

export function projectTwitchUnbanRequest(
  type: "channel.unban_request.create" | "channel.unban_request.resolve",
  payload: unknown,
  accountId: string,
) {
  const common = Schema.decodeUnknownSync(commonSchema)(payload);
  if (common.broadcaster_user_id !== accountId)
    throw new Error("Twitch operational channel identity mismatch.");
  const aliases = {
    user: common.user_name,
    userName: common.user_login,
    userId: common.user_id,
    userType: "twitch",
    broadcastUser: common.broadcaster_user_name,
    broadcastUserName: common.broadcaster_user_login,
    broadcastUserId: common.broadcaster_user_id,
  };
  switch (type) {
    case "channel.unban_request.create": {
      const details = Schema.decodeUnknownSync(creationSchema)(payload);
      if (!isProviderTimestamp(details.created_at))
        throw new Error("Invalid Twitch unban request creation time.");
      return {
        kind: "event" as const,
        eventType: type,
        userId: common.user_id,
        fields: {
          ...common,
          ...details,
          ...aliases,
          createdAt: details.created_at,
        },
      };
    }
    case "channel.unban_request.resolve": {
      const details = Schema.decodeUnknownSync(resolutionSchema)(payload);
      const id = actorField(details.moderator_id, details.moderator_user_id);
      const login = actorField(
        details.moderator_login,
        details.moderator_user_login,
      );
      const name = actorField(
        details.moderator_name,
        details.moderator_user_name,
      );
      if (details.status === "canceled")
        return { kind: "ignored-known-action" as const };
      return {
        kind: "event" as const,
        eventType:
          details.status === "approved"
            ? ("channel.unban_request.resolve.approved" as const)
            : ("channel.unban_request.resolve.denied" as const),
        userId: common.user_id,
        fields: {
          ...common,
          ...aliases,
          status: details.status,
          ...(id !== undefined ? { moderator_id: id, "moderator.id": id } : {}),
          ...(login !== undefined
            ? { moderator_login: login, "moderator.login": login }
            : {}),
          ...(name !== undefined
            ? { moderator_name: name, "moderator.userName": name }
            : {}),
          ...(details.resolution_text !== undefined
            ? {
                resolution_text: details.resolution_text,
                message: details.resolution_text,
              }
            : {}),
        },
      };
    }
  }
}
