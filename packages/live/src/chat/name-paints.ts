import * as Schema from "effect/Schema";
import { ChatNamePaintSchema, type ChatNamePaint } from "@stream3/contracts";
import type { ChatAssetCache } from "./assets.ts";

// Deliberately request only presentation fields. No account token is needed.
const fields = `style { activePaint { id name data { layers { opacity ty {
  __typename
  ... on PaintLayerTypeSingleColor { color { r g b a } }
  ... on PaintLayerTypeLinearGradient { angle repeating stops { at color { r g b a } } }
  ... on PaintLayerTypeRadialGradient { shape repeating stops { at color { r g b a } } }
  ... on PaintLayerTypeImage { images { url frameCount scale mime } }
} } shadows { color { r g b a } blur offsetX offsetY } } } }`;
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const bounded = (value: unknown, limit: number) =>
  Array.isArray(value) ? value.slice(0, limit).map(record) : [];
function color(value: unknown) {
  const { r, g, b, a } = record(value);
  const bytes = [r, g, b, a];
  if (
    !bytes.every(
      (part): part is number =>
        typeof part === "number" &&
        Number.isInteger(part) &&
        part >= 0 &&
        part <= 255,
    )
  )
    return;
  return "#" + bytes.map((v) => v.toString(16).padStart(2, "0")).join("");
}
function extent(value: unknown, min: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(32, Math.max(min, value))
    : 0;
}
export function projectNamePaint(
  value: unknown,
  assets: Pick<ChatAssetCache, "register">,
): ChatNamePaint | undefined {
  const { id, name, data } = record(value);
  const { layers, shadows } = record(data);
  const output: unknown[] = [];
  for (const { opacity, ty } of bounded(layers, 4)) {
    const layer = record(ty);
    switch (layer.__typename) {
      case "PaintLayerTypeSingleColor":
        output.push({ kind: "color", opacity, color: color(layer.color) });
        break;
      case "PaintLayerTypeLinearGradient":
      case "PaintLayerTypeRadialGradient": {
        const stops = bounded(layer.stops, 8).map((s) => ({
          at: s.at,
          color: color(s.color),
        }));
        const common = { opacity, repeating: layer.repeating, stops };
        output.push(
          layer.__typename === "PaintLayerTypeLinearGradient"
            ? { kind: "linear", angle: layer.angle, ...common }
            : {
                kind: "radial",
                shape: layer.shape === "CIRCLE" ? "circle" : "ellipse",
                ...common,
              },
        );
        break;
      }
      case "PaintLayerTypeImage": {
        const candidate = bounded(layer.images, 24).find(
          (x) =>
            x.mime === "image/webp" &&
            typeof x.url === "string" &&
            x.url.startsWith("https://cdn.7tv.app/"),
        );
        if (!candidate || typeof candidate.url !== "string") break;
        const image = assets.register(candidate.url);
        if (image)
          output.push({
            kind: "image",
            image,
            animated:
              typeof candidate.frameCount === "number" &&
              candidate.frameCount > 1,
            opacity,
          });
        break;
      }
    }
  }
  const result = {
    provider: "7tv",
    id,
    name,
    layers: output,
    shadows: bounded(shadows, 3).map((s) => ({
      color: color(s.color),
      blur: extent(s.blur, 0),
      offsetX: extent(s.offsetX, -32),
      offsetY: extent(s.offsetY, -32),
    })),
  };
  return Schema.is(ChatNamePaintSchema)(result) ? result : undefined;
}
type Lookup = { platform: "twitch" | "kick"; id: string; key: string };
type Entry = { expires: number; paint?: ChatNamePaint };
const maxPending = 128;

/** Opt-in only. One bounded queue for all authorized component windows in this host. */
export class NamePaints {
  private readonly cache = new Map<string, Entry>();
  private readonly pending = new Map<string, Lookup>();
  private task?: Promise<void>;
  private nextRequest = 0;
  private windowEnd = 0;
  private remaining = 0;
  constructor(
    private readonly assets: Pick<ChatAssetCache, "register">,
    private readonly request: typeof fetch,
    private readonly now: () => number,
    private readonly signal: AbortSignal,
    private readonly changed: () => void,
  ) {}
  resolve(platform: "twitch" | "kick", id: string) {
    if (this.signal.aborted || !/^\d{1,32}$/.test(id)) return;
    const key = platform + ":" + id;
    const entry = this.cache.get(key);
    if (entry && entry.expires > this.now()) return entry.paint;
    if (
      this.pending.size < maxPending &&
      !this.pending.has(key) &&
      this.nextRequest <= this.now()
    ) {
      this.pending.set(key, { key, id, platform });
      this.task ??= Promise.resolve().then(() => this.drain());
    }
    return entry?.paint;
  }
  async settled() {
    await this.task;
  }
  private async drain() {
    try {
      while (this.pending.size && !this.signal.aborted) {
        const now = this.now();
        if (now >= this.windowEnd) {
          this.windowEnd = now + 60000;
          this.remaining = 24;
        }
        if (!this.remaining) {
          this.pending.clear();
          this.nextRequest = this.windowEnd;
          return;
        }
        this.remaining--;
        const batch = Array.from(this.pending.values()).slice(0, 8);
        let changed = false;
        try {
          const { data, errors } = record(await this.lookup(batch));
          if (errors || !data) throw Error("7TV paint lookup unavailable");
          for (const [i, { key }] of batch.entries()) {
            const paint = projectNamePaint(
              record(record(record(data)["u" + i]).style).activePaint,
              this.assets,
            );
            const old = this.cache.get(key);
            const different =
              JSON.stringify(old?.paint) !== JSON.stringify(paint);
            changed ||= different;
            this.cache.delete(key);
            this.cache.set(key, {
              expires: this.now() + 300000,
              paint: different ? paint : old?.paint,
            });
            if (this.cache.size > 2048)
              this.cache.delete(this.cache.keys().next().value!);
            this.pending.delete(key);
          }
        } catch {
          // A provider outage must not block delivery or cause retries for every chat line.
          this.pending.clear();
          this.nextRequest = this.now() + 60000;
        }
        if (changed && !this.signal.aborted) this.changed();
      }
    } finally {
      this.task = undefined;
    }
  }
  private async lookup(batch: Lookup[]) {
    const definitions = batch.map((_, i) => "$id" + i + ":String!").join(",");
    const query =
      "query(" +
      definitions +
      ") { users { " +
      batch
        .map(
          ({ platform }, i) =>
            "u" +
            i +
            ":userByConnection(platform:" +
            platform.toUpperCase() +
            ",platformId:$id" +
            i +
            "){" +
            fields +
            "}",
        )
        .join(" ") +
      " } }";
    const response = await this.request("https://api.7tv.app/v4/gql", {
      method: "POST",
      headers: { "content-type": "application/json" },
      redirect: "error",
      signal: AbortSignal.any([this.signal, AbortSignal.timeout(4500)]),
      body: JSON.stringify({
        query,
        variables: Object.fromEntries(batch.map(({ id }, i) => ["id" + i, id])),
      }),
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw Error("Paint lookup unavailable");
    }
    const reader = response.body.getReader();
    let bytes = 0;
    const chunks: Uint8Array[] = [];
    try {
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        bytes += next.value.byteLength;
        if (bytes > 256 * 1024) throw Error("Paint response too large");
        chunks.push(next.value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const payload = record(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    return { data: record(payload.data).users, errors: payload.errors };
  }
}
