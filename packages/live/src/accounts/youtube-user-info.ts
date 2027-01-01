import * as Schema from "effect/Schema";
import {
  AutomationRuntimeFieldsSchema,
  YoutubeModerationIdentitySchema,
  YoutubeChannelTitleSchema,
  YoutubeProfileImageSchema,
  YoutubeBroadcasterInfoResultSchema,
  type AccountConnection,
  type YoutubeBroadcasterBinding,
  type YoutubeBroadcasterInfoResult,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

export class YoutubeUserInfoError extends RequestError {
  constructor(
    readonly outcome: "failure",
    message: string,
  ) {
    super(message);
  }
}
export function youtubeUserInfoFailure(error: unknown): never {
  if (error instanceof YoutubeUserInfoError) throw error;
  throw new YoutubeUserInfoError(
    "failure",
    "Could not read the connected YouTube channel profile. Check the connection, current channel and supported response bounds.",
  );
}
// Decode only public snippet fields. An unused thumbnail variant cannot add
// unrelated work or project private/unknown provider fields into automation.
const thumbnail = Schema.Struct({ url: Schema.optional(Schema.Unknown) });
const channelResponse = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: YoutubeModerationIdentitySchema,
      snippet: Schema.Struct({
        title: YoutubeChannelTitleSchema,
        thumbnails: Schema.optional(
          Schema.Struct({
            high: Schema.optional(thumbnail),
            medium: Schema.optional(thumbnail),
            default: Schema.optional(thumbnail),
          }),
        ),
      }),
    }),
  ).check(Schema.isBetweenLength(1, 1)),
});
/** The owning request boundary requires exact HTTP 200 and fences mutable authority. */
export async function executeYoutubeBroadcasterInfo(
  account: Pick<AccountConnection, "provider" | "accountId">,
  request: (url: string) => Promise<unknown>,
  check: () => void,
  binding: YoutubeBroadcasterBinding = { status: "unavailable" },
): Promise<YoutubeBroadcasterInfoResult> {
  try {
    const accountId = account.accountId;
    const captured = { ...binding };
    if (
      account.provider !== "youtube" ||
      !Schema.is(YoutubeModerationIdentitySchema)(accountId)
    )
      throw new YoutubeUserInfoError(
        "failure",
        "Connect a valid YouTube channel before reading its profile.",
      );
    if (
      captured.status === "available" &&
      (captured.accountId !== accountId ||
        !Schema.is(YoutubeModerationIdentitySchema)(captured.broadcastId))
    )
      throw new YoutubeUserInfoError(
        "failure",
        "The YouTube broadcast is not bound to this channel. Refresh the connection before reading its profile.",
      );
    check();
    const row = Schema.decodeUnknownSync(channelResponse)(
      await request(
        `https://www.googleapis.com/youtube/v3/channels?${new URLSearchParams({ part: "snippet", id: accountId })}`,
      ),
    ).items[0]!;
    check();
    if (row.id !== accountId)
      throw new YoutubeUserInfoError(
        "failure",
        "YouTube returned a different channel. Reconnect before reading its profile.",
      );
    const thumbnails = row.snippet.thumbnails;
    const image = [
      thumbnails?.high?.url,
      thumbnails?.medium?.url,
      thumbnails?.default?.url,
    ].find((value) => value !== undefined && value !== "");
    const result = Schema.decodeUnknownSync(YoutubeBroadcasterInfoResultSchema)(
      {
        broadcastUserId: accountId,
        channel_title: row.snippet.title,
        username_status: "unavailable",
        profile_image_status: image === undefined ? "unavailable" : "available",
        ...(image !== undefined
          ? {
              broadcastUserProfileImage: Schema.decodeUnknownSync(
                YoutubeProfileImageSchema,
              )(image),
            }
          : {}),
        broadcast_status: captured.status,
        ...(captured.status === "available"
          ? { broadcastId: captured.broadcastId }
          : {}),
      },
    );
    // Exercise the shared runtime field/byte boundary without widening public types.
    Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(result);
    check();
    return result;
  } catch (error) {
    return youtubeUserInfoFailure(error);
  }
}
