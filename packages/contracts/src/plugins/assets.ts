import * as Schema from "effect/Schema";
/** Exact external media origins; these permissions never enable fetch or executable code. */
const mediaOrigin = Schema.String.check(
  Schema.isMaxLength(253),
  Schema.makeFilter((value) => {
    try {
      const url = new URL(value);
      const host = url.hostname;
      return (
        (url.protocol === "https:" &&
          url.origin === value &&
          !url.username &&
          !url.password &&
          !url.port &&
          /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(host) &&
          /[a-z]/i.test(host.split(".").at(-1)!) &&
          !/(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid)$/i.test(
            host,
          )) ||
        "Use an exact public HTTPS DNS origin without credentials, port, path or wildcard"
      );
    } catch {
      return "Use an exact public HTTPS DNS origin";
    }
  }),
);
const mediaOrigins = Schema.Array(mediaOrigin).check(
  Schema.isMaxLength(8),
  Schema.makeFilter(
    (values) =>
      new Set(values).size === values.length || "Media origins must be unique",
  ),
);
export const PluginRemoteMediaSchema = Schema.Struct({
  images: Schema.optional(mediaOrigins),
  media: Schema.optional(mediaOrigins),
});
export type PluginRemoteMedia = typeof PluginRemoteMediaSchema.Type;
export function pluginRemoteMediaSummary(
  value: PluginRemoteMedia | undefined,
): string {
  return [
    value?.images?.length ? `Images: ${value.images.join(", ")}` : "",
    value?.media?.length ? `Audio/video: ${value.media.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
export const pluginAssetMimes = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "font/woff2",
  "font/woff",
  "font/ttf",
  "font/otf",
  "video/mp4",
  "video/webm",
  "audio/wav",
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/flac",
] as const;
export const PluginAssetSchema = Schema.Struct({
  path: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(240)),
  hash: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
  mime: Schema.Literals(pluginAssetMimes),
  bytes: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: 20 * 1024 * 1024 }),
  ),
});
export type PluginAsset = typeof PluginAssetSchema.Type;
export const CommunityAssetPayloadSchema = Schema.Struct({
  ...PluginAssetSchema.fields,
  data: Schema.String.check(Schema.isMaxLength(28 * 1024 * 1024)),
});
export type CommunityAssetPayload = typeof CommunityAssetPayloadSchema.Type;

/** Native SHA-256 shared by browser package intake and the packaging CLI. */
export async function pluginAssetHash(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes));
  return Array.from(new Uint8Array(digest), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
}

/** Shared by package checks and the Live media owner, including restored files. */
export function validatePluginMedia(
  bytes: Uint8Array,
  mime: PluginAsset["mime"],
) {
  if (bytes.length < 12) throw new Error("Asset is truncated");
  const prefix = String.fromCharCode(...bytes.subarray(0, 12));
  const signatures: Record<PluginAsset["mime"], boolean> = {
    "image/png": prefix.startsWith("\x89PNG\r\n\x1a\n") && bytes.length >= 24,
    "image/jpeg": prefix.startsWith("\xff\xd8\xff"),
    "image/gif": prefix.startsWith("GIF87a") || prefix.startsWith("GIF89a"),
    "image/webp": prefix.startsWith("RIFF") && prefix.slice(8) === "WEBP",
    "font/woff2": prefix.startsWith("wOF2"),
    "font/woff": prefix.startsWith("wOFF"),
    "font/ttf": prefix.startsWith("\x00\x01\x00\x00"),
    "font/otf": prefix.startsWith("OTTO"),
    "video/mp4": prefix.slice(4, 8) === "ftyp",
    "video/webm": prefix.startsWith("\x1a\x45\xdf\xa3"),
    "audio/wav": prefix.startsWith("RIFF") && prefix.slice(8) === "WAVE",
    "audio/mpeg":
      prefix.startsWith("ID3") ||
      (bytes[0] === 255 && (bytes[1] & 224) === 224),
    "audio/mp4": prefix.slice(4, 8) === "ftyp",
    "audio/ogg": prefix.startsWith("OggS"),
    "audio/flac": prefix.startsWith("fLaC"),
  };
  if (!signatures[mime])
    throw new Error("Asset content does not match its media type");
  if (mime.startsWith("audio/") && bytes.length > 10 * 1024 * 1024)
    throw new Error("Audio asset exceeds 10 MiB");
}
