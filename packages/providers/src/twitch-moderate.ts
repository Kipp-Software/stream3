import { isProviderTimestamp } from "./provider-time.ts";
import * as Schema from "effect/Schema";
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const commonSchema = Schema.Struct({
  broadcaster_user_id: text(100),
  broadcaster_user_login: text(100),
  broadcaster_user_name: text(200),
  moderator_user_id: text(100),
  moderator_user_login: text(100),
  moderator_user_name: text(200),
  source_broadcaster_user_id: text(100),
  source_broadcaster_user_login: text(100),
  source_broadcaster_user_name: Schema.NullOr(text(200)),
  action: text(100),
});
const targetSchema = Schema.Struct({
  user_id: text(100),
  user_login: text(100),
  user_name: text(200),
});
const deleteSchema = Schema.Struct({
  user_id: text(100),
  user_login: text(100),
  user_name: text(200),
  message_id: text(512),
  message_body: Schema.String.check(Schema.isMaxLength(2000)),
});
const banSchema = Schema.Struct({
  ...targetSchema.fields,
  reason: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))),
});
const timeoutSchema = Schema.Struct({
  ...banSchema.fields,
  expires_at: text(100).check(Schema.makeFilter(isProviderTimestamp)),
});
const selectedActionSchema = Schema.Literals([
  "clear",
  "delete",
  "unban",
  "untimeout",
  "shared_chat_delete",
  "shared_chat_ban",
  "shared_chat_timeout",
  "shared_chat_unban",
  "shared_chat_untimeout",
]);
const unselectedActions = new Set([
  "ban",
  "timeout",
  "emoteonly",
  "emoteonlyoff",
  "followers",
  "followersoff",
  "uniquechat",
  "uniquechatoff",
  "slow",
  "slowoff",
  "subscribers",
  "subscribersoff",
  "unraid",
  "unvip",
  "vip",
  "raid",
  "add_blocked_term",
  "add_permitted_term",
  "remove_blocked_term",
  "remove_permitted_term",
  "mod",
  "unmod",
  "approve_unban_request",
  "deny_unban_request",
  "warn",
]);
/** Selected native triggers are distinct from known broad-wire actions with other owners. */
export function projectTwitchModerate(payload: unknown, accountId: string) {
  const common = Schema.decodeUnknownSync(commonSchema)(payload);
  if (common.broadcaster_user_id !== accountId)
    throw new Error("Twitch operational channel identity mismatch.");
  if (unselectedActions.has(common.action))
    return { kind: "ignored-known-action" as const };
  const action = Schema.decodeUnknownSync(selectedActionSchema)(common.action);
  const shared = action.startsWith("shared_chat_");
  if (
    shared
      ? common.source_broadcaster_user_id === common.broadcaster_user_id
      : common.source_broadcaster_user_id !== common.broadcaster_user_id
  )
    throw new Error(
      "Twitch moderation source channel does not match the selected action.",
    );
  const broadcaster = {
    broadcastUser: common.broadcaster_user_name,
    broadcastUserName: common.broadcaster_user_login,
    broadcastUserId: common.broadcaster_user_id,
  };
  switch (action) {
    case "shared_chat_delete":
    case "shared_chat_ban":
    case "shared_chat_timeout":
    case "shared_chat_unban":
    case "shared_chat_untimeout": {
      const value = Reflect.get(payload as object, action);
      const selected = (() => {
        switch (action) {
          case "shared_chat_delete":
            return {
              type: "delete" as const,
              target: Schema.decodeUnknownSync(deleteSchema)(value),
            };
          case "shared_chat_ban":
            return {
              type: "user" as const,
              target: Schema.decodeUnknownSync(banSchema)(value),
            };
          case "shared_chat_timeout":
            return {
              type: "user" as const,
              target: Schema.decodeUnknownSync(timeoutSchema)(value),
            };
          case "shared_chat_unban":
          case "shared_chat_untimeout":
            return {
              type: "user" as const,
              target: Schema.decodeUnknownSync(targetSchema)(value),
            };
        }
      })();
      const target = selected.target;
      return {
        kind: "event" as const,
        eventType: `channel.moderate.${action}` as const,
        userId: target.user_id,
        fields: {
          ...common,
          ...target,
          ...broadcaster,
          fromSharedChat: true,
          user: target.user_name,
          userName: target.user_login,
          userId: target.user_id,
          userType: "twitch",
          ...(selected.type === "delete"
            ? {
                message: selected.target.message_body,
                targetMessageId: selected.target.message_id,
              }
            : {
                createdByDisplayName: common.moderator_user_name,
                createdById: common.moderator_user_id,
                createdByUsername: common.moderator_user_login,
              }),
        },
      };
    }
    case "clear":
      return {
        kind: "event" as const,
        eventType: "channel.moderate.clear" as const,
        userId: common.moderator_user_id,
        fields: {
          ...common,
          ...broadcaster,
          user: common.moderator_user_name,
          userName: common.moderator_user_login,
          userId: common.moderator_user_id,
          userType: "twitch",
        },
      };
    case "delete": {
      const target = Schema.decodeUnknownSync(deleteSchema)(
        Reflect.get(payload as object, "delete"),
      );
      return {
        kind: "event" as const,
        eventType: "channel.moderate.delete" as const,
        userId: target.user_id,
        fields: {
          ...common,
          ...target,
          ...broadcaster,
          user: target.user_name,
          userName: target.user_login,
          userId: target.user_id,
          userType: "twitch",
          message: target.message_body,
          targetMessageId: target.message_id,
        },
      };
    }
    case "unban":
    case "untimeout": {
      const target = Schema.decodeUnknownSync(targetSchema)(
        Reflect.get(payload as object, action),
      );
      return {
        kind: "event" as const,
        eventType:
          action === "unban"
            ? ("channel.moderate.unban" as const)
            : ("channel.moderate.untimeout" as const),
        userId: target.user_id,
        fields: {
          ...common,
          ...target,
          ...broadcaster,
          user: target.user_name,
          userName: target.user_login,
          userId: target.user_id,
          userType: "twitch",
          createdByDisplayName: common.moderator_user_name,
          createdById: common.moderator_user_id,
          createdByUsername: common.moderator_user_login,
        },
      };
    }
    default: {
      const unreachable: never = action;
      throw new Error(
        `Unsupported Twitch moderation action: ${String(unreachable)}`,
      );
    }
  }
}
