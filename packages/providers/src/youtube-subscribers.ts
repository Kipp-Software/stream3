import * as Schema from "effect/Schema";
import {
  YoutubeModerationIdentitySchema,
  YoutubeSubscriberAnchorSchema,
  YoutubeNewSubscriberFieldsSchema,
  youtubeSubscriberAnchorKey,
  isProviderTimestamp,
  type YoutubeSubscriberAnchor,
  type YoutubeNewSubscriberFields,
} from "@stream3/contracts";
import { youtubeEventImageSchema } from "./youtube-event-fields";

export const youtubeSubscriberCollectionLimits = {
  pages: 32,
  items: 1600,
  bytes: 8 * 1024 * 1024,
  durationMs: 20000,
  pageSize: 50,
  cursor: 2000,
} as const;
const id = YoutubeModerationIdentitySchema;
const thumbnail = Schema.Struct({ url: youtubeEventImageSchema });
const thumbnails = Schema.Struct({
  high: Schema.optional(thumbnail),
  medium: Schema.optional(thumbnail),
  default: Schema.optional(thumbnail),
});
const resourceSchema = Schema.Struct({
  kind: Schema.optional(Schema.Literal("youtube#subscription")),
  id,
  snippet: Schema.Struct({
    publishedAt: Schema.String.check(
      Schema.isMaxLength(100),
      Schema.makeFilter(isProviderTimestamp),
    ),
    channelId: Schema.optional(id),
    resourceId: Schema.Struct({
      kind: Schema.optional(Schema.Literal("youtube#channel")),
      channelId: id,
    }),
  }),
  subscriberSnippet: Schema.optional(
    Schema.Struct({
      channelId: Schema.optional(id),
      title: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
      thumbnails: Schema.optional(thumbnails),
    }),
  ),
});
export type YoutubeSubscriberSelectedPayload = typeof resourceSchema.Type;
export type YoutubeSubscriberItem = {
  readonly anchor: YoutubeSubscriberAnchor;
  readonly payload: YoutubeSubscriberSelectedPayload;
  readonly fields: YoutubeNewSubscriberFields;
};
export type YoutubeSubscriberFrame = {
  readonly id: string;
  readonly accountId: string;
  readonly observedAt: number;
  readonly items: readonly YoutubeSubscriberItem[];
  readonly coverage: "limited";
  readonly pages: number;
};
export class YoutubeSubscribersError extends Error {
  constructor(
    readonly reason:
      | "invalid"
      | "capacity"
      | "cancelled"
      | "expired" = "invalid",
  ) {
    super(
      reason === "capacity"
        ? "YouTube subscriber feed exceeds the complete returned-feed scan limit (32 pages / 1600 items / 8 MiB). No scan checkpoint was advanced."
        : reason === "cancelled"
          ? "YouTube subscriber collection was cancelled."
          : reason === "expired"
            ? "YouTube subscriber collection exceeded the owning 20-second read deadline."
            : "YouTube subscriber feed contains an incomplete, conflicting, foreign or unsupported public subscription resource.",
    );
  }
}
export function projectYoutubeSubscriber(
  value: unknown,
  accountId: string,
  observedAt: number,
): YoutubeSubscriberItem {
  try {
    Schema.decodeUnknownSync(id)(accountId);
    if (!Number.isSafeInteger(observedAt) || observedAt < 0) throw Error();
    const payload = Schema.decodeUnknownSync(resourceSchema)(value);
    const snippet = payload.snippet,
      subscriber = payload.subscriberSnippet;
    const subscriberId = snippet.channelId ?? subscriber?.channelId;
    if (
      snippet.resourceId.channelId !== accountId ||
      subscriberId === undefined ||
      (snippet.channelId !== undefined &&
        subscriber?.channelId !== undefined &&
        snippet.channelId !== subscriber.channelId)
    )
      throw Error();
    const anchor = Schema.decodeUnknownSync(YoutubeSubscriberAnchorSchema)({
      accountId,
      subscriptionId: payload.id,
      subscriberId,
      publishedAt: snippet.publishedAt,
    });
    const image =
      subscriber?.thumbnails?.high?.url ??
      subscriber?.thumbnails?.medium?.url ??
      subscriber?.thumbnails?.default?.url;
    const fields = Schema.decodeUnknownSync(YoutubeNewSubscriberFieldsSchema)({
      account_id: accountId,
      broadcaster_user_id: accountId,
      broadcastUserId: accountId,
      subscription_id: payload.id,
      publishedAt: snippet.publishedAt,
      observed_at: observedAt,
      providerType: "subscription",
      coverage: "limited",
      userId: subscriberId,
      subscriber_id: subscriberId,
      userType: "youtube",
      ...(subscriber?.title === undefined
        ? {}
        : { user: subscriber.title, author_display_name: subscriber.title }),
      ...(image === undefined
        ? {}
        : { userProfileUrl: image, author_profile_image_url: image }),
    });
    return { anchor, payload, fields };
  } catch {
    throw new YoutubeSubscribersError();
  }
}
const cursor = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(youtubeSubscriberCollectionLimits.cursor),
  Schema.makeFilter((value) => !/[\p{Cc}\p{Cf}]/u.test(value)),
);
const pageSchema = Schema.Struct({
  kind: Schema.optional(Schema.Literal("youtube#subscriptionListResponse")),
  items: Schema.optional(
    Schema.Array(Schema.Unknown).check(
      Schema.isMaxLength(youtubeSubscriberCollectionLimits.pageSize),
    ),
  ),
  nextPageToken: Schema.optional(cursor),
  pageInfo: Schema.optional(
    Schema.Struct({
      totalResults: Schema.optional(
        Schema.Number.check(
          Schema.isInt(),
          Schema.isBetween({ minimum: 0, maximum: 2147483647 }),
        ),
      ),
      resultsPerPage: Schema.optional(
        Schema.Number.check(
          Schema.isInt(),
          Schema.isBetween({ minimum: 0, maximum: 2147483647 }),
        ),
      ),
    }),
  ),
}).check(
  Schema.makeFilter(
    (page) =>
      page.items !== undefined ||
      (page.kind === "youtube#subscriptionListResponse" &&
        page.pageInfo?.totalResults === 0 &&
        (page.pageInfo.resultsPerPage === undefined ||
          page.pageInfo.resultsPerPage === 0) &&
        page.nextPageToken === undefined),
  ),
);
function freeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
/** One account request owner enforces exact HTTP200 and actual cancellation/deadline. No detached waits, per-trigger feed or provider cache. */
export async function collectYoutubeSubscribers(options: {
  id: string;
  accountId: string;
  observedAt: number;
  request: (url: string, init?: RequestInit) => Promise<unknown>;
  check: () => void;
  signal?: AbortSignal;
  monotonic?: () => number;
}): Promise<YoutubeSubscriberFrame> {
  try {
    Schema.decodeUnknownSync(Schema.String.check(Schema.isUUID()))(options.id);
    Schema.decodeUnknownSync(id)(options.accountId);
    if (!Number.isSafeInteger(options.observedAt) || options.observedAt < 0)
      throw Error();
  } catch {
    throw new YoutubeSubscribersError();
  }
  const monotonic = options.monotonic ?? (() => performance.now()),
    start = monotonic();
  const check = () => {
    options.check();
    if (options.signal?.aborted) throw new YoutubeSubscribersError("cancelled");
    const elapsed = monotonic() - start;
    if (
      !Number.isFinite(elapsed) ||
      elapsed < 0 ||
      elapsed >= youtubeSubscriberCollectionLimits.durationMs
    )
      throw new YoutubeSubscribersError("expired");
  };
  const items = new Map<string, YoutubeSubscriberItem>(),
    cursors = new Set<string>();
  let next: string | undefined,
    bytes = 0;
  for (
    let pageNumber = 0;
    pageNumber < youtubeSubscriberCollectionLimits.pages;
    pageNumber++
  ) {
    check();
    const query = new URLSearchParams({
      part: "id,snippet,subscriberSnippet",
      myRecentSubscribers: "true",
      maxResults: "50",
      ...(next === undefined ? {} : { pageToken: next }),
    });
    const raw = await options.request(
      `https://www.googleapis.com/youtube/v3/subscriptions?${query}`,
      { method: "GET" },
    );
    check();
    let page: typeof pageSchema.Type;
    try {
      const encoded = JSON.stringify(raw);
      if (encoded === undefined) throw Error();
      bytes += new TextEncoder().encode(encoded).byteLength;
      if (bytes > youtubeSubscriberCollectionLimits.bytes)
        throw new YoutubeSubscribersError("capacity");
      page = Schema.decodeUnknownSync(pageSchema)(raw);
    } catch (error) {
      if (error instanceof YoutubeSubscribersError) throw error;
      throw new YoutubeSubscribersError();
    }
    for (const value of page.items ?? []) {
      const item = projectYoutubeSubscriber(
        value,
        options.accountId,
        options.observedAt,
      );
      const previous = items.get(item.anchor.subscriptionId);
      if (
        previous &&
        youtubeSubscriberAnchorKey(previous.anchor) !==
          youtubeSubscriberAnchorKey(item.anchor)
      )
        throw new YoutubeSubscribersError();
      if (!previous) items.set(item.anchor.subscriptionId, item);
      if (items.size > youtubeSubscriberCollectionLimits.items)
        throw new YoutubeSubscribersError("capacity");
    }
    if (page.nextPageToken === undefined) {
      check();
      return freeze({
        id: options.id,
        accountId: options.accountId,
        observedAt: options.observedAt,
        items: [...items.values()],
        coverage: "limited" as const,
        pages: pageNumber + 1,
      });
    }
    if (cursors.has(page.nextPageToken)) throw new YoutubeSubscribersError();
    cursors.add(page.nextPageToken);
    next = page.nextPageToken;
  }
  throw new YoutubeSubscribersError("capacity");
}
