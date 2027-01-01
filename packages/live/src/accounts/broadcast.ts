import type { CredentialsSchema } from "../broadcast/control-protocol.ts";
import * as Schema from "effect/Schema";
import {
  canBroadcast,
  destinationPresets,
  StreamKeySchema,
  StreamServerSchema,
  type AccountConnection,
  type AccountDestination,
  type YoutubeStudioCatalog,
} from "@stream3/contracts";
import { ProviderError } from "@stream3/providers/accounts";

type Request = (url: string, init?: RequestInit) => Promise<unknown>;
export type BroadcastCredentials = Schema.Schema.Type<typeof CredentialsSchema>;
const Credentials = Schema.Struct({
  server: StreamServerSchema,
  key: StreamKeySchema,
});
function credentials(value: unknown): BroadcastCredentials {
  try {
    return Schema.decodeUnknownSync(Credentials)(value);
  } catch {
    throw new Error(
      "The platform did not return valid broadcast credentials. Reconnect your account.",
    );
  }
}
const text = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(2048),
);
const Channel = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      broadcaster_user_id: Schema.Number,
      stream: Schema.Struct({ url: Schema.String, key: Schema.String }),
    }),
  ),
});
const StreamKey = Schema.Struct({
  data: Schema.Array(Schema.Struct({ stream_key: Schema.String })),
});
const YoutubeStream = Schema.Struct({
  id: text,
  cdn: Schema.Struct({
    ingestionInfo: Schema.Struct({
      rtmpsIngestionAddress: Schema.String,
      streamName: Schema.String,
    }),
  }),
});
const YoutubeBroadcast = Schema.Struct({ id: text });
const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** Account requests are authorized and cancellation-bound by Accounts. Secrets never enter snapshots. */
export async function prepareAccountBroadcast(
  destination: AccountDestination,
  account: AccountConnection,
  request: Request,
): Promise<BroadcastCredentials> {
  if (
    account.accountId !== destination.accountId ||
    account.provider !== destination.provider
  )
    throw new Error(
      "The destination belongs to a different account. Select your connected account again.",
    );
  if (!canBroadcast(account))
    throw new Error(
      `Update ${destinationPresets[destination.provider].name} permissions before going live.`,
    );
  try {
    switch (destination.provider) {
      case "twitch": {
        const result = Schema.decodeUnknownSync(StreamKey)(
          await request(
            `https://api.twitch.tv/helix/streams/key?broadcaster_id=${encodeURIComponent(destination.accountId)}`,
          ),
        );
        return credentials({
          server: destinationPresets.twitch.server,
          key: result.data[0]?.stream_key,
        });
      }
      case "kick": {
        const result = Schema.decodeUnknownSync(Channel)(
          await request("https://api.kick.com/public/v1/channels"),
        );
        const channel = result.data.find(
          (item) => String(item.broadcaster_user_id) === destination.accountId,
        );
        const ingest = credentials({
          server: channel?.stream.url,
          key: channel?.stream.key,
        });
        const server = new URL(ingest.server);
        // Kick can return a bare ingest host; its documented RTMP app is /app.
        if (server.pathname === "/" || server.pathname === "")
          server.pathname = "/app";
        return { ...ingest, server: server.toString() };
      }
      case "youtube": {
        if (destination.feed === "dual")
          return await prepareYoutubePair(destination, request);
        const settings = destination.youtube;
        if (!settings)
          throw new Error(
            "Set the YouTube title, visibility, and audience before going live.",
          );
        const base = "https://www.googleapis.com/youtube/v3";
        // Creation is only called by an explicit, journaled Go live attempt. Never retry ambiguous writes.
        const stream = Schema.decodeUnknownSync(YoutubeStream)(
          await request(
            `${base}/liveStreams?part=id,cdn,snippet,contentDetails`,
            json({
              snippet: { title: settings.title },
              cdn: {
                ingestionType: "rtmp",
                resolution: "variable",
                frameRate: "variable",
              },
              contentDetails: { isReusable: false },
            }),
          ),
        );
        const result = credentials({
          server: stream.cdn.ingestionInfo.rtmpsIngestionAddress,
          key: stream.cdn.ingestionInfo.streamName,
        });
        const broadcast = Schema.decodeUnknownSync(YoutubeBroadcast)(
          await request(
            `${base}/liveBroadcasts?part=id,snippet,status,contentDetails`,
            json({
              snippet: {
                title: settings.title,
                scheduledStartTime: new Date(Date.now() + 60000).toISOString(),
              },
              status: {
                privacyStatus: settings.privacy,
                selfDeclaredMadeForKids: settings.madeForKids,
              },
              contentDetails: {
                enableAutoStart: true,
                enableAutoStop: true,
                monitorStream: { enableMonitorStream: false },
              },
            }),
          ),
        );
        await request(
          `${base}/liveBroadcasts/bind?part=id&id=${encodeURIComponent(broadcast.id)}&streamId=${encodeURIComponent(stream.id)}`,
          { method: "POST" },
        );
        return {
          ...result,
          youtube: {
            accountId: destination.accountId,
            broadcastId: broadcast.id,
          },
        };
      }
    }
  } catch (error) {
    if (error instanceof StudioSetupError) throw error;
    if (
      error instanceof ProviderError &&
      ["liveStreamingNotEnabled", "livePermissionBlocked"].includes(
        error.reason,
      )
    )
      throw error;
    if (destination.provider === "youtube")
      throw new Error(
        "YouTube could not finish broadcast setup. Check YouTube Studio for a draft before trying again.",
      );
    // Schema errors may include the rejected secret. Never forward their text.
    throw new Error(
      `Could not retrieve ${destinationPresets[destination.provider].name} broadcast access. Update permissions and try again.`,
    );
  }
}

const youtubeBase = "https://www.googleapis.com/youtube/v3";
class StudioSetupError extends Error {}
const StudioBroadcast = Schema.Struct({
  id: text,
  snippet: Schema.Struct({ title: Schema.String, channelId: Schema.String }),
  status: Schema.Struct({
    privacyStatus: Schema.Literals(["public", "unlisted", "private"]),
    lifeCycleStatus: Schema.String,
    selfDeclaredMadeForKids: Schema.optional(Schema.Boolean),
    madeForKids: Schema.optional(Schema.Boolean),
  }),
  contentDetails: Schema.Struct({
    boundStreamId: Schema.optional(Schema.String),
    enableAutoStart: Schema.optional(Schema.Boolean),
    enableAutoStop: Schema.optional(Schema.Boolean),
  }),
});
const StudioStream = Schema.Struct({
  ...YoutubeStream.fields,
  snippet: Schema.Struct({ channelId: Schema.String }),
  status: Schema.Struct({ streamStatus: Schema.String }),
});
const CatalogStream = Schema.Struct({
  id: text,
  snippet: Schema.Struct({ title: Schema.String, channelId: Schema.String }),
});
const Page = <S extends Schema.Top>(item: S) =>
  Schema.Struct({
    items: Schema.Array(item),
    nextPageToken: Schema.optional(Schema.String),
  });
/** A bounded, read-only catalog. Ingest credentials are never projected into the renderer. */
export async function youtubeStudioCatalog(
  account: AccountConnection,
  request: Request,
): Promise<YoutubeStudioCatalog> {
  if (account.provider !== "youtube" || !canBroadcast(account))
    throw new Error("Connect YouTube with broadcast access first.");
  try {
    const broadcasts: Schema.Schema.Type<typeof StudioBroadcast>[] = [];
    const streams: Schema.Schema.Type<typeof CatalogStream>[] = [];
    let truncated = false;
    for (const kind of ["liveBroadcasts", "liveStreams"] as const) {
      let token = "";
      for (let page = 0; page < 3; page++) {
        const value = await request(
          `${youtubeBase}/${kind}?mine=true&maxResults=50&part=${kind === "liveBroadcasts" ? "id,snippet,status,contentDetails" : "id,snippet"}${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`,
        );
        if (kind === "liveBroadcasts") {
          const result = Schema.decodeUnknownSync(Page(StudioBroadcast))(value);
          broadcasts.push(...result.items);
          token = result.nextPageToken ?? "";
        } else {
          const result = Schema.decodeUnknownSync(Page(CatalogStream))(value);
          streams.push(...result.items);
          token = result.nextPageToken ?? "";
        }
        if (!token) break;
      }
      truncated ||= !!token;
    }
    return {
      accountId: account.accountId!,
      truncated,
      broadcasts: broadcasts
        .filter(
          (b) =>
            b.snippet.channelId === account.accountId &&
            ["created", "ready"].includes(b.status.lifeCycleStatus),
        )
        .map((b) => ({
          id: b.id,
          title: b.snippet.title,
          streamId: b.contentDetails.boundStreamId ?? "",
          privacy: b.status.privacyStatus,
          madeForKids:
            b.status.selfDeclaredMadeForKids ?? b.status.madeForKids ?? false,
          autoStart: !!b.contentDetails.enableAutoStart,
          autoStop: !!b.contentDetails.enableAutoStop,
        })),
      streams: streams
        .filter((s) => s.snippet.channelId === account.accountId)
        .map((s) => ({ id: s.id, title: s.snippet.title })),
    };
  } catch {
    throw new Error(
      "Could not load YouTube Studio broadcasts. Check the connected account and try again.",
    );
  }
}
async function prepareYoutubePair(
  destination: AccountDestination,
  request: Request,
): Promise<BroadcastCredentials> {
  const selected = destination.youtube?.studio;
  if (!selected?.paired)
    throw new StudioSetupError(
      "Pair the landscape and portrait stream keys in YouTube Studio, then select them here.",
    );
  const response = Schema.decodeUnknownSync(Page(StudioBroadcast))(
    await request(
      `${youtubeBase}/liveBroadcasts?part=id,snippet,status,contentDetails&id=${encodeURIComponent(selected.broadcastId)}`,
    ),
  );
  const broadcast = response.items.find(
    (b) =>
      b.id === selected.broadcastId &&
      b.snippet.channelId === destination.accountId,
  );
  if (
    !broadcast ||
    !["created", "ready"].includes(broadcast.status.lifeCycleStatus)
  )
    throw new StudioSetupError(
      "Select an upcoming YouTube Studio broadcast. Completed or already-live broadcasts cannot be reused.",
    );
  if (
    !broadcast.contentDetails.enableAutoStart ||
    !broadcast.contentDetails.enableAutoStop
  )
    throw new StudioSetupError(
      "Enable Auto-start and Auto-stop for this broadcast in YouTube Studio so Go live and End stream control it.",
    );
  const primaryId = broadcast.contentDetails.boundStreamId;
  if (!primaryId || primaryId === selected.portraitStreamId)
    throw new StudioSetupError(
      "YouTube needs different landscape and portrait stream keys. Select the paired keys from YouTube Studio.",
    );
  if (
    broadcast.status.privacyStatus !== destination.youtube!.privacy ||
    (broadcast.status.selfDeclaredMadeForKids ??
      broadcast.status.madeForKids ??
      false) !== destination.youtube!.madeForKids ||
    broadcast.snippet.title !== destination.youtube!.title
  )
    throw new StudioSetupError(
      "YouTube broadcast details changed. Reload the Studio selection and review its title, visibility, and audience before going live.",
    );
  const result = Schema.decodeUnknownSync(Page(StudioStream))(
    await request(
      `${youtubeBase}/liveStreams?part=id,snippet,cdn,status&id=${encodeURIComponent(primaryId + "," + selected.portraitStreamId)}`,
    ),
  );
  const get = (id: string) => {
    const stream = result.items.find(
      (s) => s.id === id && s.snippet.channelId === destination.accountId,
    );
    if (!stream || stream.status.streamStatus === "active")
      throw new StudioSetupError(
        "The paired YouTube stream is unavailable or already receiving video. Check the keys selected in YouTube Studio.",
      );
    return credentials({
      server: stream.cdn.ingestionInfo.rtmpsIngestionAddress,
      key: stream.cdn.ingestionInfo.streamName,
    });
  };
  return {
    ...get(primaryId),
    portrait: get(selected.portraitStreamId),
    youtube: {
      accountId: destination.accountId,
      broadcastId: selected.broadcastId,
    },
  };
}
