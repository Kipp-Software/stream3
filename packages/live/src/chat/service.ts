import {
  kickMessageId,
  type OwnerMessageReference,
  ChatMentionSchema,
  YoutubeModerationIdentitySchema,
  type ChatMessage,
  type ChatPlatform,
  type ChatFragment,
  type ChatBadge,
  type PlatformEvent,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";

import type { ChatAssetCache } from "./assets.ts";
import { authenticatedChatTime, type ChatAuthority } from "./authority.ts";
import { randomUUID } from "node:crypto";
import { projectTwitchBitsUse } from "@stream3/providers/twitch-powerup-events";
import {
  projectTwitchCustomPowerUp,
  projectTwitchAutomaticReward,
} from "@stream3/providers/twitch-automatic-powerup-events";
import { projectTwitchCustomReward } from "@stream3/providers/twitch-reward-events";

export const richYoutubeChatTypes = new Set([
  "superChatEvent",
  "superStickerEvent",
  "newSponsorEvent",
  "memberMilestoneChatEvent",
  "membershipGiftingEvent",
  "giftMembershipReceivedEvent",
  "giftEvent",
]);
const twitchNoticeTypes = new Set([
  "channel.bits.use",
  "channel.custom_power_up_redemption.add",
  "channel.channel_points_automatic_reward_redemption.add",
  "channel.channel_points_custom_reward_redemption.add",
]);
export const richChatEventTypes = new Set([
  ...richYoutubeChatTypes,
  ...twitchNoticeTypes,
]);
export const chatEventTypes = new Set([
  ...richChatEventTypes,
  "channel.chat.notification",
  "channel.chat.message",
  "channel.chat.message_delete",
  "channel.chat.clear",
  "channel.chat.clear_user_messages",
  "textMessageEvent",
  "tombstone",
  "messageDeletedEvent",
  "userBannedEvent",
  "chat.message.sent",
  "moderation.banned",
]);
const text = (value: unknown, max = 2000) =>
  typeof value === "string" ? value.slice(0, max) : "";
const id = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value)
    ? String(value)
    : text(value, 200);
const youtubeId = (value: unknown) =>
  Schema.is(YoutubeModerationIdentitySchema)(value) ? value : undefined;
const username = (value: unknown) =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 100 &&
  !/[\s\p{Cc}]/u.test(value)
    ? value
    : undefined;
const color = (value: unknown) =>
  /^#[a-f0-9]{6}$/i.test(String(value)) ? String(value) : undefined;
const emoteTemplate =
  "https://static-cdn.jtvnw.net/emoticons/v2/{{id}}/{{format}}/{{theme_mode}}/{{scale}}";

export class ChatFeed {
  private messages: ChatMessage[] = [];
  private readonly authenticated = new WeakMap<
    ChatMessage,
    {
      current: ChatAuthority["isCurrent"];
      reference: OwnerMessageReference;
    }
  >();
  private readonly staged = new Map<string, ChatMessage>();
  private expiresAt = Infinity;
  private receipts = new Set<string>();
  private deleted = new Set<string>();
  private clears = new Map<string, number>();
  private listeners = new Set<() => void>();
  constructor(
    readonly assets: ChatAssetCache,
    readonly now = Date.now,
  ) {}
  snapshot() {
    if (this.now() >= this.expiresAt) {
      this.messages = this.messages.filter(
        (message) => this.now() - message.receivedAt < 3600000,
      );
      this.expiresAt = Math.min(
        Infinity,
        ...this.messages.map((message) => message.receivedAt + 3600000),
      );
    }
    return this.messages;
  }
  message(id: string) {
    return this.snapshot().find((message) => message.id === id);
  }
  // An admitted command can run before the display commit. Stage only the
  // authenticated provider projection, never author-supplied action fields.
  stageMessage(
    event: PlatformEvent,
    message?: ChatMessage,
    authority?: ChatAuthority,
  ) {
    if (
      !message ||
      !authority ||
      !authority.isCurrent() ||
      event.test ||
      !message.providerMessageId ||
      !authority.accountId ||
      this.staged.size >= 200 ||
      this.staged.has(message.id) ||
      this.message(message.id) ||
      !this.eligible(message)
    )
      return;
    try {
      authenticatedChatTime(event, message, authority);
    } catch {
      // Some raw provider facts can be stored even when display chat has a
      // repaired timestamp or truncated identity. They confer no authority.
      return;
    }
    this.authenticated.set(message, {
      current: () => authority.isCurrent(),
      reference: {
        id: message.id,
        provider: message.platform,
        accountId: authority.accountId,
        channelId: message.channelId,
        messageId: message.providerMessageId,
        authorId: message.authorId,
        token: randomUUID(),
      },
    });
    this.staged.set(message.id, message);
    return {
      [Symbol.dispose]: () => {
        if (this.staged.get(message.id) === message)
          this.staged.delete(message.id);
        if (!this.messages.includes(message))
          this.authenticated.delete(message);
      },
    };
  }
  private eligible(message: ChatMessage) {
    const prefix = message.platform + ":" + message.channelId + ":";
    return (
      !this.deleted.has(message.id) &&
      message.timestamp > (this.clears.get(prefix) ?? 0) &&
      message.timestamp > (this.clears.get(prefix + message.authorId) ?? 0) &&
      this.now() - message.timestamp <= 60000
    );
  }
  private trusted(message: ChatMessage | undefined) {
    if (!message) return;
    const evidence = this.authenticated.get(message);
    if (!evidence?.current()) return;
    return { message, reference: evidence.reference };
  }
  ownerMessage(id: string) {
    return this.trusted(this.message(id));
  }
  ownerMessages() {
    return this.snapshot().flatMap((message) => {
      const current = this.trusted(message);
      return current ? [current] : [];
    });
  }
  authorizedMessage(
    provider: ChatPlatform,
    channelId: string,
    messageId: string,
  ) {
    const id = provider + ":" + channelId + ":" + messageId;
    const staged = this.staged.get(id);
    const entry =
      staged && this.eligible(staged)
        ? this.trusted(staged)
        : this.ownerMessage(id);
    if (
      entry &&
      entry.reference.provider === provider &&
      entry.reference.channelId === channelId &&
      entry.reference.messageId === messageId
    )
      return entry;
  }
  wasDeleted(id: string) {
    return this.deleted.has(id);
  }
  latestAuthorMessage(target: ChatMessage) {
    let latest = target;
    for (const row of [...this.snapshot(), ...this.staged.values()]) {
      if (
        // Provider timestamps can tie across a role change. The retained
        // feed is stable in arrival order and staged rows follow it.
        row.timestamp >= latest.timestamp &&
        row.platform === target.platform &&
        row.channelId === target.channelId &&
        row.authorId === target.authorId &&
        this.trusted(row)
      )
        latest = row;
    }
    return latest;
  }
  moderate(effect: {
    platform: ChatPlatform;
    channelId: string;
    messageId?: string;
    userId?: string;
  }) {
    const prefix = `${effect.platform}:${effect.channelId}:`;
    if (effect.messageId) remember(this.deleted, prefix + effect.messageId);
    else this.clears.set(prefix + (effect.userId ?? ""), this.now());
    if (this.clears.size > 5000)
      this.clears.delete(this.clears.keys().next().value!);
    this.messages = this.messages.filter(
      (message) =>
        !(
          message.platform === effect.platform &&
          message.channelId === effect.channelId &&
          (effect.messageId
            ? message.id === prefix + effect.messageId
            : !effect.userId || message.authorId === effect.userId)
        ),
    );
    this.changed();
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private changed() {
    this.expiresAt = Math.min(
      Infinity,
      ...this.messages.map((message) => message.receivedAt + 3600000),
    );
    for (const listener of this.listeners) listener();
  }
  reset(platform: ChatPlatform) {
    for (const [id, row] of this.staged) {
      if (row.platform !== platform) continue;
      this.authenticated.delete(row);
      this.staged.delete(id);
    }
    this.messages = this.messages.filter(
      (message) => message.platform !== platform,
    );
    // A view/account reconnect is not permission to replay deleted history.
    // Channel-qualified receipts and moderation remain bounded by their owners.
    this.changed();
  }
  /** Normalize command candidates before durable admission; reuse the same projection for display. */
  prepareCommand(event: PlatformEvent): ChatMessage | undefined {
    if (
      event.test ||
      ![
        "channel.chat.message",
        "textMessageEvent",
        "chat.message.sent",
      ].includes(event.type)
    )
      return;
    const payload = event.payload as any;
    if (!payload || typeof payload !== "object") return;
    if (!["twitch", "youtube", "kick"].includes(event.sourceId)) return;
    const platform = event.sourceId as ChatPlatform;
    const channel =
      platform === "twitch"
        ? id(payload.broadcaster_user_id)
        : platform === "kick"
          ? id(payload.broadcaster?.user_id)
          : youtubeId(payload.snippet?.liveChatId);
    return channel
      ? this.normalize(platform, channel, payload, event.observedAt)
      : undefined;
  }
  ingest(event: PlatformEvent, prepared?: ChatMessage): boolean {
    if (
      !chatEventTypes.has(event.type) ||
      !["twitch", "youtube", "kick"].includes(event.sourceId)
    )
      return false;
    const platform = event.sourceId as ChatPlatform;
    if (event.test) return true;
    const receipt = `${platform}:${event.type}:${event.id}`;
    if (this.receipts.has(receipt)) return true;
    remember(this.receipts, receipt);
    const payload = event.payload as any;
    if (!payload || typeof payload !== "object") return true;
    const channelId =
      platform === "twitch"
        ? id(payload.broadcaster_user_id)
        : platform === "kick"
          ? id(payload.broadcaster?.user_id)
          : youtubeId(payload.snippet?.liveChatId);
    if (!channelId) return true;
    const prefix = `${platform}:${channelId}:`;
    if (
      [
        "channel.chat.message_delete",
        "messageDeletedEvent",
        "tombstone",
      ].includes(event.type)
    ) {
      const rawTarget =
        payload.message_id ??
        payload.snippet?.messageDeletedDetails?.deletedMessageId ??
        payload.id;
      const target =
        platform === "youtube" ? youtubeId(rawTarget) : id(rawTarget);
      if (!target) return true;
      remember(this.deleted, prefix + target);
      this.messages = this.messages.filter(
        (message) => message.id !== prefix + target,
      );
      this.changed();
      return true;
    }
    if (
      [
        "channel.chat.clear",
        "channel.chat.clear_user_messages",
        "userBannedEvent",
        "moderation.banned",
      ].includes(event.type)
    ) {
      const user =
        event.type === "channel.chat.clear"
          ? ""
          : platform === "youtube"
            ? youtubeId(
                payload.snippet?.userBannedDetails?.bannedUserDetails
                  ?.channelId,
              )
            : id(
                payload.target_user_id ??
                  payload.snippet?.userBannedDetails?.bannedUserDetails
                    ?.channelId ??
                  payload.banned_user?.user_id,
              );
      if (event.type !== "channel.chat.clear" && !user) return true;
      const at = Number.isFinite(event.observedAt)
        ? event.observedAt
        : this.now();
      this.clears.set(
        prefix + user,
        Math.max(this.clears.get(prefix + user) ?? 0, at),
      );
      if (this.clears.size > 5000)
        this.clears.delete(this.clears.keys().next().value!);
      this.messages = this.messages.filter(
        (message) =>
          !(
            message.platform === platform &&
            message.channelId === channelId &&
            (!user || message.authorId === user) &&
            message.timestamp <= at
          ),
      );
      this.changed();
      return true;
    }
    const message =
      prepared ??
      (platform === "twitch" && twitchNoticeTypes.has(event.type)
        ? this.twitchNotice(event, channelId)
        : this.normalize(platform, channelId, payload, event.observedAt));
    if (
      !message ||
      !this.eligible(message) ||
      this.messages.some((item) => item.id === message.id)
    )
      return true;
    this.messages = [...this.snapshot(), message]
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-200);
    this.changed();
    return true;
  }
  private twitchNotice(
    event: PlatformEvent,
    channelId: string,
  ): ChatMessage | undefined {
    try {
      const activity =
        event.type === "channel.bits.use"
          ? (() => {
              const result = projectTwitchBitsUse(
                event.payload,
                event.observedAt,
              );
              return result.kind === "selected" ? result.activity : undefined;
            })()
          : event.type === "channel.custom_power_up_redemption.add"
            ? projectTwitchCustomPowerUp(event.payload, event.observedAt)
            : event.type ===
                "channel.channel_points_automatic_reward_redemption.add"
              ? projectTwitchAutomaticReward(event.payload, event.observedAt)
              : projectTwitchCustomReward(
                  "channel.channel_points_custom_reward_redemption.add",
                  event.payload,
                  event.observedAt,
                );
      if (!activity?.actor || !activity.name) return;
      const label = activity.type === "power_up" ? "Power-up" : "Reward";
      return {
        id: `twitch:${channelId}:notice:${event.type}:${event.id}`,
        platform: "twitch",
        channelId,
        authorId: activity.actor.userId,
        author: activity.name,
        badges: [{ kind: "event", label }],
        fragments: [
          {
            text: `${label}: ${activity.level ?? "Redeemed"}${activity.message ? ` — ${activity.message}` : ""}`.slice(
              0,
              2000,
            ),
          },
        ],
        timestamp: event.observedAt,
        receivedAt: this.now(),
      };
    } catch {
      // The durable activity intake owns malformed-event diagnostics; display must not prevent it.
      return;
    }
  }
  private normalize(
    platform: ChatPlatform,
    channelId: string,
    payload: any,
    observedAt: number,
  ): ChatMessage | undefined {
    let providerMessageId: string | undefined;
    let providerUsername: string | undefined;
    let messageId = "",
      authorId = "",
      author = "",
      nameColor: string | undefined;
    let badges: ChatBadge[] = [],
      fragments: ChatFragment[] = [];
    let timestamp = observedAt;
    if (platform === "twitch") {
      messageId = id(payload.message_id);
      if (
        typeof payload.message_id === "string" &&
        payload.message_id.length <= 200
      )
        providerMessageId = payload.message_id;
      authorId = id(payload.chatter_user_id);
      author = text(payload.chatter_user_name, 100);
      providerUsername = username(payload.chatter_user_login);
      nameColor = color(payload.color);
      badges = (Array.isArray(payload.badges) ? payload.badges : [])
        .slice(0, 8)
        .map((badge: any) => ({
          label: text(badge.set_id, 40),
          kind: text(badge.set_id, 40),
          image: this.asset(
            payload.chatAssets?.badges?.[`${badge.set_id}/${badge.id}`],
          ),
        }));
      fragments = (
        Array.isArray(payload.message?.fragments)
          ? payload.message.fragments
          : []
      )
        .slice(0, 200)
        .map((fragment: any): ChatFragment => {
          const label = text(fragment.text);
          if (fragment.type === "mention") {
            const mention = {
              userId: fragment.mention?.user_id,
              username: fragment.mention?.user_login,
              name: fragment.mention?.user_name,
            };
            if (Schema.is(ChatMentionSchema)(mention))
              return { text: label, mention };
          }
          if (
            fragment.type === "emote" &&
            /^[a-zA-Z0-9_-]{1,150}$/.test(String(fragment.emote?.id))
          ) {
            const template =
              typeof payload.chatAssets?.template === "string"
                ? payload.chatAssets.template
                : emoteTemplate;
            const url = (format: string) =>
              template
                .replace("{{id}}", fragment.emote.id)
                .replace("{{format}}", format)
                .replace("{{theme_mode}}", "dark")
                .replace("{{scale}}", "3.0");
            const animated =
              fragment.emote.format?.includes("animated") === true;
            return {
              text: label,
              ...(payload.message_type === "power_ups_gigantified_emote"
                ? { size: "gigantified" as const }
                : {}),
              animated,
              image: this.asset(url(animated ? "animated" : "static")),
              staticImage: this.asset(url("static")),
            };
          }
          if (fragment.type === "cheermote") {
            const tier =
              payload.chatAssets?.cheers?.[
                `${String(fragment.cheermote?.prefix).toLowerCase()}/${fragment.cheermote?.tier}`
              ];
            return {
              text: label,
              suffix:
                Number.isSafeInteger(fragment.cheermote?.bits) &&
                fragment.cheermote.bits > 0
                  ? String(fragment.cheermote.bits)
                  : undefined,
              image: this.asset(tier?.animated ?? tier?.static),
              staticImage: this.asset(tier?.static),
              animated: !!tier?.animated,
            };
          }
          if (fragment.type === "gif")
            return {
              text: label,
              image: this.asset(fragment.gif?.url),
              animated: true,
            };
          return { text: label };
        });
      if (!fragments.length)
        fragments = [{ text: text(payload.message?.text) }];
    } else if (platform === "youtube") {
      messageId = youtubeId(payload.id) ?? "";
      providerMessageId = messageId || undefined;
      const detailsId = payload.authorDetails?.channelId,
        snippetId = payload.snippet?.authorChannelId;
      if (
        (detailsId !== undefined && !youtubeId(detailsId)) ||
        (snippetId !== undefined && !youtubeId(snippetId)) ||
        (detailsId !== undefined &&
          snippetId !== undefined &&
          detailsId !== snippetId)
      )
        return;
      authorId = youtubeId(detailsId ?? snippetId) ?? "";
      author = text(payload.authorDetails?.displayName, 100);
      const details = payload.authorDetails ?? {};
      badges = [
        [details.isChatOwner, "Owner"],
        [details.isChatModerator, "Moderator"],
        [details.isChatSponsor, "Member"],
        [details.isVerified, "Verified"],
      ]
        .filter(([enabled]) => enabled)
        .map(([, label]) => ({
          label: String(label),
          kind: String(label).toLowerCase(),
        }));
      fragments = [
        {
          text: text(
            payload.snippet?.textMessageDetails?.messageText ??
              payload.snippet?.displayMessage,
          ),
        },
      ];
      timestamp = Date.parse(payload.snippet?.publishedAt);
    } else {
      messageId = id(payload.message_id);
      if (
        typeof payload.message_id === "string" &&
        payload.message_id.length <= 200 &&
        (platform !== "kick" || kickMessageId(payload.message_id))
      )
        providerMessageId = payload.message_id;
      authorId = id(payload.sender?.user_id);
      author = text(payload.sender?.username, 100);
      providerUsername = username(payload.sender?.username);
      nameColor = color(payload.sender?.identity?.username_color);
      badges = (
        Array.isArray(payload.sender?.identity?.badges)
          ? payload.sender.identity.badges
          : []
      )
        .slice(0, 8)
        .map((badge: any) => ({
          label: text(badge.text ?? badge.type, 40),
          kind: text(badge.type, 40),
        }));
      if (payload.sender?.is_verified)
        badges.push({ label: "Verified", kind: "verified" });
      const content = text(payload.content);
      let start = 0;
      for (const match of content.matchAll(
        /\[emote:(\d{1,20}):([^\]]{1,100})\]/g,
      )) {
        if (match.index! > start)
          fragments.push({ text: content.slice(start, match.index) });
        fragments.push({
          text: match[2],
          image: this.asset(
            `https://files.kick.com/emotes/${match[1]}/fullsize`,
          ),
          animated: true,
        });
        start = match.index! + match[0].length;
      }
      if (start < content.length)
        fragments.push({ text: content.slice(start) });
      timestamp = Date.parse(payload.created_at);
    }
    if (!messageId || !author || !fragments.length) return;
    let remaining = 2000;
    fragments = fragments
      .slice(0, 200)
      .map((fragment) => {
        const value = { ...fragment, text: fragment.text.slice(0, remaining) };
        remaining -= value.text.length;
        return value;
      })
      .filter((fragment) => fragment.text);
    if (!Number.isFinite(timestamp) || timestamp > this.now() + 10000)
      timestamp = this.now();
    const parent =
      platform === "twitch"
        ? payload.reply?.parent_message_id
        : platform === "kick"
          ? payload.replies_to?.message_id
          : undefined;
    return {
      id: `${platform}:${channelId}:${messageId}`,
      ...(typeof parent === "string" && parent && parent.length <= 200
        ? { replyTo: `${platform}:${channelId}:${parent}` }
        : {}),
      ...(providerMessageId ? { providerMessageId } : {}),
      ...(providerUsername ? { username: providerUsername } : {}),
      platform,
      channelId,
      authorId,
      author,
      color: nameColor,
      badges,
      fragments,
      timestamp,
      receivedAt: this.now(),
    };
  }
  private asset(value: unknown) {
    return typeof value === "string" ? this.assets.register(value) : undefined;
  }
}
function remember(set: Set<string>, key: string) {
  set.add(key);
  if (set.size > 5000) set.delete(set.values().next().value!);
}
