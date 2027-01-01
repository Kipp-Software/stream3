import { randomUUID } from "node:crypto";
import type { componentPlayers } from "../plugins/players.ts";
import type {
  ApiInput,
  AppFileOperation,
  CommunityConfiguration,
  CommunityMedia,
} from "@stream3/contracts";
import * as Effect from "effect/Effect";
import { external, workflow, type Workflow } from "@stream3/workflows";
import { OperationError, RequestError } from "@stream3/workflows/errors";
import type { DiscordMessageOptions } from "../integrations/providers.ts";
import {
  imageFromFolder,
  resize,
  type DirectoryBindings,
} from "./directories.ts";

type RecordData = {
  configuration: CommunityConfiguration;
  directories?: DirectoryBindings;
};
type Open = Extract<AppFileOperation, { type: "app-image-open" }>;
type Send = Extract<AppFileOperation, { type: "app-image-discord" }>;
type Upload = NonNullable<CommunityConfiguration["approvedUploads"]>[string];
type Challenge = ReturnType<typeof componentPlayers>["challenge"];
type Proof = NonNullable<ReturnType<Challenge>>;
export interface MediaProvider {
  presentation?: {
    challenge: Challenge;
    read: (key: string) => Workflow<unknown>;
  };
  play?: (
    bytes: Buffer,
    name: string,
    deviceId: string,
    volume: number,
    replace: boolean,
    wait: boolean,
  ) => Workflow<{ completed: boolean }>;
  capture: (id: string, source?: string) => Promise<Buffer>;
  discord: (
    connectionId: string,
    content: string,
    options: DiscordMessageOptions,
  ) => Workflow<{ message_id: string; confirmed: boolean }>;
}
export function uploadChanges(
  configuration: CommunityConfiguration,
  input: ApiInput<"/api/community-settings/save">,
  connections: CommunityConfiguration["connections"],
) {
  const approvals = { ...configuration.approvedUploads };
  for (const media of configuration.media ?? []) {
    const keys = [media.binding, media.sourceName, media.discord];
    if (
      keys.some(
        (key) => key && input.values[key] !== configuration.values[key],
      ) ||
      (media.source === "folder" &&
        Object.hasOwn(input.directories ?? {}, media.binding))
    )
      delete approvals[media.id];
  }
  for (const [id, approval] of Object.entries(input.uploads ?? {})) {
    const media = configuration.media?.find((item) => item.id === id);
    if (!media?.discord)
      throw new RequestError(
        "Choose a declared image sharing destination.",
        403,
      );
    if (!approval) {
      delete approvals[id];
      continue;
    }
    if (
      input.values[media.discord] !== approval.connectionId ||
      !connections?.some(
        (c) =>
          c.id === approval.connectionId &&
          c.provider === "discord" &&
          c.revision === approval.revision,
      )
    )
      throw new RequestError(
        "Discord destination changed. Reload settings and review sharing again.",
        409,
      );
    approvals[id] = approval;
  }
  return approvals;
}
interface Image {
  proof?: Proof;
  appId: string;
  media: string;
  preview: string;
  handle: string;
  display: boolean;
  data: Buffer;
  width: number;
  height: number;
  expiresAt: number;
  mime: "image/jpeg" | "image/png";
  approval?: Upload;
  attempted: boolean;
  timer: ReturnType<typeof setTimeout>;
}
const ttl = 10 * 60 * 1000;
const unavailable = () =>
  new RequestError(
    "This image is unavailable or expired. Prepare it again.",
    404,
  );
const denied = () =>
  new OperationError(
    "failure",
    "Approve this image source and Discord destination in Apps before uploading.",
  );
export function managedImages(provider?: MediaProvider) {
  const images = new Map<string, Image>();
  let bytes = 0;
  function remove(key: string) {
    const item = images.get(key);
    if (!item) return;
    clearTimeout(item.timer);
    bytes -= item.data.length;
    images.delete(key);
  }
  function invalidate(appId: string, keepLocal = false) {
    for (const [key, entry] of images) {
      if (entry.appId !== appId) continue;
      if (keepLocal) entry.approval = undefined;
      else remove(key);
    }
  }
  function room(appId: string, size: number) {
    const candidates = [...images.values()];
    for (const image of candidates)
      if (image.expiresAt <= Date.now()) remove(image.handle);
    const own = [...images.values()].filter((item) => item.appId === appId);
    // Replace display-only frames in this app. Never silently displace an
    // upload awaiting delivery, or another installation's active preview.
    for (const item of own) {
      if (
        own.filter((i) => images.has(i.handle)).length < 16 &&
        bytes + size <= 64 * 1024 * 1024 &&
        images.size < 128
      )
        return;
      if (!item.approval) remove(item.handle);
    }
    if (
      own.filter((i) => images.has(i.handle)).length >= 16 ||
      bytes + size > 64 * 1024 * 1024 ||
      images.size >= 128
    )
      throw new RequestError(
        "Image capacity reached. Wait for previews or pending uploads to expire.",
        429,
      );
  }
  function preview(appId: string, token: string) {
    const image =
      images.get(token) ??
      [...images.values()].find((i) => i.preview === token);
    if (
      !image ||
      image.appId !== appId ||
      image.expiresAt <= Date.now() ||
      (!image.display && token !== image.preview)
    )
      throw unavailable();
    return { mime: image.mime, data: image.data };
  }
  function list(appId: string) {
    return {
      images: [...images.values()]
        .filter((i) => i.appId === appId && i.expiresAt > Date.now())
        .map(({ media, preview, width, height, data, expiresAt }) => ({
          media,
          preview,
          width,
          height,
          bytes: data.length,
          expiresAt,
        }))
        .reverse(),
    };
  }
  async function source(
    row: RecordData,
    media: CommunityMedia,
    op: Open,
    signal: AbortSignal,
  ) {
    const { values, directories } = row.configuration;
    if (media.source === "folder") {
      const directory = directories?.find((d) => d.id === media.binding);
      const binding = row.directories?.[media.binding];
      if (!directory || !binding)
        throw new RequestError("Connect the image folder in Apps.", 409);
      const source = await imageFromFolder(
        directory,
        binding,
        op.name,
        signal,
        op.version,
      );
      return { source, png: /\.png$/iu.test(op.name) };
    }
    const id = values[media.binding];
    const name = media.sourceName ? values[media.sourceName] : undefined;
    if (
      !provider ||
      op.version !== undefined ||
      typeof id !== "string" ||
      !id ||
      op.name ||
      (media.sourceName && (typeof name !== "string" || !name.trim()))
    )
      throw new RequestError(
        "Grant production access and choose an available source in Apps.",
        409,
      );
    try {
      signal.throwIfAborted();
      const source = await provider.capture(
        id,
        typeof name === "string" ? name : undefined,
      );
      return { source, png: false };
    } catch {
      throw new RequestError(
        "Could not capture this source. Check its name and connection.",
        409,
      );
    }
  }
  const missed = () =>
    new RequestError(
      "No confirmed frame. Check the live player in Apps and keep the correct source visible.",
      409,
    );
  const check = Effect.fn(function* (proof: Proof) {
    const presentation = provider?.presentation;
    if (!presentation || !proof.presented())
      return yield* Effect.fail(missed());
    const value = yield* presentation.read(proof.key);
    if (!proof.matches(value) || !proof.presented())
      return yield* Effect.fail(missed());
  });
  const confirmed = Effect.fn(function* (
    op: Pick<Open, "appId" | "presentation">,
    revoked: () => boolean,
  ) {
    const queue = op.presentation;
    if (!queue) return;
    const source = provider?.presentation;
    if (!source) throw missed();
    let proof: Proof | undefined;
    return yield* Effect.gen(function* () {
      while (!revoked()) {
        proof ??= source.challenge(op.appId, queue);
        if (proof && !proof.valid()) throw missed();
        if (proof?.presented()) {
          yield* check(proof);
          return proof;
        }
        yield* Effect.sleep(80);
      }
      throw missed();
    }).pipe(
      Effect.timeoutOrElse({
        duration: "8 seconds",
        orElse: () => Effect.fail(missed()),
      }),
      Effect.ensuring(Effect.sync(() => proof?.cancel())),
    );
  }, workflow);
  const open = Effect.fn(function* (
    row: RecordData,
    op: Open,
    revoked: () => boolean,
  ) {
    const media = row.configuration.media?.find((m) => m.id === op.media);
    if (!media) throw unavailable();
    if (op.presentation && media.source === "folder") throw missed();
    const proof = yield* confirmed(op, revoked);
    if (revoked()) throw unavailable();
    const input = yield* external((signal) => source(row, media, op, signal));
    const { data, width, height } = yield* external((signal) =>
      resize(
        { ...input, style: op.style, width: 3840, quality: 90, limitKiB: 8192 },
        signal,
      ),
    );
    if (proof) yield* check(proof);
    if (revoked()) throw unavailable();
    room(op.appId, data.length);
    const handle = randomUUID();
    const approval = row.configuration.approvedUploads?.[op.media];
    const image: Image = {
      proof,
      data,
      width,
      height,
      approval,
      handle,
      attempted: false,
      appId: op.appId,
      media: op.media,
      display: media.display,
      preview: randomUUID(),
      expiresAt: Date.now() + ttl,
      mime: input.png && op.style === "original" ? "image/png" : "image/jpeg",
      timer: setTimeout(() => remove(handle), ttl).unref(),
    };
    images.set(handle, image);
    bytes += data.length;
    return {
      handle,
      bytes: data.length,
      width,
      height,
      mime: image.mime,
      display: image.display,
      canUpload: !!approval,
      expiresAt: image.expiresAt,
    };
  }, workflow);
  function send(op: Send) {
    return workflow(
      Effect.gen(function* () {
        const item = images.get(op.handle);
        if (
          !item ||
          item.media !== op.media ||
          item.appId !== op.appId ||
          item.expiresAt <= Date.now()
        )
          throw unavailable();
        const approval = item.approval;
        if (item.attempted)
          throw new OperationError(
            "failure",
            "Already submitted. Inspect the original Discord delivery before sending another image.",
          );
        if (!provider || !approval) throw denied();
        const preview = op.confirmPreview
          ? yield* confirmed(
              { appId: op.appId, presentation: op.handle },
              () =>
                item.approval !== approval ||
                item.attempted ||
                images.get(op.handle) !== item ||
                item.expiresAt <= Date.now(),
            )
          : undefined;
        if (item.proof) yield* check(item.proof);
        if (preview) yield* check(preview);
        if (
          item.approval !== approval ||
          images.get(op.handle) !== item ||
          item.attempted
        )
          throw denied();
        // Consume dispatch rights before the vault lookup. Recheck the connection
        // and this exact handle synchronously at the outbound transport boundary.
        item.attempted = true;
        const valid = () =>
          (!preview || preview.presented()) &&
          (!item.proof || item.proof.presented()) &&
          images.get(item.handle) === item &&
          item.approval === approval &&
          item.expiresAt > Date.now();
        const result = yield* provider
          .discord(approval.connectionId, op.content, {
            username: op.username,
            avatarUrl: op.avatarUrl,
            attachment: {
              data: item.data,
              mime: item.mime,
              expectedRevision: approval.revision,
              valid,
            },
          })
          .pipe(
            Effect.ensuring(
              Effect.sync(() => {
                item.approval = undefined;
              }),
            ),
          );
        return { message_id: result.message_id, confirmed: result.confirmed };
      }),
    );
  }
  function close() {
    for (const key of images.keys()) remove(key);
  }
  return { open, send, preview, list, invalidate, close };
}
