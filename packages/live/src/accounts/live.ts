import { twitchChatModeBody } from "./twitch-chat-mode.ts";
import * as Schema from "effect/Schema";
import { decodeProvider } from "@stream3/providers/accounts";
import {
  liveProviders,
  twitch,
  json,
  url,
  type AccountRequest,
} from "./provider-live.ts";
import { getStreamSettings, updateStreamSettings } from "./stream-settings.ts";
import { randomUUID } from "node:crypto";
import {
  liveCapabilities,
  unreachable,
  type AccountConnection,
  type ChatMessage,
  type LiveCommand,
  type LiveResult,
  type StreamCategory,
} from "@stream3/contracts";

type Request = AccountRequest;
export class MetadataBusyError extends Error {
  constructor() {
    super(
      "Stream details are already being saved. Wait, then reload before trying again.",
    );
  }
}
export type ModerationEffect = {
  platform: ChatMessage["platform"];
  channelId: string;
  messageId?: string;
  userId?: string;
};

/** Provider payloads stay here; credentials and account lifetime belong to Accounts. */
export class LiveAccounts {
  constructor(
    private readonly youtubeBroadcast: () =>
      | { id: string; chatId?: string }
      | undefined = () => undefined,
  ) {}
  private undos = new Map<
    string,
    {
      accountId: string;
      provider: AccountConnection["provider"];
      userId: string;
      channelId: string;
      banId?: string;
      expires: number;
    }
  >();
  async categories(
    account: AccountConnection,
    query: string,
    region: string,
    request: Request,
  ): Promise<{ categories: StreamCategory[] }> {
    const term = query.trim();
    if (account.provider !== "youtube" && term.length < 3)
      return { categories: [] };
    return {
      categories: await liveProviders[account.provider].categories(
        term,
        region,
        request,
      ),
    };
  }
  settings(account: AccountConnection, request: Request) {
    return getStreamSettings(account, request, this.youtubeBroadcast()?.id);
  }
  async status(account: AccountConnection, request: Request) {
    if (account.provider !== "twitch") return { modes: null };
    const result = decodeProvider(
      Schema.Struct({
        data: Schema.Array(
          Schema.Struct({
            slow_mode: Schema.Boolean,
            follower_mode: Schema.Boolean,
            subscriber_mode: Schema.Boolean,
            emote_mode: Schema.Boolean,
          }),
        ),
      }),
      await request(
        url(`${twitch}/chat/settings`, { broadcaster_id: account.accountId! }),
      ),
    );
    const settings = result.data?.[0];
    if (!settings) throw new Error("Chat settings are unavailable.");
    return {
      modes: {
        slow: settings.slow_mode,
        followers: settings.follower_mode,
        subscribers: settings.subscriber_mode,
        emotes: settings.emote_mode,
      },
    };
  }
  private updating = new Set<AccountConnection["provider"]>();
  /** One metadata lease per connected provider, retained through actual work. */
  async withMetadata<T>(
    provider: AccountConnection["provider"],
    execute: () => Promise<T>,
  ): Promise<T> {
    if (this.updating.has(provider)) throw new MetadataBusyError();
    this.updating.add(provider);
    try {
      return await execute();
    } finally {
      this.updating.delete(provider);
    }
  }
  execute(
    account: AccountConnection,
    c: LiveCommand,
    request: Request,
    target?: ChatMessage,
    checkModeration?: () => void,
    beforeModeration?: (userId: string) => Promise<void>,
    moderatorId?: string,
  ): Promise<LiveResult & { effect?: ModerationEffect }> {
    const execute = () =>
      this.executeCommand(
        account,
        c,
        request,
        target,
        checkModeration,
        beforeModeration,
        moderatorId,
      );
    return account.provider !== "youtube" &&
      [
        "settings",
        "title",
        "category",
        "description",
        "title-description",
      ].includes(c.action)
      ? this.withMetadata(account.provider, execute)
      : execute();
  }
  private async executeCommand(
    account: AccountConnection,
    c: LiveCommand,
    request: Request,
    target?: ChatMessage,
    checkModeration?: () => void,
    beforeModeration?: (userId: string) => Promise<void>,
    moderatorId?: string,
  ): Promise<LiveResult & { effect?: ModerationEffect }> {
    if (
      account.provider !== c.provider ||
      !account.accountId ||
      account.status !== "connected"
    )
      throw new Error("Connect this platform in Connections first.");
    if (c.provider !== "twitch" && ["clear", "mode"].includes(c.action))
      throw new Error(`This chat action is not supported on ${c.provider}.`);
    if (!liveCapabilities(account)[c.action])
      throw new Error(
        "Reconnect this account in Connections to allow this action.",
      );
    if (c.action === "settings") {
      await updateStreamSettings(
        account,
        c.baseline,
        c.settings,
        request,
        this.youtubeBroadcast()?.id,
      );
      return { ok: true };
    }
    const id = account.accountId;
    const q = { broadcaster_id: id, moderator_id: id };
    let chatId = id;
    let video: { id: string; chatId?: string } | undefined;
    if (c.provider === "youtube") {
      video = this.youtubeBroadcast();
      if (
        !video ||
        (!video.chatId &&
          !["title", "category", "description", "title-description"].includes(
            c.action,
          ))
      )
        throw new Error("YouTube chat opens when your broadcast is live.");
      chatId = video.chatId ?? id;
    }
    if (c.action === "delete") {
      if (
        !target ||
        target.id !== c.target ||
        target.platform !== c.provider ||
        target.channelId !== chatId ||
        !target.id.startsWith(`${c.provider}:${chatId}:`) ||
        !target.id.slice(`${c.provider}:${chatId}:`.length).trim()
      )
        throw new Error(
          "This message is no longer in your current channel. Refresh chat.",
        );
    }
    const messageId = target?.id.slice(`${c.provider}:${chatId}:`.length);
    const adapter = liveProviders[c.provider];
    const context = {
      accountId: id,
      channelId: chatId,
      moderatorId,
      videoId: video?.id,
      request,
    };
    if (c.action === "send")
      return { ok: true, messageId: await adapter.send(context, c.text) };
    if (c.action === "delete") {
      await adapter.remove(context, messageId!);
      return {
        ok: true,
        effect: {
          platform: c.provider,
          channelId: chatId,
          messageId: messageId!,
        },
      };
    }
    if (c.action === "timeout" || c.action === "ban" || c.action === "unban") {
      const selected = this.prepareModeration(account, c, target);
      if (beforeModeration) await beforeModeration(selected.userId);
      checkModeration?.();
      let banId: string | undefined;
      if (c.action === "unban")
        await adapter.unban(context, {
          userId: selected.userId,
          banId: selected.banId,
        });
      else
        banId = await adapter.ban(
          context,
          selected.userId,
          c.action === "timeout" ? c.duration : undefined,
        );
      checkModeration?.();
      return selected.acknowledge(true, banId);
    }
    if (c.action === "clear")
      throw new Error(
        "Twitch chat clearing must use the account-owned operation.",
      );

    if (c.action === "mode") {
      await request(
        url(`${twitch}/chat/settings`, q),
        json("PATCH", twitchChatModeBody(c.mode, c.enabled).body),
      );
      return { ok: true };
    }
    if (
      c.action === "title" ||
      c.action === "category" ||
      c.action === "description" ||
      c.action === "title-description"
    ) {
      const result = await adapter.metadata(context, c);
      return { ok: true, ...result };
    }
    return unreachable(c);
  }
  prepareModeration(
    account: AccountConnection,
    command: Extract<LiveCommand, { action: "ban" | "timeout" | "unban" }>,
    target?: ChatMessage,
  ) {
    if (
      account.provider !== command.provider ||
      !account.accountId ||
      account.status !== "connected"
    )
      throw new Error("Connect this platform in Connections first.");
    if (!liveCapabilities(account)[command.action])
      throw new Error(
        "Reconnect this account in Connections to allow this action.",
      );
    const provider = command.provider;
    const accountId = account.accountId;
    const targetKey = command.target;
    const channelId =
      account.provider === "youtube"
        ? this.youtubeBroadcast()?.chatId
        : account.accountId;
    if (!channelId)
      throw new Error("YouTube chat opens when your broadcast is live.");
    if (command.action === "unban") {
      const entry = this.undos.get(targetKey);
      if (
        !entry ||
        entry.expires < Date.now() ||
        entry.provider !== command.provider ||
        entry.accountId !== account.accountId ||
        entry.channelId !== channelId
      )
        throw new Error("This moderation action can no longer be undone here.");
      return {
        userId: entry.userId,
        channelId,
        banId: entry.banId,
        acknowledge: (
          _current: boolean,
          _banId?: string,
        ): LiveResult & { effect?: ModerationEffect } => {
          if (this.undos.get(targetKey) === entry) this.undos.delete(targetKey);
          return { ok: true };
        },
      };
    }
    if (
      !target ||
      target.id !== command.target ||
      target.platform !== command.provider ||
      target.channelId !== channelId ||
      !target.id.startsWith(`${command.provider}:${channelId}:`)
    )
      throw new Error(
        "This message is no longer in your current channel. Refresh chat.",
      );
    if (target.authorId === account.accountId)
      throw new Error("You cannot moderate your own account.");
    const userId = target.authorId;
    return {
      userId,
      channelId,
      banId: undefined,
      acknowledge: (
        current: boolean,
        banId?: string,
      ): LiveResult & { effect?: ModerationEffect } => {
        let undo: string | undefined;
        if (current) {
          undo = randomUUID();
          for (const [key, entry] of this.undos)
            if (entry.expires < Date.now()) this.undos.delete(key);
          this.undos.set(undo, {
            provider,
            accountId,
            userId,
            channelId,
            ...(banId ? { banId } : {}),
            expires: Date.now() + 3600000,
          });
          if (this.undos.size > 200)
            this.undos.delete(this.undos.keys().next().value!);
        }
        return {
          ok: true,
          ...(undo ? { undo } : {}),
          effect: { platform: provider, channelId, userId },
        };
      },
    };
  }
  reset(provider: AccountConnection["provider"]) {
    for (const [key, entry] of this.undos)
      if (entry.provider === provider) this.undos.delete(key);
  }
}
