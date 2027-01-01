import { isDeepStrictEqual } from "node:util";
import * as Schema from "effect/Schema";
import { youtubeMetadataError } from "@stream3/contracts";
import {
  YoutubeSnippet,
  YoutubeVideoSnippet,
  youtube,
  type AccountRequest,
} from "./provider-live.ts";
import { YoutubeMetadataError } from "./youtube-metadata.ts";

export type ChapterRequest = { videoId: string; lines: string };
const reject = (message: string): never => {
  throw new YoutubeMetadataError("failure", message);
};
const Video = Schema.Struct({
  ...YoutubeVideoSnippet.fields,
  snippet: Schema.Struct({
    ...YoutubeSnippet.fields,
    description: Schema.String,
    liveBroadcastContent: Schema.String,
    defaultAudioLanguage: Schema.String,
  }),
  liveStreamingDetails: Schema.Struct({ actualEndTime: Schema.String }),
  status: Schema.Struct({ uploadStatus: Schema.String }),
  contentDetails: Schema.Struct({ duration: Schema.String }),
});
const List = Schema.Struct({
  items: Schema.Array(Video).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(1),
  ),
});
const Updated = Schema.Struct({ id: Schema.String, snippet: YoutubeSnippet });

function validateChapters(lines: string, duration: string) {
  const rows = lines.split("\n");
  if (rows.length < 3 || !lines.startsWith("00:00 "))
    reject("Use at least three chapters beginning at 00:00.");
  let last = -10;
  for (const row of rows) {
    const match = row.match(/^(?:(\d+):)?([0-5]\d):([0-5]\d) (\S.*)$/u);
    if (!match || /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(row))
      return reject("Use a timestamp and a title on each chapter line.");
    const next =
      Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
    if (!Number.isSafeInteger(next) || next < last + 10)
      reject("Separate consecutive chapters by at least ten seconds.");
    last = next;
  }
  const parts = duration.match(
    /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/,
  );
  const seconds = parts
    ? Number(parts[1] ?? 0) * 86400 +
      Number(parts[2] ?? 0) * 3600 +
      Number(parts[3] ?? 0) * 60 +
      Number(parts[4] ?? 0)
    : 0;
  if (!Number.isSafeInteger(seconds) || seconds < last + 10)
    reject(
      "The final chapter must last at least ten seconds. Check the completed archive.",
    );
}
function propose(
  value: unknown,
  { videoId, lines }: ChapterRequest,
  channelId: string,
  generation: number,
) {
  if (!Schema.is(List)(value))
    return reject(
      "Select one processed stream with a description and an explicitly set audio language in YouTube Studio.",
    );
  const [video] = value.items;
  const { snippet, etag } = video;
  if (video.id !== videoId || snippet.channelId !== channelId)
    reject("This archive must belong to the connected YouTube channel.");
  const endedAt = video.liveStreamingDetails.actualEndTime;
  if (
    !Number.isFinite(Date.parse(endedAt)) ||
    Date.parse(endedAt) > Date.now() ||
    video.status.uploadStatus !== "processed" ||
    snippet.liveBroadcastContent !== "none"
  )
    reject("Select a finished, processed YouTube live stream.");
  if (!/^(?:"[A-Za-z0-9_+=/-]{1,300}"|[A-Za-z0-9_+=/-]{1,300})$/.test(etag))
    reject("The video has no usable revision. Edit it in YouTube Studio.");
  if (!snippet.defaultAudioLanguage.trim() || !snippet.categoryId.trim())
    reject("Check the audio language and category in YouTube Studio.");
  validateChapters(lines, video.contentDetails.duration);
  const original = snippet.description;
  if (/(?:^|\s)(?:00?:)?00?:00\b/u.test(original) || original.includes(lines))
    reject(
      "The description already has a zero timestamp. Review existing chapters in YouTube Studio.",
    );
  const description = original + (original ? "\n\n" : "") + lines;
  const invalid = youtubeMetadataError({ description, title: snippet.title });
  if (invalid) reject(invalid);
  return {
    videoId,
    channelId,
    generation,
    endedAt,
    original,
    etag: etag.startsWith('"') ? etag : '"' + etag + '"',
    snippet: {
      title: snippet.title,
      description,
      categoryId: snippet.categoryId,
      ...(snippet.tags !== undefined ? { tags: [...snippet.tags] } : {}),
      ...(snippet.defaultLanguage !== undefined
        ? { defaultLanguage: snippet.defaultLanguage }
        : {}),
      defaultAudioLanguage: snippet.defaultAudioLanguage,
    },
  };
}
export type ArchiveProposal = ReturnType<typeof propose>;
export type ArchiveCommit = {
  reviewed: ArchiveProposal;
  authorize: () => Promise<void>;
};
export const uncertain = (): never => {
  throw new YoutubeMetadataError(
    "unknown",
    "YouTube did not confirm this exact update. Check YouTube Studio before trying again.",
  );
};
export async function youtubeArchive(
  request: AccountRequest,
  input: ChapterRequest,
  channelId: string,
  generation: number,
  check: () => void,
  commit?: ArchiveCommit,
) {
  if (
    !/^[A-Za-z0-9_-]{11}$/.test(input.videoId) ||
    !channelId ||
    !input.lines ||
    input.lines.length > 5000
  )
    reject("Choose a YouTube video ID and finish recording chapters.");
  const data = await request(
    youtube +
      "/videos?part=snippet,liveStreamingDetails,contentDetails,status&id=" +
      input.videoId,
  );
  const current = propose(data, input, channelId, generation);
  check();
  if (!commit) return current;
  if (!isDeepStrictEqual(current, commit.reviewed))
    reject("The channel or archive changed. Prepare a new review.");
  // The account adapter repeats this check at dispatch after token refresh.
  await commit.authorize();
  check();
  const result = await request(youtube + "/videos?part=snippet", {
    method: "PUT",
    headers: { "Content-Type": "application/json", "If-Match": current.etag },
    body: JSON.stringify({ id: current.videoId, snippet: current.snippet }),
  });
  if (
    !Schema.is(Updated)(result) ||
    result.id !== current.videoId ||
    result.snippet.channelId !== current.channelId ||
    !Object.entries(current.snippet).every(([key, value]) =>
      isDeepStrictEqual(
        result.snippet[key as keyof typeof current.snippet],
        value,
      ),
    )
  )
    uncertain();
  return current;
}
