import { obsImageStoreLimits } from "@stream3/contracts";
import { setImmediate as yieldToLoop } from "node:timers/promises";
import { obsImageIdentity } from "./image-store.ts";
import { mockApplicationEndpoint } from "@stream3/providers/testing-transport";

const message =
  "Could not download the image. Use a reachable HTTP(S) PNG, JPEG, GIF or WebP image up to 8 MiB.";
function imageUrl(value: string, base?: URL) {
  const url = new URL(value, base);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error(message);
  if (base?.protocol === "https:" && url.protocol !== "https:")
    throw new Error(message);
  return url;
}

/** The source owner retains this actual promise, including uncooperative transport/body cleanup. */
export async function downloadObsImage(
  value: string,
  cancellation: AbortSignal,
  fetcher: typeof fetch = fetch,
) {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), 15000);
  const signal = AbortSignal.any([deadline.signal, cancellation]);
  try {
    let url = imageUrl(value);
    for (let redirects = 0; ; redirects++) {
      signal.throwIfAborted();
      const response = await fetcher(mockApplicationEndpoint(url), {
        method: "GET",
        redirect: "manual",
        credentials: "omit",
        headers: { Accept: "image/png, image/jpeg, image/gif, image/webp" },
        signal,
      });
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      let consumed = false;
      try {
        signal.throwIfAborted();
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const location = response.headers.get("location");
          if (redirects >= 3 || !location) throw new Error(message);
          url = imageUrl(location, url);
          continue;
        }
        if (!response.ok || !response.body) throw new Error(message);
        const length = response.headers.get("content-length");
        if (
          length !== null &&
          Number(length) > obsImageStoreLimits.maxImageBytes
        )
          throw new Error(message);
        reader = response.body.getReader();
        const buffer = Buffer.allocUnsafe(obsImageStoreLimits.maxImageBytes);
        let size = 0;
        let reads = 0;
        while (true) {
          if (++reads % 64 === 0) await yieldToLoop();
          signal.throwIfAborted();
          const chunk = await reader.read();
          signal.throwIfAborted();
          if (chunk.done) break;
          if (chunk.value.byteLength > obsImageStoreLimits.maxImageBytes - size)
            throw new Error(message);
          buffer.set(chunk.value, size);
          size += chunk.value.byteLength;
        }
        const bytes = Buffer.from(buffer.subarray(0, size));
        const identity = obsImageIdentity(bytes);
        consumed = true;
        return { bytes, ...identity };
      } finally {
        try {
          if (!consumed) {
            if (reader) await reader.cancel();
            else await response.body?.cancel();
          }
        } finally {
          reader?.releaseLock();
        }
      }
    }
  } catch {
    throw new Error(
      signal.aborted
        ? "Image download was cancelled or timed out; no image was imported."
        : message,
    );
  } finally {
    clearTimeout(timer);
  }
}
