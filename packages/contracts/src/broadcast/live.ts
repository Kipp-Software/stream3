import { kickTimeoutError } from "../kick/kick-ban";
import { kickReplyTargetError } from "../kick/kick-chat";
import { youtubeMetadataError } from "../youtube/youtube-metadata";
import type { AlertPlaybackSchema } from "../infrastructure/protocol";
import {
  StreamSettingsSchema,
  streamSettingsError,
  titleLimits,
} from "./stream-settings";
import * as Schema from "effect/Schema";
import { identifiedUnion, unreachable } from "../automation/commands";
import type { AccountConnection, AccountProvider } from "../index";

export const platformNames: Record<AccountProvider, string> = {
  twitch: "Twitch",
  youtube: "YouTube",
  kick: "Kick",
};
export const ProviderSchema = Schema.Literals(["twitch", "youtube", "kick"]);
const provider = ProviderSchema;
const target = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(512),
);
export const StreamCategorySchema = Schema.Struct({ id: target, name: target });
export type StreamCategory = Schema.Schema.Type<typeof StreamCategorySchema>;
const liveOperations = [
  Schema.Struct({
    provider: Schema.Literal("youtube"),
    action: Schema.Literal("description"),
    description: Schema.String.check(Schema.isMaxLength(5000)),
  }),
  Schema.Struct({
    provider: Schema.Literal("youtube"),
    action: Schema.Literal("title-description"),
    text: Schema.String,
    description: Schema.String.check(Schema.isMaxLength(5000)),
  }),
  Schema.Struct({
    provider,
    action: Schema.Literal("settings"),
    baseline: StreamSettingsSchema,
    settings: StreamSettingsSchema,
  }),
  Schema.Struct({
    provider,
    action: Schema.Literal("category"),
    categoryId: target,
  }),
  Schema.Struct({
    provider,
    action: Schema.Literal("send"),
    text: Schema.String,
    replyToMessageId: Schema.optional(
      Schema.String.check(Schema.isMaxLength(512)),
    ),
    replyToChannelId: Schema.optional(
      Schema.String.check(Schema.isMaxLength(512)),
    ),
  }),
  Schema.Struct({ provider, action: Schema.Literal("delete"), target }),
  Schema.Struct({
    provider,
    action: Schema.Literal("timeout"),
    target,
    duration: Schema.Number,
  }),
  Schema.Struct({ provider, action: Schema.Literal("ban"), target }),
  Schema.Struct({ provider, action: Schema.Literal("unban"), target }),
  Schema.Struct({
    provider,
    action: Schema.Literal("clear"),
    accountId: target,
  }),
  Schema.Struct({
    provider,
    action: Schema.Literal("title"),
    text: Schema.String,
  }),
  Schema.Struct({
    provider,
    action: Schema.Literal("mode"),
    mode: Schema.Literals(["slow", "followers", "subscribers", "emotes"]),
    enabled: Schema.Boolean,
  }),
] as const;
const LiveOperationShape = Schema.Union(liveOperations);
export type LiveCommand = Schema.Schema.Type<typeof LiveOperationShape>;
export const LiveOperationSchema = LiveOperationShape.check(
  Schema.makeFilter(liveCommandError),
);
export const LiveCommandSchema = identifiedUnion(liveOperations).check(
  Schema.makeFilter(liveCommandError),
);
export const validateLiveCommand =
  Schema.decodeUnknownSync(LiveOperationSchema);
export type LiveAction = LiveCommand["action"];
export type ChatMode = Extract<LiveCommand, { action: "mode" }>["mode"];
export const LiveResultSchema = Schema.Struct({
  ok: Schema.Literal(true),
  messageId: Schema.optional(Schema.String),
  undo: Schema.optional(Schema.String),
  video_id: Schema.optional(Schema.String),
  acknowledged: Schema.optional(Schema.Boolean),
  details_available: Schema.optional(Schema.Boolean),
});
export type LiveResult = typeof LiveResultSchema.Type;
export type AlertPlayback = Schema.Schema.Type<typeof AlertPlaybackSchema>;
export const defaultAlertPlayback: AlertPlayback = {
  error: null,
  paused: false,
  clearedThrough: 0,
  pending: 0,
  interrupted: 0,
  active: [],
};
const writeYoutube = (scopes: readonly string[]) =>
  scopes.some((s) =>
    [
      "https://www.googleapis.com/auth/youtube",
      "https://www.googleapis.com/auth/youtube.force-ssl",
    ].includes(s),
  );
export function liveCapabilities(
  account: Pick<AccountConnection, "provider" | "scopes" | "status">,
) {
  const has = (scope: string) =>
    account.status === "connected" && account.scopes.includes(scope);
  const youtube =
    account.status === "connected" && writeYoutube(account.scopes);
  switch (account.provider) {
    case "twitch":
      return {
        send: has("user:write:chat"),
        delete: has("moderator:manage:chat_messages"),
        timeout: has("moderator:manage:banned_users"),
        ban: has("moderator:manage:banned_users"),
        unban: has("moderator:manage:banned_users"),
        clear: has("moderator:manage:chat_messages"),
        settings: has("channel:manage:broadcast"),
        description: false,
        "title-description": false,
        title: has("channel:manage:broadcast"),
        category: has("channel:manage:broadcast"),
        mode: has("moderator:manage:chat_settings"),
      };
    case "youtube":
      return {
        send: youtube,
        delete: youtube,
        timeout: youtube,
        ban: youtube,
        unban: youtube,
        clear: false,
        settings: youtube,
        description: youtube,
        "title-description": youtube,
        title: youtube,
        category: youtube,
        mode: false,
      };
    case "kick":
      return {
        send: has("chat:write"),
        delete: has("moderation:chat_message:manage"),
        timeout: has("moderation:ban"),
        ban: has("moderation:ban"),
        unban: has("moderation:ban"),
        clear: false,
        settings: has("channel:write"),
        description: false,
        "title-description": false,
        title: has("channel:write"),
        category: has("channel:write"),
        mode: false,
      };
  }
}
export function connectedPlatforms(
  accounts: readonly AccountConnection[] = [],
) {
  return accounts.filter((a) => a.status === "connected" && !!a.accountId);
}
export function chatTextError(
  provider: AccountProvider,
  text: string,
): string | undefined {
  if (!text.trim()) return "Enter a message.";
  const limit = provider === "youtube" ? 200 : 500;
  const count =
    provider === "kick"
      ? [
          ...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(
            text,
          ),
        ].length
      : Array.from(text).length;
  if (count > limit)
    return `${platformNames[provider]} messages can have up to ${limit} characters.`;
  if (provider === "kick" && new TextEncoder().encode(text).length > 2048)
    return "This message exceeds Kick’s size limit. Shorten it and try again.";
}
/** Provider limits are part of the same boundary schema as the payload variants. */
function liveCommandError(command: LiveCommand): string | undefined {
  switch (command.action) {
    case "settings":
      if (
        command.provider !== command.settings.provider ||
        command.provider !== command.baseline.provider
      )
        return "Stream settings belong to a different provider.";
      if (
        command.settings.provider === "kick" &&
        command.baseline.provider === "kick" &&
        (command.settings.language !== command.baseline.language ||
          command.settings.mature !== command.baseline.mature)
      )
        return "Manage Kick language and mature content in the Kick dashboard.";
      if (
        command.settings.provider === "youtube" &&
        command.baseline.provider === "youtube" &&
        command.settings.videoId !== command.baseline.videoId
      )
        return "The broadcast target cannot change while editing.";
      return streamSettingsError(command.settings);
    case "send":
      return (
        kickReplyTargetError(command, true) ??
        chatTextError(command.provider, command.text)
      );
    case "description":
      return youtubeMetadataError({ description: command.description });
    case "title-description":
      return youtubeMetadataError({
        title: command.text,
        description: command.description,
      });
    case "title":
      if (command.provider === "youtube")
        return youtubeMetadataError({ title: command.text });
      if (
        !command.text.trim() ||
        Array.from(command.text).length > titleLimits[command.provider]
      )
        return "Enter a shorter stream title.";
      return undefined;
    case "category":
      return /^[1-9]\d*$/.test(command.categoryId) &&
        Number.isSafeInteger(Number(command.categoryId))
        ? undefined
        : "Choose a valid category.";
    case "timeout":
      if (command.provider === "kick")
        return kickTimeoutError(command.duration);
      if (
        !Number.isInteger(command.duration) ||
        command.duration < 60 ||
        command.duration > timeoutLimits[command.provider]
      )
        return "Choose a valid timeout duration.";
      return undefined;
    case "delete":
    case "ban":
    case "unban":
    case "clear":
    case "mode":
      return undefined;
    default:
      return unreachable(command);
  }
}
const timeoutLimits = {
  twitch: 1209600,
  youtube: 86400,
  kick: 604800,
} satisfies Record<AccountProvider, number>;
