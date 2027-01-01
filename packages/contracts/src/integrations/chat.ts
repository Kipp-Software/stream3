import type { ChatNamePaint } from "./chat-paint";
import type { Activity } from "../media/alerts";
import type { SourceConfig } from "./metrics";
import * as Schema from "effect/Schema";

export const chatPlatforms = ["twitch", "youtube", "kick"] as const;
export type ChatPlatform = (typeof chatPlatforms)[number];
// This order also resolves name collisions between enabled providers.
export const emoteProviders = ["7tv", "bttv", "ffz"] as const;
export type EmoteProvider = (typeof emoteProviders)[number];
export const emoteProviderNames = {
  "7tv": "7TV",
  bttv: "BetterTTV",
  ffz: "FrankerFaceZ",
};
export function overlayEmoteProviders(
  overlay?: {
    layers: readonly {
      kind: string;
      visible: boolean;
      chat?: { emoteProviders?: readonly EmoteProvider[] };
    }[];
  } | null,
) {
  return emoteProviders.filter((provider) =>
    overlay?.layers.some(
      (layer) =>
        layer.kind === "chat" &&
        layer.visible &&
        layer.chat?.emoteProviders?.includes(provider),
    ),
  );
}
export const ChatSettingsSchema = Schema.Struct({
  externalSources: Schema.optional(
    Schema.Array(Schema.String.check(Schema.isMaxLength(100))).check(
      Schema.isMaxLength(64),
    ),
  ),
  platforms: Schema.Array(Schema.Literals(chatPlatforms)),
  maxMessages: Schema.Number,
  lifetimeSeconds: Schema.Number,
  layout: Schema.Literals(["inline", "stacked"]),
  direction: Schema.Literals(["bottom", "top"]),
  showPlatform: Schema.Boolean,
  showBadges: Schema.Boolean,
  showTimestamp: Schema.Boolean,
  useNameColors: Schema.Boolean,
  animatedEmotes: Schema.Boolean,
  emoteProviders: Schema.Array(Schema.Literals(emoteProviders)),
  emoteSize: Schema.Number,
  gap: Schema.Number,
  padding: Schema.Number,
  messageBackground: Schema.String,
  scrollBehavior: Schema.Literals(["jump", "smooth"]),
  scrollDurationMs: Schema.Number,
  entryAnimation: Schema.Literals(["none", "fade", "slide"]),
});
export type ChatSettings = Schema.Schema.Type<typeof ChatSettingsSchema>;
export const defaultChatSettings = (): ChatSettings => ({
  platforms: [...chatPlatforms],
  maxMessages: 50,
  lifetimeSeconds: 0,
  layout: "inline",
  direction: "bottom",
  showPlatform: false,
  showBadges: true,
  showTimestamp: false,
  useNameColors: true,
  animatedEmotes: true,
  emoteProviders: [...emoteProviders],
  emoteSize: 32,
  gap: 4,
  padding: 0,
  messageBackground: "transparent",
  scrollBehavior: "smooth",
  scrollDurationMs: 150,
  entryAnimation: "none",
});
export type ChatEmoteAsset = {
  image?: string;
  staticImage?: string;
  animated?: boolean;
};
export const ChatMentionSchema = Schema.Struct({
  userId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
  username: Schema.String.check(Schema.isPattern(/^[a-z0-9_]{1,25}$/)),
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
});
export type ChatFragment = ChatEmoteAsset & {
  /** Provider-supplied identity; never inferred from display text. */
  mention?: typeof ChatMentionSchema.Type;
  size?: "gigantified";
  text: string;
  suffix?: string;
  emotes?: Partial<Record<EmoteProvider, ChatEmoteAsset>>;
};
export type ChatBadge = { label: string; image?: string; kind?: string };
export type ChatMessage = {
  id: string;
  /** Channel-qualified provider parent ID, never the private quoted body. */
  replyTo?: string;
  providerMessageId?: string;
  platform: ChatPlatform;
  channelId: string;
  authorId: string;
  /** Complete provider username, distinct from the display name; unavailable on YouTube. */
  username?: string;
  author: string;
  color?: string;
  namePaint?: ChatNamePaint;
  badges: ChatBadge[];
  fragments: ChatFragment[];
  timestamp: number;
  receivedAt: number;
};
export function validateChatSettings(value: ChatSettings) {
  if (new Set(value.emoteProviders).size !== value.emoteProviders.length)
    throw new Error("Choose emote providers without duplicates");
  if (
    (!value.platforms.length && !value.externalSources?.length) ||
    new Set(value.platforms).size !== value.platforms.length
  )
    throw new Error("Choose at least one chat platform without duplicates");
  for (const [number, min, max] of [
    [value.maxMessages, 1, 100],
    [value.lifetimeSeconds, 0, 3600],
    [value.emoteSize, 12, 128],
    [value.gap, 0, 80],
    [value.padding, 0, 100],
    [value.scrollDurationMs, 50, 500],
  ])
    if (!Number.isInteger(number) || number < min || number > max)
      throw new Error("Chat settings are outside supported limits");
  if (
    !/^(#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?|transparent)$/.test(
      value.messageBackground,
    )
  )
    throw new Error("Invalid chat message background");
}
export const ExternalChatRowSchema = Schema.Struct({
  kind: Schema.Literals(["message", "notice"]),
  id: Schema.String,
  timestamp: Schema.Number,
  author: Schema.String,
  source: Schema.String,
  label: Schema.String,
  body: Schema.String,
});
export type ExternalChatRow = typeof ExternalChatRowSchema.Type;
export function externalChatRows(
  activity: readonly Activity[],
  sources: readonly SourceConfig[],
): ExternalChatRow[] {
  const definitions = new Map(
    sources
      .filter((s) => s.enabled && s.kind === "custom")
      .flatMap((s) =>
        (s.eventDefinitions ?? [])
          .filter((d) => d.chatDisplay)
          .map((d) => [JSON.stringify([s.id, d.type]), d] as const),
      ),
  );
  if (!definitions.size) return [];
  return activity.flatMap((event) => {
    if (
      event.test ||
      event.origin !== "live" ||
      event.platform !== "custom" ||
      !event.sourceId
    )
      return [];
    const def = definitions.get(
      JSON.stringify([event.sourceId, event.providerType]),
    );
    if (!def?.chatDisplay) return [];
    return [
      {
        kind: def.chatDisplay,
        id: "external:" + event.id,
        timestamp: Date.parse(event.createdAt),
        author: event.name,
        source: event.sourceId,
        label: def.label,
        body:
          def.chatDisplay === "message"
            ? (event.message ?? event.detail)
            : [event.detail, event.message].filter(Boolean).join(" · "),
      },
    ];
  });
}
const windows = new WeakMap<ChatMessage[], Map<string, ChatMessage[]>>();
export function visibleChatMessages(
  messages: ChatMessage[],
  settings: ChatSettings,
  now: number,
) {
  let cache = windows.get(messages);
  if (!cache) {
    cache = new Map();
    windows.set(messages, cache);
  }
  const key = JSON.stringify([
    settings.platforms,
    settings.maxMessages,
    settings.lifetimeSeconds,
    settings.direction,
    settings.lifetimeSeconds ? now : 0,
  ]);
  const previous = cache.get(key);
  if (previous) return previous;
  const selected = messages
    .filter(
      (message) =>
        settings.platforms.includes(message.platform) &&
        (!settings.lifetimeSeconds ||
          now - message.receivedAt < settings.lifetimeSeconds * 1000),
    )
    .slice(-settings.maxMessages);
  const result = settings.direction === "top" ? selected.reverse() : selected;
  if (cache.size >= 256) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}
export const chatAssetHosts = [
  "static-cdn.jtvnw.net",
  "d3aqoihi2n8ty8.cloudfront.net",
  "files.kick.com",
  "cdn.7tv.app",
  "cdn.betterttv.net",
  "cdn.frankerfacez.com",
] as const;
export function isChatAssetUrl(url: string): boolean {
  if (url.length > 2048) return false;
  try {
    const value = new URL(url);
    return (
      value.protocol === "https:" &&
      (chatAssetHosts as readonly string[]).includes(value.hostname) &&
      !value.port &&
      !value.username &&
      !value.password &&
      !value.search &&
      !value.hash
    );
  } catch {
    return false;
  }
}
