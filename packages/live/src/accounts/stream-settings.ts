import * as Schema from "effect/Schema";
import {
  StreamSettingsSchema,
  youtubeChangesError,
  youtubeTagsError,
  type AutomationPlatformOperation,
  type YoutubeBroadcastUpdatePlan,
  type YoutubeChanges,
  twitchContentLabels,
  type AccountConnection,
  type StreamSettings,
} from "@stream3/contracts";

import { decodeProvider } from "@stream3/providers/accounts";
import {
  YoutubeBroadcasts,
  assertYoutubeVideo,
  YoutubeVideoSnippet,
  type AccountRequest,
} from "./provider-live.ts";
type Request = AccountRequest;
const YoutubeStatus = Schema.Struct({
  privacyStatus: Schema.String,
  madeForKids: Schema.optional(Schema.Boolean),
  selfDeclaredMadeForKids: Schema.optional(Schema.Boolean),
  embeddable: Schema.Boolean,
  license: Schema.optional(Schema.String),
  publicStatsViewable: Schema.optional(Schema.Boolean),
  publishAt: Schema.optional(Schema.String),
  containsSyntheticMedia: Schema.optional(Schema.Boolean),
});
const twitch = "https://api.twitch.tv/helix/channels";
const youtube = "https://www.googleapis.com/youtube/v3";
const kick = "https://api.kick.com/public/v1/channels";
const decode = Schema.decodeUnknownSync(StreamSettingsSchema);

async function readSettings(
  account: AccountConnection,
  request: Request,
  broadcastId?: string,
  includeCategoryName = true,
) {
  const id = account.accountId!;
  switch (account.provider) {
    case "twitch": {
      const channel = decodeProvider(
        Schema.Struct({
          data: Schema.Array(
            Schema.Struct({
              broadcaster_id: Schema.String,
              title: Schema.String,
              game_id: Schema.String,
              game_name: Schema.String,
              tags: Schema.Array(Schema.String),
              broadcaster_language: Schema.String,
              is_branded_content: Schema.Boolean,
              content_classification_labels: Schema.Array(Schema.String),
            }),
          ),
        }),
        await request(`${twitch}?broadcaster_id=${encodeURIComponent(id)}`),
      ).data[0];
      if (!channel || channel.broadcaster_id !== id)
        throw new Error("Your Twitch channel details are unavailable.");
      return {
        settings: decode({
          provider: "twitch",
          title: channel.title,
          categoryId: channel.game_id,
          categoryName: channel.game_name,
          tags: channel.tags,
          language: channel.broadcaster_language,
          branded: channel.is_branded_content,
          contentLabels: channel.content_classification_labels,
        }),
      };
    }
    case "kick": {
      const channel = decodeProvider(
        Schema.Struct({
          data: Schema.Array(
            Schema.Struct({
              broadcaster_user_id: Schema.Union([Schema.Number, Schema.String]),
              stream_title: Schema.String,
              category: Schema.optional(
                Schema.NullOr(
                  Schema.Struct({
                    id: Schema.Union([Schema.Number, Schema.String]),
                    name: Schema.String,
                  }),
                ),
              ),
              stream: Schema.optional(
                Schema.NullOr(
                  Schema.Struct({
                    custom_tags: Schema.optional(Schema.Array(Schema.String)),
                    language: Schema.optional(Schema.String),
                    is_mature: Schema.optional(Schema.Boolean),
                  }),
                ),
              ),
            }),
          ),
        }),
        await request(`${kick}?broadcaster_user_id=${encodeURIComponent(id)}`),
      ).data[0];
      if (!channel || String(channel.broadcaster_user_id) !== id)
        throw new Error("Your Kick channel details are unavailable.");
      return {
        settings: decode({
          provider: "kick",
          title: channel.stream_title,
          categoryId: channel.category?.id ? String(channel.category.id) : "",
          categoryName: channel.category?.name ?? "",
          tags: channel.stream?.custom_tags ?? [],
          language: channel.stream?.language ?? "",
          mature: channel.stream?.is_mature ?? false,
        }),
      };
    }
    case "youtube": {
      const broadcasts = decodeProvider(
        YoutubeBroadcasts,
        await request(
          broadcastId
            ? `${youtube}/liveBroadcasts?part=snippet,status&id=${encodeURIComponent(broadcastId)}`
            : `${youtube}/liveBroadcasts?part=snippet,status&broadcastStatus=active&broadcastType=all&maxResults=50`,
        ),
      );
      const active = broadcasts.items.filter(
        (item) =>
          item.snippet?.channelId === id &&
          (!broadcastId || item.id === broadcastId),
      );
      if (!active.length)
        throw new Error("Start a YouTube broadcast to edit its details here.");
      if (active.length !== 1 || broadcasts.nextPageToken)
        throw new Error(
          broadcastId
            ? "Choose one YouTube broadcast owned by the connected channel."
            : "More than one YouTube broadcast is active. Edit the broadcast in YouTube Studio.",
        );
      const video = decodeProvider(
        Schema.Struct({
          items: Schema.Array(
            Schema.Struct({
              ...YoutubeVideoSnippet.fields,
              status: YoutubeStatus,
            }),
          ).check(Schema.isBetweenLength(1, 1)),
        }),
        await request(
          `${youtube}/videos?part=snippet,status&id=${encodeURIComponent(active[0].id)}`,
        ),
      ).items[0];
      if (!video?.snippet || !video.status || video.snippet.channelId !== id)
        throw new Error("Your YouTube broadcast details are unavailable.");
      assertYoutubeVideo(video, active[0].id, id);
      const snippet = video.snippet;
      const categories = includeCategoryName
        ? decodeProvider(
            Schema.Struct({
              items: Schema.Array(
                Schema.Struct({
                  snippet: Schema.Struct({ title: Schema.String }),
                }),
              ),
            }),
            await request(
              `${youtube}/videoCategories?part=snippet&id=${encodeURIComponent(snippet.categoryId)}`,
            ),
          )
        : undefined;
      const categoryName = categories?.items?.[0]?.snippet?.title ?? "";
      return {
        settings: decode({
          provider: "youtube",
          videoId: video.id,
          title: snippet.title,
          categoryId: snippet.categoryId,
          categoryName,
          tags: snippet.tags ?? [],
          language: snippet.defaultLanguage ?? "",
          description: snippet.description ?? "",
          privacy: video.status.privacyStatus,
          madeForKids:
            video.status.selfDeclaredMadeForKids ??
            video.status.madeForKids ??
            false,
          embeddable: video.status.embeddable,
        }),
        video,
      };
    }
  }
}
export async function getStreamSettings(
  account: AccountConnection,
  request: Request,
  broadcastId?: string,
): Promise<StreamSettings> {
  return (await readSettings(account, request, broadcastId)).settings;
}

/** Read before write: preserve unrelated provider metadata and reject stale edited fields. */
export async function updateStreamSettings(
  account: AccountConnection,
  baseline: StreamSettings,
  desired: StreamSettings,
  request: Request,
  broadcastId?: string,
) {
  await applySettings(
    account,
    baseline,
    desired,
    request,
    await readSettings(account, request, broadcastId),
  );
}

function updatedTags(
  current: readonly string[],
  tags: NonNullable<YoutubeChanges["tags"]>,
) {
  const key = (tag: string) => tag.toLowerCase();
  switch (tags.mode) {
    case "replace":
      return tags.values;
    case "add": {
      const existing = new Set(current.map(key));
      return [
        ...current,
        ...tags.values.filter((tag) => !existing.has(key(tag))),
      ];
    }
    case "remove": {
      const removed = new Set(tags.values.map(key));
      return current.filter((tag) => !removed.has(key(tag)));
    }
  }
}

export type YoutubeBroadcastUpdate = Extract<
  AutomationPlatformOperation,
  { type: "youtube-broadcast-update" }
>;

export async function updateYoutubeBroadcast(
  account: AccountConnection,
  operation: YoutubeBroadcastUpdate,
  request: Request,
  check: () => void,
  prepare: (plan: YoutubeBroadcastUpdatePlan) => Promise<void>,
) {
  const {
    accountId,
    broadcastId,
    type: _type,
    provider: _provider,
    ...changes
  } = operation;
  if (
    account.provider !== "youtube" ||
    account.accountId !== accountId ||
    !broadcastId.trim()
  )
    throw new Error(
      "Choose the connected YouTube channel and an exact broadcast ID.",
    );
  const error = youtubeChangesError(changes);
  if (error) throw new Error(error);
  const read = await readSettings(account, request, broadcastId, false);
  const { settings, video } = read;
  if (
    !video ||
    settings.provider !== "youtube" ||
    settings.videoId !== broadcastId
  )
    throw new Error("The selected broadcast is unavailable.");
  const tags = changes.tags
    ? updatedTags(settings.tags, changes.tags)
    : settings.tags;
  if (changes.tags) {
    const tagsError = youtubeTagsError(tags);
    if (tagsError) throw new Error(tagsError);
  }
  const desired = {
    ...settings,
    tags,
    title: changes.title ?? settings.title,
    categoryId: changes.categoryId ?? settings.categoryId,
    description: changes.description ?? settings.description,
    privacy: changes.privacy ?? settings.privacy,
  };
  check();
  await prepare({
    kind: "youtube-broadcast-update",
    account_id: accountId,
    video_id: broadcastId,
    etag: video.etag,
    changes: structuredClone(changes),
  });
  check();
  const changed = await applySettings(
    account,
    settings,
    desired,
    request,
    read,
  );
  return {
    confirmed: true,
    acknowledged: changed,
    details_available: !changed,
    video_id: broadcastId,
  };
}

async function applySettings(
  account: AccountConnection,
  baseline: StreamSettings,
  desired: StreamSettings,
  request: Request,
  { settings: current, video }: Awaited<ReturnType<typeof readSettings>>,
) {
  if (
    desired.provider !== current.provider ||
    baseline.provider !== current.provider
  )
    throw new Error("The connected provider changed. Reopen stream settings.");
  if (
    current.provider === "youtube" &&
    (baseline.provider !== "youtube" ||
      desired.provider !== "youtube" ||
      baseline.videoId !== current.videoId ||
      desired.videoId !== current.videoId)
  )
    throw new Error(
      "The active YouTube broadcast changed. Reopen stream settings.",
    );
  const before = baseline as unknown as Record<string, unknown>;
  const after = desired as unknown as Record<string, unknown>;
  const now = current as unknown as Record<string, unknown>;
  const fields = [
    "title",
    "categoryId",
    "tags",
    ...(current.provider === "twitch"
      ? ["language", "branded", "contentLabels"]
      : current.provider === "youtube"
        ? ["language", "description", "privacy", "madeForKids", "embeddable"]
        : []),
  ];
  const changed = fields.filter(
    (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
  );
  if (!changed.length) return false;
  if (
    changed.some(
      (field) =>
        JSON.stringify(now[field]) !== JSON.stringify(before[field]) &&
        JSON.stringify(now[field]) !== JSON.stringify(after[field]),
    )
  )
    throw new Error(
      "Stream details changed on the provider. Your edits are kept; reload the current details before saving again.",
    );
  const body: Record<string, unknown> = {};
  const put = (field: string, apiField: string) => {
    if (changed.includes(field)) body[apiField] = after[field];
  };
  let endpoint: string;
  switch (current.provider) {
    case "twitch": {
      endpoint = `${twitch}?broadcaster_id=${encodeURIComponent(account.accountId!)}`;
      put("title", "title");
      put("categoryId", "game_id");
      put("tags", "tags");
      put("language", "broadcaster_language");
      put("branded", "is_branded_content");
      if (
        changed.includes("contentLabels") &&
        desired.provider === "twitch" &&
        baseline.provider === "twitch"
      ) {
        const edited = [
          ...new Set([...baseline.contentLabels, ...desired.contentLabels]),
        ].filter(
          (id) =>
            baseline.contentLabels.includes(id) !==
            desired.contentLabels.includes(id),
        );
        if (edited.some((id) => !Object.hasOwn(twitchContentLabels, id)))
          throw new Error("This content label is managed by Twitch.");
        body.content_classification_labels = edited.map((id) => ({
          id,
          is_enabled: desired.contentLabels.includes(id),
        }));
      }
      break;
    }
    case "kick":
      endpoint = kick;
      put("title", "stream_title");
      put("tags", "custom_tags");
      if (changed.includes("categoryId")) {
        const category = Number(desired.categoryId);
        if (!Number.isSafeInteger(category) || category <= 0)
          throw new Error("Choose a valid Kick category.");
        body.category_id = category;
      }
      break;
    case "youtube": {
      if (!video)
        throw new Error("Your YouTube broadcast details are unavailable.");
      const parts: string[] = [];
      body.id = current.videoId;
      if (
        changed.some((key) =>
          ["title", "categoryId", "tags", "language", "description"].includes(
            key,
          ),
        )
      ) {
        parts.push("snippet");
        const {
          title,
          categoryId,
          tags,
          description,
          defaultLanguage,
          defaultAudioLanguage,
        } = video.snippet;
        const snippet: Record<string, unknown> = {
          title,
          categoryId,
          tags,
          description,
          defaultLanguage,
          defaultAudioLanguage,
        };
        for (const key of [
          "title",
          "categoryId",
          "tags",
          "description",
          "language",
        ])
          if (changed.includes(key))
            snippet[key === "language" ? "defaultLanguage" : key] = after[key];
        body.snippet = snippet;
      }
      if (
        changed.some((key) =>
          ["privacy", "madeForKids", "embeddable"].includes(key),
        )
      ) {
        parts.push("status");
        const status: Record<string, unknown> = {};
        for (const key of [
          "privacyStatus",
          "license",
          "embeddable",
          "publicStatsViewable",
          "publishAt",
          "selfDeclaredMadeForKids",
          "containsSyntheticMedia",
        ] as const)
          if (video.status[key] !== undefined) status[key] = video.status[key];
        if (changed.includes("privacy")) {
          status.privacyStatus = after.privacy;
          if (after.privacy !== "private") delete status.publishAt;
        }
        if (changed.includes("madeForKids"))
          status.selfDeclaredMadeForKids = after.madeForKids;
        if (changed.includes("embeddable"))
          status.embeddable = after.embeddable;
        body.status = status;
      }
      endpoint = `${youtube}/videos?part=${parts.join(",")}`;
      break;
    }
  }
  await request(endpoint, {
    method: current.provider === "youtube" ? "PUT" : "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(current.provider === "youtube" && video
        ? { "If-Match": video.etag }
        : {}),
    },
    body: JSON.stringify(body),
  });
  return true;
}
