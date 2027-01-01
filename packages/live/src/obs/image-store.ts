import { createHash, randomUUID } from "node:crypto";
import * as Schema from "effect/Schema";
import {
  ObsImageStoreReplies,
  ObsImageDigestSchema,
  ObsImageTransferIdSchema,
  ObsImageImportIdentitySchema,
  obsImageStoreLimits,
  type ObsImageAsset,
  type ObsImageTransfer,
} from "@stream3/contracts";
import type { ObsRequests } from "./client.ts";

const decoders = {
  imageStoreStatus: Schema.decodeUnknownSync(
    ObsImageStoreReplies.imageStoreStatus,
  ),
  imageStoreList: Schema.decodeUnknownSync(ObsImageStoreReplies.imageStoreList),
  imageStoreBegin: Schema.decodeUnknownSync(
    ObsImageStoreReplies.imageStoreBegin,
  ),
  imageStoreChunk: Schema.decodeUnknownSync(
    ObsImageStoreReplies.imageStoreChunk,
  ),
  imageStoreCommit: Schema.decodeUnknownSync(
    ObsImageStoreReplies.imageStoreCommit,
  ),
  imageStoreAbort: Schema.decodeUnknownSync(
    ObsImageStoreReplies.imageStoreAbort,
  ),
  imageStoreDelete: Schema.decodeUnknownSync(
    ObsImageStoreReplies.imageStoreDelete,
  ),
};
type Method = keyof typeof ObsImageStoreReplies;
type Reply<K extends Method> = Schema.Schema.Type<
  (typeof ObsImageStoreReplies)[K]
>;
type Success<K extends Method> = Extract<Reply<K>, { success: true }>;
export class ObsImageStoreError extends Error {
  constructor(
    readonly code:
      | "invalid"
      | "busy"
      | "conflict"
      | "not-found"
      | "quota"
      | "expired"
      | "io"
      | "storage-layout"
      | "closing"
      | "unsupported"
      | "cancelled"
      | "connection"
      | "transport"
      | "invalid-response",
    message: string,
  ) {
    super(message);
    this.name = "ObsImageStoreError";
  }
}
const messages = {
  invalid: "The production engine rejected invalid image data.",
  busy: "An image transfer is still active. Wait or abort that transfer before retrying.",
  conflict:
    "The image transfer identity changed. Refresh its status before retrying.",
  "not-found":
    "The image transfer was not found. Refresh its status before retrying.",
  quota:
    "The image store is full. Remove an unneeded managed image before importing another.",
  expired: "The image transfer expired. Import the image again.",
  "storage-layout":
    "The managed image folder contains a junction or reparse point below the profile root. Use a regular folder for production data.",
  io: "The production engine could not access its managed image store.",
  closing: "The image store is shutting down.",
  unsupported: "Update stream3 to use managed image storage.",
} as const;
function imageFormat(bytes: Buffer): "png" | "jpeg" | "gif" | "webp" {
  if (bytes.length < 12 || bytes.length > obsImageStoreLimits.maxImageBytes)
    throw new ObsImageStoreError("invalid", "Choose an image up to 8 MiB.");
  if (
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpeg";
  if (["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString("ascii")))
    return "gif";
  if (
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  )
    return "webp";
  throw new ObsImageStoreError(
    "invalid",
    "Use a PNG, JPEG, GIF or WebP image.",
  );
}
/** Inspect caller-owned stable bytes before durable preparation; native commit validates the container. */
export function obsImageIdentity(bytes: Uint8Array) {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const format = imageFormat(view);
  return {
    digest: createHash("sha256").update(view).digest("hex"),
    format,
    size: view.length,
  };
}
/** One bounded engine command chain. Captured connection ownership never changes mid-transfer. */
export class ObsImageStore {
  private busy = false;
  constructor(
    private readonly client: ObsRequests,
    private readonly captureConnection: () => () => void,
  ) {}
  private async own<T>(
    work: (check: () => void) => Promise<T>,
    cancellation?: AbortSignal,
    completion: "caller" | "settled" = "caller",
  ): Promise<T> {
    if (this.busy) throw new ObsImageStoreError("busy", messages.busy);
    if (cancellation?.aborted)
      throw new ObsImageStoreError(
        "cancelled",
        "Image operation was cancelled.",
      );
    let current: () => void;
    try {
      current = this.captureConnection();
      current();
    } catch {
      throw new ObsImageStoreError(
        "connection",
        "Reconnect the production engine before using its image store.",
      );
    }
    this.busy = true;
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), 30000);
    const signal = cancellation
      ? AbortSignal.any([deadline.signal, cancellation])
      : deadline.signal;
    const check = () => {
      if (signal.aborted)
        throw new ObsImageStoreError(
          "cancelled",
          "Image operation ended. Refresh its status before retrying.",
        );
      try {
        current();
      } catch {
        throw new ObsImageStoreError(
          "connection",
          "The engine connection changed. Refresh image-store status after reconnecting.",
        );
      }
    };
    let rejectAbort: () => void = () => {};
    const cancelled = new Promise<never>((_, reject) => {
      rejectAbort = () =>
        reject(
          new ObsImageStoreError(
            "cancelled",
            "Image operation ended. Refresh its status before retrying.",
          ),
        );
      if (completion === "caller")
        signal.addEventListener("abort", rejectAbort, { once: true });
    });
    const actual = (async () => {
      check();
      return await work(check);
    })().finally(() => {
      this.busy = false;
      clearTimeout(timer);
      signal.removeEventListener("abort", rejectAbort);
    });
    try {
      return await (completion === "settled"
        ? actual
        : Promise.race([actual, cancelled]));
    } finally {
      signal.removeEventListener("abort", rejectAbort);
    }
  }
  private async request<K extends Method>(
    method: K,
    data: Record<string, string | number>,
    check: () => void,
    acceptFinal?: (reply: Success<K>) => boolean,
  ): Promise<Success<K>> {
    check();
    let raw: unknown;
    try {
      raw = await this.client.call(method, data, check);
    } catch (error) {
      check();
      if (error instanceof ObsImageStoreError) throw error;
      throw new ObsImageStoreError(
        "transport",
        "image-store response was not received. Refresh status before retrying. An import may have completed.",
      );
    }
    let reply: Reply<K>;
    try {
      reply = decoders[method](raw) as Reply<K>;
    } catch {
      throw new ObsImageStoreError(
        "invalid-response",
        "The production engine returned an invalid image-store response. Update stream3 and retry the connection.",
      );
    }
    if (!reply.success)
      throw new ObsImageStoreError(reply.error, messages[reply.error]);
    const success = reply as Success<K>;
    // A validated final import response is evidence of a retained asset, even after late cancellation.
    if (acceptFinal?.(success)) return success;
    check();
    return success;
  }
  status(
    cancellation?: AbortSignal,
    completion: "caller" | "settled" = "caller",
  ) {
    return this.own(
      (check) => this.request("imageStoreStatus", {}, check),
      cancellation,
      completion,
    );
  }
  snapshot(cancellation?: AbortSignal) {
    return this.own(async (check) => {
      const status = await this.request("imageStoreStatus", {}, check);
      const assets = (await this.request("imageStoreList", {}, check)).assets;
      return { ...status, assets };
    }, cancellation);
  }
  list(cancellation?: AbortSignal) {
    return this.own(async (check) => {
      await this.request("imageStoreStatus", {}, check);
      return (await this.request("imageStoreList", {}, check)).assets;
    }, cancellation);
  }
  abort(
    transferId: string,
    cancellation?: AbortSignal,
    completion: "caller" | "settled" = "caller",
    confirmed?: (aborted: boolean) => void,
  ) {
    return this.own(
      async (check) => {
        if (!Schema.is(ObsImageTransferIdSchema)(transferId))
          throw new ObsImageStoreError(
            "invalid",
            "Invalid image transfer identity.",
          );
        await this.request("imageStoreStatus", {}, check);
        return (
          await this.request(
            "imageStoreAbort",
            { transferId },
            check,
            (reply) => {
              confirmed?.(reply.aborted);
              return true;
            },
          )
        ).aborted;
      },
      cancellation,
      completion,
    );
  }
  delete(
    digest: string,
    cancellation?: AbortSignal,
    completion: "caller" | "settled" = "caller",
    confirmed?: (deleted: boolean) => void,
  ) {
    return this.own(
      async (check) => {
        if (!Schema.is(ObsImageDigestSchema)(digest))
          throw new ObsImageStoreError(
            "invalid",
            "Invalid managed image identity.",
          );
        await this.request("imageStoreStatus", {}, check);
        return (
          await this.request("imageStoreDelete", { digest }, check, (reply) => {
            confirmed?.(reply.deleted);
            return true;
          })
        ).deleted;
      },
      cancellation,
      completion,
    );
  }
  import(
    bytes: Uint8Array,
    cancellation?: AbortSignal,
    completion: "caller" | "settled" = "caller",
    confirmed?: (asset: ObsImageAsset) => void,
  ): Promise<ObsImageAsset> {
    if (bytes.byteLength > obsImageStoreLimits.maxImageBytes)
      return Promise.reject(
        new ObsImageStoreError("invalid", "Choose an image up to 8 MiB."),
      );
    // Acquire the slot before copying; callers cannot accumulate retained image buffers behind pending engine work.
    return this.own(
      async (check) => {
        const image = Buffer.from(bytes);
        const { format, digest, size } = obsImageIdentity(image);
        const same = (value: {
          digest: string;
          format: string;
          size: number;
        }) =>
          value.digest === digest &&
          value.format === format &&
          value.size === size;
        const status = await this.request("imageStoreStatus", {}, check);
        let transfer: ObsImageTransfer;
        if (status.transfer) {
          if (!same(status.transfer))
            throw new ObsImageStoreError("busy", messages.busy);
          transfer = status.transfer;
        } else {
          const transferId = randomUUID();
          const begin = await this.request(
            "imageStoreBegin",
            { transferId, digest, format, size },
            check,
            (reply) => {
              if (!reply.asset) return false;
              if (!same(reply.asset))
                throw new ObsImageStoreError("conflict", messages.conflict);
              confirmed?.(reply.asset);
              return true;
            },
          );
          if (begin.asset) {
            if (!same(begin.asset))
              throw new ObsImageStoreError("conflict", messages.conflict);
            return begin.asset;
          }
          transfer = begin.transfer;
          if (transfer.transferId !== transferId)
            throw new ObsImageStoreError("conflict", messages.conflict);
        }
        const identity = Schema.decodeUnknownSync(ObsImageImportIdentitySchema)(
          {
            transferId: transfer.transferId,
            digest,
            format,
            size,
          },
        );
        if (!same(transfer))
          throw new ObsImageStoreError("conflict", messages.conflict);
        while (transfer.received < size) {
          check();
          const offset = transfer.received;
          const chunk = image.subarray(
            offset,
            Math.min(size, offset + obsImageStoreLimits.maxChunkBytes),
          );
          const next = (
            await this.request(
              "imageStoreChunk",
              {
                transferId: identity.transferId,
                offset,
                bytes: chunk.toString("base64"),
              },
              check,
            )
          ).transfer;
          if (
            !same(next) ||
            next.transferId !== identity.transferId ||
            next.received !== offset + chunk.length
          )
            throw new ObsImageStoreError("conflict", messages.conflict);
          transfer = next;
        }
        const asset = (
          await this.request("imageStoreCommit", identity, check, (reply) => {
            if (!same(reply.asset))
              throw new ObsImageStoreError("conflict", messages.conflict);
            confirmed?.(reply.asset);
            return true;
          })
        ).asset;
        if (!same(asset))
          throw new ObsImageStoreError("conflict", messages.conflict);
        return asset;
      },
      cancellation,
      completion,
    );
  }
}
