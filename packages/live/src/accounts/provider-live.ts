import * as Schema from "effect/Schema";
import type {
  AccountProvider,
  LiveCommand,
  StreamCategory,
  LiveResult,
} from "@stream3/contracts";
import { decodeProvider } from "@stream3/providers/accounts";
import { YoutubeModerationIdentitySchema } from "@stream3/contracts";

export type AccountRequest = (
  url: string,
  init?: RequestInit,
) => Promise<unknown>;
export const twitch = "https://api.twitch.tv/helix";
export const youtube = "https://www.googleapis.com/youtube/v3";
export const kick = "https://api.kick.com/public/v1";
export const json = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined
    ? {}
    : {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
});
export const url = (path: string, query: Record<string, string>) =>
  `${path}?${new URLSearchParams(query)}`;
export function numericId(id: string) {
  if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0)
    throw new Error("Invalid Kick account.");
  return Number(id);
}
export const YoutubeBroadcasts = Schema.Struct({
  nextPageToken: Schema.optional(Schema.String),
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      status: Schema.optional(
        Schema.Struct({ lifeCycleStatus: Schema.String }),
      ),
      snippet: Schema.Struct({
        channelId: Schema.String,
        liveChatId: Schema.optional(Schema.String),
      }),
    }),
  ),
});
export const YoutubeSnippet = Schema.Struct({
  channelId: Schema.String,
  title: Schema.String,
  categoryId: Schema.String,
  description: Schema.optional(Schema.String),
  tags: Schema.optional(Schema.Array(Schema.String)),
  defaultLanguage: Schema.optional(Schema.String),
  defaultAudioLanguage: Schema.optional(Schema.String),
});
export const YoutubeVideoSnippet = Schema.Struct({
  id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
  etag: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(512),
    Schema.makeFilter((value) => !/[\r\n]/.test(value)),
  ),
  snippet: YoutubeSnippet,
});
export function assertYoutubeVideo(
  video: { id: string; snippet: { channelId: string } },
  videoId: string,
  accountId: string,
) {
  if (video.id !== videoId || video.snippet.channelId !== accountId)
    throw new Error(
      "Your current broadcast changed. Reload its details before saving.",
    );
}
const Category = Schema.Struct({
  id: Schema.Union([Schema.String, Schema.Number]),
  name: Schema.optional(Schema.String),
  snippet: Schema.optional(
    Schema.Struct({
      title: Schema.String,
      assignable: Schema.optional(Schema.Boolean),
    }),
  ),
});
type MetadataCommand = Extract<
  LiveCommand,
  { action: "title" | "category" | "description" | "title-description" }
>;
type Context = {
  moderatorId?: string;
  accountId: string;
  channelId: string;
  videoId?: string;
  request: AccountRequest;
};
type ProviderLive = {
  categories: (
    term: string,
    region: string,
    request: AccountRequest,
  ) => Promise<StreamCategory[]>;
  send: (context: Context, text: string) => Promise<string>;
  metadata: (
    context: Context,
    command: MetadataCommand,
  ) => Promise<Omit<LiveResult, "ok"> | void>;
  remove: (context: Context, messageId: string) => Promise<unknown>;
  ban: (
    context: Context,
    userId: string,
    duration?: number,
  ) => Promise<string | undefined>;
  unban: (
    context: Context,
    receipt: { userId: string; banId?: string },
  ) => Promise<unknown>;
};
async function categories(
  request: AccountRequest,
  address: string,
  field: "data" | "items",
  term: string,
  assignable = false,
) {
  const rows = decodeProvider(
    Schema.Struct({ [field]: Schema.Array(Schema.Unknown) }),
    await request(address),
  )[field];
  const result: StreamCategory[] = [];
  for (const row of rows) {
    let item: Schema.Schema.Type<typeof Category>;
    try {
      item = decodeProvider(Category, row);
    } catch {
      continue;
    }
    const id = String(item.id);
    const name = assignable ? item.snippet?.title : item.name;
    if (!/^[1-9]\d*$/.test(id) || !name?.trim()) continue;
    if (
      assignable &&
      (!item.snippet?.assignable ||
        !name.toLowerCase().includes(term.toLowerCase()))
    )
      continue;
    if (!result.some((entry) => entry.id === id)) result.push({ id, name });
    if (result.length === 20) break;
  }
  return result;
}
/** Provider protocols are exhaustive; account authority and concurrency stay with LiveAccounts. */
export const liveProviders = {
  twitch: {
    remove: ({ accountId, moderatorId, request }, messageId) =>
      request(
        url(`${twitch}/moderation/chat`, {
          broadcaster_id: accountId,
          moderator_id: moderatorId ?? accountId,
          message_id: messageId,
        }),
        json("DELETE"),
      ),
    async ban({ accountId, moderatorId, request }, userId, duration) {
      await request(
        url(`${twitch}/moderation/bans`, {
          broadcaster_id: accountId,
          moderator_id: moderatorId ?? accountId,
        }),
        json("POST", {
          data: {
            user_id: userId,
            ...(duration === undefined ? {} : { duration }),
          },
        }),
      );
      return undefined;
    },
    unban: ({ accountId, moderatorId, request }, { userId }) =>
      request(
        url(`${twitch}/moderation/bans`, {
          broadcaster_id: accountId,
          moderator_id: moderatorId ?? accountId,
          user_id: userId,
        }),
        json("DELETE"),
      ),
    categories: (term, _region, request) =>
      categories(
        request,
        url(`${twitch}/search/categories`, { query: term, first: "20" }),
        "data",
        term,
      ),
    async send() {
      throw new Error(
        "Twitch chat sends must use the account-owned operation.",
      );
    },
    async metadata() {
      throw new Error(
        "Twitch titles and categories must use the account-owned operation.",
      );
    },
  },
  kick: {
    remove: ({ request }, messageId) =>
      request(`${kick}/chat/${encodeURIComponent(messageId)}`, json("DELETE")),
    async ban() {
      throw new Error("Kick moderation must use the account-owned operation.");
    },
    async unban() {
      throw new Error("Kick moderation must use the account-owned operation.");
    },
    categories: (term, _region, request) =>
      categories(
        request,
        url("https://api.kick.com/public/v2/categories", {
          name: term,
          limit: "20",
        }),
        "data",
        term,
      ),
    async send() {
      throw new Error("Kick messages must use the account-owned operation.");
    },
    async metadata() {
      throw new Error(
        "Kick title/category updates must use the account-owned operation.",
      );
    },
  },
  youtube: {
    remove: ({ request }, messageId) =>
      request(
        url(`${youtube}/liveChat/messages`, { id: messageId }),
        json("DELETE"),
      ),
    async ban({ channelId, request }, userId, duration) {
      return decodeProvider(
        Schema.Struct({ id: YoutubeModerationIdentitySchema }),
        await request(
          `${youtube}/liveChat/bans?part=snippet`,
          json("POST", {
            snippet: {
              liveChatId: channelId,
              type: duration === undefined ? "permanent" : "temporary",
              bannedUserDetails: { channelId: userId },
              ...(duration === undefined
                ? {}
                : { banDurationSeconds: String(duration) }),
            },
          }),
        ),
      ).id;
    },
    unban: ({ request }, { banId }) =>
      request(url(`${youtube}/liveChat/bans`, { id: banId! }), json("DELETE")),
    categories: (term, region, request) =>
      categories(
        request,
        url(`${youtube}/videoCategories`, {
          part: "snippet",
          regionCode: region,
        }),
        "items",
        term,
        true,
      ),
    async send({ channelId, request }, text) {
      const result = decodeProvider(
        Schema.Struct({
          id: YoutubeModerationIdentitySchema,
          snippet: Schema.optional(
            Schema.Struct({
              type: Schema.Literal("textMessageEvent"),
              liveChatId: YoutubeModerationIdentitySchema,
            }),
          ),
        }),
        await request(
          `${youtube}/liveChat/messages?part=snippet`,
          json("POST", {
            snippet: {
              liveChatId: channelId,
              type: "textMessageEvent",
              textMessageDetails: { messageText: text },
            },
          }),
        ),
      );
      if (result.snippet && result.snippet.liveChatId !== channelId)
        throw new Error("YouTube returned a message for another live chat.");
      return result.id;
    },
    async metadata({ accountId, videoId, request }, command) {
      if (!videoId) throw new Error("Choose an active YouTube broadcast.");
      const video = decodeProvider(
        Schema.Struct({
          items: Schema.Array(YoutubeVideoSnippet).check(
            Schema.isBetweenLength(1, 1),
          ),
        }),
        await request(
          url(`${youtube}/videos`, { part: "snippet", id: videoId }),
        ),
      ).items[0];
      assertYoutubeVideo(video, videoId, accountId);
      const { channelId: _channelId, ...fields } = video.snippet;
      if (command.action === "title" || command.action === "title-description")
        fields.title = command.text.trim();
      if (command.action === "category") fields.categoryId = command.categoryId;
      if (
        command.action === "description" ||
        command.action === "title-description"
      )
        fields.description = command.description;
      const response = await request(`${youtube}/videos?part=snippet`, {
        ...json("PUT", { id: videoId, snippet: fields }),
        headers: { "Content-Type": "application/json", "If-Match": video.etag },
      });
      return {
        video_id: videoId,
        acknowledged: true,
        details_available:
          !!response &&
          typeof response === "object" &&
          "id" in response &&
          response.id === videoId,
      };
    },
  },
} satisfies Record<AccountProvider, ProviderLive>;
