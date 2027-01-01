import { createHash, createPublicKey, verify } from "node:crypto";
import * as Effect from "effect/Effect";
import {
  parseCommunityFeed,
  decodeCommunityAppArchive,
  type CompiledCommunityApp,
  type ApiInput,
} from "@stream3/contracts";
import { createPluginPollClient } from "@stream3/live/plugins/poll";
import { RequestError } from "@stream3/workflows/errors";

type Transport = Pick<
  ReturnType<typeof createPluginPollClient>,
  "read" | "archive"
>;
type Selection = ApiInput<"/api/community-apps/download">["release"];
const failed = () =>
  new RequestError(
    "The publisher release is unavailable or invalid. Check the publisher and try again.",
    422,
  );

export function samePublisher(
  app: CompiledCommunityApp,
  next: CompiledCommunityApp,
) {
  const current = app.manifest.metadata;
  const target = next.manifest.metadata;
  return (
    current.id === target.id &&
    current.author === target.author &&
    (!current.publisherId || current.publisherId === target.publisherId) &&
    (!app.manifest.updates?.ed25519 ||
      app.manifest.updates.ed25519 === next.manifest.updates?.ed25519)
  );
}

/** A pinned public key authenticates the exact release channel and archive,
 * including the fingerprint of any separately supplied native program. */
function signedRelease(app: CompiledCommunityApp, item: Selection) {
  const key = app.manifest.updates?.ed25519;
  if (!key) return !item.signature;
  if (!item.signature) return false;
  const publicKey = createPublicKey({
    key: { kty: "OKP", crv: "Ed25519", x: key },
    format: "jwk",
  });
  const payload = JSON.stringify([
    "stream3.release.v1",
    app.manifest.metadata.publisherId,
    app.manifest.metadata.id,
    item.version,
    item.channel,
    item.sha256,
    item.helperSha256 ?? null,
  ]);
  return verify(
    null,
    Buffer.from(payload),
    publicKey,
    Buffer.from(item.signature, "base64url"),
  );
}

/** Resolve only the feed in the already installed manifest and a sibling ZIP
 * named by a validated version. The feed cannot direct Studio to other URLs. */
export function publisherReleases(
  transport: Transport = createPluginPollClient(),
) {
  const check = async (app: CompiledCommunityApp, signal: AbortSignal) => {
    const url = app.manifest.updates?.feed;
    if (!url) throw failed();
    const body = await transport.read(url, signal);
    const feed = parseCommunityFeed(body);
    if (
      feed.appId !== app.manifest.metadata.id ||
      feed.publisherId !== app.manifest.metadata.publisherId ||
      !feed.releases.every((item) => signedRelease(app, item))
    )
      throw failed();
    return feed;
  };
  return {
    list: (app: CompiledCommunityApp) =>
      Effect.tryPromise({ try: (signal) => check(app, signal), catch: failed }),
    download: (app: CompiledCommunityApp, selection: Selection) =>
      Effect.tryPromise({
        try: async (signal) => {
          const feed = await check(app, signal);
          const release = feed.releases.find(
            (r) =>
              r.version === selection.version &&
              r.sha256 === selection.sha256 &&
              r.channel === selection.channel &&
              r.helperSha256 === selection.helperSha256 &&
              r.signature === selection.signature,
          );
          if (!release)
            throw new RequestError(
              "The publisher changed this release. Check for updates again.",
              409,
            );
          const url = new URL(
            "./" + release.version + ".zip",
            app.manifest.updates!.feed,
          );
          const bytes = await transport.archive(url.href, signal);
          if (
            createHash("sha256").update(bytes).digest("hex") !== release.sha256
          )
            throw new RequestError(
              "The archive does not match the publisher’s SHA-256 digest.",
              422,
            );
          const next = await decodeCommunityAppArchive(bytes);
          if (
            next.manifest.metadata.version !== release.version ||
            next.manifest.companion?.managed?.sha256 !== release.helperSha256 ||
            !samePublisher(app, next)
          )
            throw new RequestError(
              "The release identity or version changed.",
              409,
            );
          return next;
        },
        catch: (cause) => (cause instanceof RequestError ? cause : failed()),
      }),
  };
}
