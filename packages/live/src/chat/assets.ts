import { providerFetch as fetch } from "@stream3/providers/testing-transport";
import { createHash } from "node:crypto";
import {
  mkdir,
  readdir,
  readFile,
  stat,
  unlink,
  writeFile,
  rename,
} from "node:fs/promises";
import { join } from "node:path";

import { isChatAssetUrl } from "@stream3/contracts";
export { isChatAssetUrl as safeChatAsset } from "@stream3/contracts";
const maxBytes = 8 * 1024 * 1024;
const maxCacheBytes = 128 * 1024 * 1024;
const maxCacheFiles = 2048;
const maxCacheAgeMs = 30 * 86400000;
/** Immutable CDN bytes are cached intact: animated GIF/WebP assets never get rasterized. */
export class ChatAssetCache {
  private urls = new Map<string, string>();
  private pending = new Map<string, Promise<{ bytes: Buffer; mime: string }>>();
  private failures = new Map<string, number>();
  private controller = new AbortController();
  private active = 0;
  private queue: (() => void)[] = [];
  private ready: Promise<void>;
  private pruning: Promise<void> = Promise.resolve();
  private files = new Map<string, { size: number; modifiedAt: number }>();
  private cacheBytes = 0;
  private pruneTimer?: ReturnType<typeof setTimeout>;
  private closed = false;
  constructor(
    readonly directory: string,
    readonly fetcher: typeof fetch = fetch,
  ) {
    this.ready = mkdir(directory, { recursive: true })
      .then(() => this.indexFiles())
      .then(() => this.prune())
      .catch(() => {});
  }
  register(url: string): string | undefined {
    if (!isChatAssetUrl(url)) return;
    const id = createHash("sha256").update(url).digest("hex");
    this.urls.delete(id);
    this.urls.set(id, url);
    if (this.urls.size > 4096) this.urls.delete(this.urls.keys().next().value!);
    return `/chat-assets/${id}`;
  }
  /** Only resolve an already registered opaque asset reference; never fetch here. */
  source(path: string): string | undefined {
    if (!/^\/chat-assets\/[a-f0-9]{64}$/.test(path)) return;
    return this.urls.get(path.slice("/chat-assets/".length));
  }
  resize(path: string | undefined, emoteSize: number) {
    if (!path?.startsWith("/chat-assets/")) return path;
    const url = this.urls.get(path.slice("/chat-assets/".length));
    if (
      !url?.startsWith("https://static-cdn.jtvnw.net/emoticons/v2/") ||
      !/\/(static|animated|default)\/(dark|light)\/[123]\.0$/.test(url)
    )
      return path;
    const pixels = emoteSize * 1.5;
    const scale = pixels <= 28 ? "1.0" : pixels <= 56 ? "2.0" : "3.0";
    return this.register(url.replace(/[123]\.0$/, scale)) ?? path;
  }
  async get(id: string) {
    if (!/^[a-f0-9]{64}$/.test(id) || !this.urls.has(id))
      throw new Error("Unknown chat asset");
    const previous = this.pending.get(id);
    if (previous) return previous;
    if (this.pending.size >= 512) throw new Error("Chat image queue is full");
    const work = this.queuedLoad(id, this.urls.get(id)!);
    this.pending.set(id, work);
    try {
      return await work;
    } finally {
      this.pending.delete(id);
    }
  }
  private async queuedLoad(id: string, url: string) {
    if (this.active < 6) this.active++;
    else await new Promise<void>((resolve) => this.queue.push(resolve));
    try {
      return await this.load(id, url);
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.active--;
    }
  }
  private async load(id: string, url: string) {
    await this.ready;
    const file = join(this.directory, id);
    try {
      const bytes = await readFile(file);
      const mime = (await readFile(`${file}.mime`, "utf8")).trim();
      if (bytes.length <= maxBytes && validMime(mime)) return { bytes, mime };
    } catch {
      /* Cold or evicted asset. */
    }
    if ((this.failures.get(id) ?? 0) > Date.now())
      throw new Error("Chat asset temporarily unavailable");
    try {
      const response = await this.fetcher(url, {
        redirect: "error",
        signal: AbortSignal.any([
          this.controller.signal,
          AbortSignal.timeout(10000),
        ]),
      });
      const mime = response.headers.get("content-type")?.split(";")[0] ?? "";
      if (
        !response.ok ||
        !validMime(mime) ||
        Number(response.headers.get("content-length")) > maxBytes
      ) {
        await response.body?.cancel().catch(() => {});
        throw new Error("Invalid chat asset");
      }
      const chunks: Buffer[] = [];
      let size = 0;
      if (!response.body) throw new Error("Empty chat asset");
      const reader = response.body.getReader();
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.length;
          if (size > maxBytes) throw new Error("Chat asset too large");
          chunks.push(Buffer.from(part.value));
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
      const bytes = Buffer.concat(chunks);
      // Cache failures must not prevent a successfully downloaded image from displaying.
      try {
        await writeFile(`${file}.tmp`, bytes);
        await rename(`${file}.tmp`, file);
        this.cacheBytes += bytes.length - (this.files.get(id)?.size ?? 0);
        this.files.set(id, { size: bytes.length, modifiedAt: Date.now() });
        try {
          await writeFile(`${file}.mime`, mime);
        } finally {
          // Ordinary downloads return immediately. Pressure cleanup uses the index,
          // keeping the hard budgets without rescanning thousands of files.
          if (
            this.files.size > maxCacheFiles ||
            this.cacheBytes > maxCacheBytes
          )
            await this.prune();
          else this.schedulePrune();
        }
      } catch {
        /* A full/read-only cache still permits live rendering. */
      }
      this.failures.delete(id);
      return { bytes, mime };
    } catch (error) {
      this.failures.set(id, Date.now() + 30000);
      if (this.failures.size > 4096)
        this.failures.delete(this.failures.keys().next().value!);
      throw error;
    }
  }
  private schedulePrune() {
    if (this.closed || this.pruneTimer) return;
    this.pruneTimer = setTimeout(() => {
      this.pruneTimer = undefined;
      void this.prune().catch(() => {});
    }, 1000);
    this.pruneTimer.unref();
  }
  private prune() {
    clearTimeout(this.pruneTimer);
    this.pruneTimer = undefined;
    const work = this.pruning.catch(() => {}).then(() => this.pruneFiles());
    this.pruning = work;
    return work;
  }
  private async indexFiles() {
    const names = (await readdir(this.directory)).filter((name) =>
      /^[a-f0-9]{64}$/.test(name),
    );
    await Promise.all(
      names.map(async (name) => {
        try {
          const info = await stat(join(this.directory, name));
          this.files.set(name, { size: info.size, modifiedAt: info.mtimeMs });
          this.cacheBytes += info.size;
        } catch {
          /* An externally removed file needs no cache entry. */
        }
      }),
    );
  }
  private async pruneFiles() {
    const files = [...this.files.entries()].sort(
      (a, b) => b[1].modifiedAt - a[1].modifiedAt,
    );
    let size = 0;
    for (const [index, [name, info]] of files.entries()) {
      size += info.size;
      if (
        index >= maxCacheFiles ||
        size > maxCacheBytes ||
        Date.now() - info.modifiedAt > maxCacheAgeMs
      ) {
        try {
          await unlink(join(this.directory, name)).catch(
            (error: NodeJS.ErrnoException) => {
              if (error.code !== "ENOENT") throw error;
            },
          );
          // Another download can replace an entry while a prune is awaiting I/O.
          if (this.files.get(name) === info) {
            this.files.delete(name);
            this.cacheBytes -= info.size;
            await unlink(join(this.directory, `${name}.mime`)).catch(() => {});
          }
        } catch {
          /* Retry a locked file on a later cleanup. */
        }
      }
    }
  }
  close() {
    this.closed = true;
    clearTimeout(this.pruneTimer);
    this.controller.abort();
  }
}
function validMime(mime: string) {
  return ["image/png", "image/gif", "image/webp", "image/jpeg"].includes(mime);
}
