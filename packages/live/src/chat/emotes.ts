import { NamePaints } from "./name-paints.ts";
import { providerFetch as fetch } from "@stream3/providers/testing-transport";
import {
  emoteProviders,
  type EmoteProvider,
  type ChatEmoteAsset,
  type ChatFragment,
  type ChatMessage,
  type ChatPlatform,
  type TwitchChatMessageOriginFields,
  type TwitchPyramidRow,
} from "@stream3/contracts";
import type { ChatAssetCache } from "./assets.ts";
import { safeChatAsset } from "./assets.ts";

type Variant = ChatEmoteAsset & { height: number };
type CatalogAsset = ChatEmoteAsset & { variants: Variant[] };
type Catalog = Map<string, CatalogAsset>;
type EmoteIdentity = Readonly<{
  provider: EmoteProvider;
  id: string;
  code: string;
}>;
type IdentityCatalog = Readonly<Record<string, EmoteIdentity>>;
type SelectedCatalog = {
  value: Catalog;
  identities: IdentityCatalog;
  complete: boolean;
};
export type TwitchPyramidEmoteSnapshot = Readonly<{
  channelId: string;
  catalogs: readonly Readonly<{
    provider: EmoteProvider;
    status: "ready" | "unavailable";
    global: IdentityCatalog;
    channel: IdentityCatalog;
  }>[];
}>;
const emptyIdentities: IdentityCatalog = Object.freeze(Object.create(null));
const pyramidProviders: readonly EmoteProvider[] = emoteProviders;
export const twitchPyramidEmoteTargetLimit = 20;
const selectedPyramidProviders = (providers: readonly EmoteProvider[]) =>
  emoteProviders.filter(
    (provider) =>
      provider === "bttv" || provider === "ffz" || providers.includes(provider),
  );
export function chooseEmoteVariant(
  variants: readonly Variant[],
  emoteSize: number,
): Variant | undefined {
  const sorted = [...variants].sort((a, b) => a.height - b.height);
  return (
    sorted.find((variant) => variant.height >= emoteSize * 1.5) ?? sorted.at(-1)
  );
}
type Entry = SelectedCatalog & {
  expires: number;
  available: boolean;
  pending?: Promise<void>;
};
const list = (value: unknown): any[] =>
  Array.isArray(value) ? value.slice(0, 2000) : [];
const absolute = (value: unknown) =>
  typeof value === "string"
    ? value.startsWith("//")
      ? `https:${value}`
      : value
    : "";

/** Public channel/global metadata only. Disabled providers perform no network requests. */
export class ProviderEmotes {
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private controller = new AbortController();
  private revision = 0;
  private retained = new Map<
    string,
    { references: number; providers: Record<EmoteProvider, number> }
  >();
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private decorated = new WeakMap<
    ChatMessage,
    { revision: number; variants: Map<string, ChatMessage> }
  >();
  private readonly paints: NamePaints;
  constructor(
    readonly assets: ChatAssetCache,
    readonly fetcher: typeof fetch = fetch,
    readonly now = Date.now,
  ) {
    this.paints = new NamePaints(
      assets,
      fetcher,
      now,
      this.controller.signal,
      () => {
        for (const listener of this.listeners) listener();
      },
    );
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private catalog(
    provider: EmoteProvider,
    platform?: ChatPlatform,
    channelId?: string,
  ) {
    const url = catalogUrl(provider, platform, channelId);
    if (!url || this.controller.signal.aborted)
      return new Map<string, CatalogAsset>();
    let entry = this.entries.get(url);
    if (!entry) {
      if (this.entries.size >= 64) {
        const pinned = this.retainedUrls();
        const evictable = [...this.entries].find(
          ([key, old]) => !old.pending && !pinned.has(key),
        );
        if (!evictable) return new Map<string, CatalogAsset>();
        this.entries.delete(evictable[0]);
      }
      entry = {
        value: new Map(),
        identities: emptyIdentities,
        complete: false,
        available: false,
        expires: 0,
      };
      this.entries.set(url, entry);
    }
    if (!entry.pending && entry.expires <= this.now()) {
      const current = entry;
      current.pending = this.load(url, provider, platform === undefined)
        .then((value) => {
          Object.assign(current, value);
          current.available = true;
          this.revision++;
          current.expires = this.now() + 5 * 60000;
        })
        .catch(() => {
          // Retain the last good set during outages; retry without blocking chat delivery.
          current.expires = this.now() + 60000;
          current.available = false;
        })
        .finally(() => {
          current.pending = undefined;
          if (!this.controller.signal.aborted)
            for (const listener of this.listeners) listener();
        });
    }
    return entry.value;
  }
  /** Lifecycle priming shares the display catalog owner and its coalesced loads. */
  warmTwitch(
    channelId: string,
    providers: readonly EmoteProvider[] = pyramidProviders,
  ): void {
    if (!catalogUrl("bttv", "twitch", channelId)) return;
    for (const provider of selectedPyramidProviders(providers)) {
      this.catalog(provider);
      this.catalog(provider, "twitch", channelId);
    }
  }
  /** Bounded lifecycle interest; all retained channels share one refresh wakeup. */
  retainTwitch(
    channelId: string,
    providers: readonly EmoteProvider[] = pyramidProviders,
  ): (() => void) | undefined {
    if (
      this.controller.signal.aborted ||
      !catalogUrl("bttv", "twitch", channelId)
    )
      return;
    let retained = this.retained.get(channelId);
    if (!retained) {
      if (this.retained.size >= twitchPyramidEmoteTargetLimit) return;
      retained = { references: 0, providers: { "7tv": 0, bttv: 0, ffz: 0 } };
      this.retained.set(channelId, retained);
    }
    const selected = selectedPyramidProviders(providers);
    retained.references++;
    for (const provider of selected) retained.providers[provider]++;
    this.warmTwitch(channelId, selected);
    this.scheduleRefresh();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (this.retained.get(channelId) !== retained) return;
      for (const provider of selected) retained.providers[provider]--;
      if (--retained.references === 0) this.retained.delete(channelId);
      if (!this.retained.size && this.refreshTimer) {
        clearTimeout(this.refreshTimer);
        this.refreshTimer = undefined;
      }
    };
  }
  private retainedUrls() {
    const urls = new Set<string>();
    for (const [channelId, retained] of this.retained)
      for (const provider of emoteProviders)
        if (retained.providers[provider]) {
          urls.add(catalogUrl(provider)!);
          urls.add(catalogUrl(provider, "twitch", channelId)!);
        }
    return urls;
  }
  private scheduleRefresh() {
    if (
      this.refreshTimer ||
      !this.retained.size ||
      this.controller.signal.aborted
    )
      return;
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined;
      for (const [channelId, retained] of this.retained)
        this.warmTwitch(
          channelId,
          emoteProviders.filter((provider) => retained.providers[provider] > 0),
        );
      this.scheduleRefresh();
    }, 60000);
    this.refreshTimer.unref();
  }
  /** Capturing identity facts never starts or refreshes a provider request. */
  snapshotTwitch(
    channelId: string,
    providers: readonly EmoteProvider[] = pyramidProviders,
  ): TwitchPyramidEmoteSnapshot {
    const read = (provider: EmoteProvider, channel?: string) => {
      const url = catalogUrl(
        provider,
        channel === undefined ? undefined : "twitch",
        channel,
      );
      const entry = url && this.entries.get(url);
      return {
        identities: entry ? entry.identities : emptyIdentities,
        ready:
          !!entry &&
          !this.controller.signal.aborted &&
          entry.available &&
          entry.complete &&
          entry.expires > this.now(),
      };
    };
    return Object.freeze({
      channelId,
      catalogs: Object.freeze(
        selectedPyramidProviders(providers).map((provider) => {
          const global = read(provider),
            channel = read(provider, channelId);
          return Object.freeze({
            provider,
            status:
              global.ready && channel.ready
                ? ("ready" as const)
                : ("unavailable" as const),
            global: global.identities,
            channel: channel.identities,
          });
        }),
      ),
    });
  }
  private async load(url: string, provider: EmoteProvider, global: boolean) {
    const response = await this.fetcher(url, {
      redirect: "error",
      signal: AbortSignal.any([
        this.controller.signal,
        AbortSignal.timeout(8000),
      ]),
    });
    if (response.status === 404) {
      await response.body?.cancel();
      return {
        value: new Map(),
        identities: emptyIdentities,
        complete: !global,
      };
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error("Emote catalog unavailable");
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.length;
        if (size > 8 * 1024 * 1024) throw new Error("Emote catalog too large");
        chunks.push(part.value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    return selectCatalog(
      provider,
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
    );
  }
  decorate(
    messages: ChatMessage[],
    enabled: readonly EmoteProvider[],
    channelIds: Partial<Record<ChatPlatform, string>> = {},
    emoteSize = 32,
    namePaint?: "7tv",
  ): ChatMessage[] {
    const catalogs = new Map<
      string,
      Partial<Record<EmoteProvider, { global: Catalog; channel: Catalog }>>
    >();
    return messages.map((message) => {
      // YouTube message channelId identifies the live chat; accountId identifies the creator.
      const channelId =
        message.platform === "youtube" ? channelIds.youtube : message.channelId;
      const key = `${message.platform}:${channelId ?? ""}`;
      let sets = catalogs.get(key);
      if (!sets) {
        sets = {};
        for (const provider of emoteProviders.filter((item) =>
          enabled.includes(item),
        ))
          sets[provider] = {
            global: this.catalog(provider),
            channel: this.catalog(provider, message.platform, channelId),
          };
        catalogs.set(key, sets);
      }
      const paint =
        namePaint &&
        (message.platform === "twitch" || message.platform === "kick")
          ? this.paints.resolve(message.platform, message.authorId)
          : undefined;
      const cacheKey = `${enabled.join(",")}:${channelId}:${emoteSize}:${namePaint ?? ""}`;
      let cached = this.decorated.get(message);
      if (cached?.revision !== this.revision) {
        cached = { revision: this.revision, variants: new Map() };
        this.decorated.set(message, cached);
      }
      const previous = cached.variants.get(cacheKey);
      if (previous && previous.namePaint === paint) {
        cached.variants.delete(cacheKey);
        cached.variants.set(cacheKey, previous);
        return previous;
      }
      const fragments = message.fragments.flatMap(
        (fragment): ChatFragment[] => {
          // Native emotes, cheers and mentions keep their original representation.
          if (fragment.image || fragment.staticImage || fragment.suffix) {
            const image = this.assets.resize(fragment.image, emoteSize);
            const staticImage = this.assets.resize(
              fragment.staticImage,
              emoteSize,
            );
            return [
              image === fragment.image && staticImage === fragment.staticImage
                ? fragment
                : { ...fragment, image, staticImage },
            ];
          }
          if (!enabled.length) return [fragment];
          const parts: ChatFragment[] = [];
          for (const token of fragment.text.split(/(\s+)/u)) {
            if (!token) continue;
            const matches: Partial<Record<EmoteProvider, ChatEmoteAsset>> = {};
            for (const provider of emoteProviders) {
              const entry =
                sets![provider]?.channel.get(token) ??
                sets![provider]?.global.get(token);
              const art =
                entry && chooseEmoteVariant(entry.variants, emoteSize);
              if (art) {
                const image = art.image && this.assets.register(art.image);
                if (image)
                  matches[provider] = {
                    animated: art.animated,
                    image,
                    staticImage:
                      art.staticImage && this.assets.register(art.staticImage),
                  };
              }
            }
            if (Object.keys(matches).length)
              parts.push({ text: token, emotes: matches });
            else if (parts.length && !parts.at(-1)!.emotes)
              parts.at(-1)!.text += token;
            else parts.push({ text: token });
          }
          return parts.length ? parts : [fragment];
        },
      );
      const value =
        !paint &&
        fragments.length === message.fragments.length &&
        fragments.every(
          (fragment, index) => fragment === message.fragments[index],
        )
          ? message
          : { ...message, fragments, ...(paint && { namePaint: paint }) };
      // Different editor/OBS sizes must not overwrite one another's warm rows.
      cached.variants.set(cacheKey, value);
      if (cached.variants.size > 4)
        cached.variants.delete(cached.variants.keys().next().value!);
      return value;
    });
  }
  async settled() {
    await this.paints.settled();
    await Promise.all(
      [...this.entries.values()].flatMap((entry) =>
        entry.pending ? [entry.pending] : [],
      ),
    );
  }
  close() {
    this.controller.abort();
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = undefined;
    this.retained.clear();
    this.listeners.clear();
  }
}

function catalogUrl(
  provider: EmoteProvider,
  platform?: ChatPlatform,
  channelId?: string,
) {
  if (platform && (!channelId || !/^[a-zA-Z0-9_-]{1,200}$/.test(channelId)))
    return;
  if (provider === "7tv")
    return platform
      ? `https://7tv.io/v3/users/${platform}/${channelId}`
      : "https://7tv.io/v3/emote-sets/global";
  if (provider === "bttv") {
    if (platform === "kick") return;
    return platform
      ? `https://api.betterttv.net/3/cached/users/${platform}/${channelId}`
      : "https://api.betterttv.net/3/cached/emotes/global";
  }
  if (platform === "kick") return;
  return platform
    ? `https://api.frankerfacez.com/v1/room/${platform === "youtube" ? "yt" : "id"}/${channelId}`
    : "https://api.frankerfacez.com/v1/set/global";
}

export function parseCatalog(provider: EmoteProvider, data: any): Catalog {
  return selectCatalog(provider, data).value;
}
function selectCatalog(provider: EmoteProvider, data: any): SelectedCatalog {
  const result: Catalog = new Map();
  const identities: Record<string, EmoteIdentity> = Object.create(null);
  let complete = true,
    identityCount = 0;
  const members = (value: unknown): any[] => {
    if (!Array.isArray(value) || value.length > 2000) complete = false;
    return list(value);
  };
  const add = (name: unknown, rawId: unknown, candidates: Variant[]) => {
    const identityId =
      typeof rawId === "number" && Number.isSafeInteger(rawId) && rawId >= 0
        ? String(rawId)
        : rawId;
    if (
      typeof name !== "string" ||
      !name ||
      name.length > 100 ||
      /[\s\p{Cc}\p{Cf}]/u.test(name) ||
      typeof identityId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(identityId)
    )
      complete = false;
    else {
      const prior = identities[name];
      if (prior && prior.id !== identityId) complete = false;
      else if (!prior) {
        if (++identityCount > 2000) complete = false;
        else
          identities[name] = Object.freeze({
            provider,
            id: identityId,
            code: name,
          });
      }
    }
    if (
      typeof name !== "string" ||
      !name ||
      name.length > 100 ||
      /\s/u.test(name)
    )
      return;
    const variants = candidates
      .filter(
        (art) =>
          Number.isFinite(art.height) &&
          art.height > 0 &&
          art.image &&
          safeChatAsset(art.image),
      )
      .map((art) => ({
        ...art,
        staticImage:
          art.staticImage && safeChatAsset(art.staticImage)
            ? art.staticImage
            : undefined,
      }));
    const selected = chooseEmoteVariant(variants, 32);
    if (selected)
      result.set(name, {
        image: selected.image,
        staticImage: selected.staticImage,
        animated: selected.animated,
        variants,
      });
  };
  if (provider === "7tv") {
    const rows =
      data?.emote_set === null ? [] : (data?.emote_set?.emotes ?? data?.emotes);
    for (const emote of members(rows)) {
      if (emote.flags & 1 || emote.data?.flags & 256) continue;
      if (
        emote.id !== undefined &&
        emote.data?.id !== undefined &&
        emote.id !== emote.data.id
      )
        complete = false;
      const host = emote.data?.host;
      const base = absolute(host?.url);
      const animated = emote.data?.animated === true;
      add(
        emote.name,
        emote.id ?? emote.data?.id,
        list(host?.files)
          .filter(
            (file) => file.format === "WEBP" && /^[\w.-]+$/.test(file.name),
          )
          .map((file) => {
            const still =
              file.static_name ?? file.name.replace(/\.webp$/, "_static.webp");
            return {
              height:
                file.height ??
                (Number(/^(\d+)x/.exec(file.name)?.[1]) * 32 || file.width),
              image: `${base}/${file.name}`,
              staticImage:
                animated && /^[\w.-]+$/.test(still)
                  ? `${base}/${still}`
                  : `${base}/${file.name}`,
              animated,
            };
          }),
      );
    }
  } else if (provider === "bttv") {
    for (const emote of Array.isArray(data)
      ? members(data)
      : [...members(data?.sharedEmotes), ...members(data?.channelEmotes)]) {
      if (emote.modifier) continue;
      if (!/^[a-zA-Z0-9_-]{1,100}$/.test(emote.id)) {
        complete = false;
        continue;
      }
      add(
        emote.code,
        emote.id,
        [28, 56, 112].map((height, index) => {
          const base = `https://cdn.betterttv.net/emote/${emote.id}/${index + 1}x`;
          return {
            height,
            image: `${base}.webp`,
            staticImage: `${base}.png`,
            animated: emote.animated === true || emote.imageType === "gif",
          };
        }),
      );
    }
  } else {
    const ids = Array.isArray(data?.default_sets)
      ? data.default_sets
      : [data?.room?.set];
    if (
      ids.length > 20 ||
      ids.some(
        (id: unknown) => !(typeof id === "string" || typeof id === "number"),
      )
    )
      complete = false;
    for (const id of ids.slice(0, 20))
      for (const emote of members(data?.sets?.[id]?.emoticons)) {
        if (emote.modifier || emote.modifier_flags) continue;
        const sizes = (urls: any) =>
          Object.keys(urls ?? {})
            .filter((key) => ["1", "2", "4"].includes(key))
            .map(Number)
            .sort((a, b) => a - b);
        const animatedSizes = sizes(emote.animated);
        const stillSizes = sizes(emote.urls);
        const stillAt = (size: number) =>
          absolute(
            emote.urls?.[
              stillSizes.find((scale) => scale >= size) ?? stillSizes.at(-1)!
            ],
          );
        add(
          emote.name,
          emote.id,
          (animatedSizes.length ? animatedSizes : stillSizes).map((scale) => {
            const image = absolute(emote.animated?.[scale]);
            return {
              height: (emote.height || 32) * scale,
              image: image
                ? `${image.replace(/\.webp$/, "")}.webp`
                : stillAt(scale),
              staticImage: stillAt(scale),
              animated: !!image,
            };
          }),
        );
      }
  }
  return { value: result, identities: Object.freeze(identities), complete };
}

const unknownRow: TwitchPyramidRow = Object.freeze({ kind: "unknown" });
const breakRow: TwitchPyramidRow = Object.freeze({ kind: "break" });
/** Pure recognition over complete authenticated fragments; no display truncation or asset lookup. */
export function resolveTwitchPyramidRow(
  origin: TwitchChatMessageOriginFields,
  snapshot: TwitchPyramidEmoteSnapshot,
): TwitchPyramidRow {
  const source =
    origin.source_broadcaster_user_id ?? origin.broadcaster_user_id;
  if (snapshot.channelId !== source) return unknownRow;
  type Unit = { provider: "twitch" | EmoteProvider; id: string; code: string };
  const tokens: Array<{ text: string; native?: Unit; mixed: boolean }> = [];
  let token = { text: "", native: undefined as Unit | undefined, mixed: false };
  const flush = () => {
    if (token.text) tokens.push(token);
    token = { text: "", native: undefined, mixed: false };
  };
  for (const fragment of origin.message_fragments) {
    if (fragment.type === "emote") {
      if (
        !fragment.emote ||
        !/^[a-zA-Z0-9_-]{1,512}$/.test(fragment.emote.id) ||
        !fragment.text ||
        fragment.text.length > 200 ||
        /[\s\p{Cc}\p{Cf}]/u.test(fragment.text)
      )
        return unknownRow;
      token.mixed ||= !!token.text;
      token.text += fragment.text;
      token.native = {
        provider: "twitch",
        id: fragment.emote.id,
        code: fragment.text,
      };
    } else if (fragment.type === "text") {
      for (const part of fragment.text.split(/(\s+)/u)) {
        if (!part) continue;
        if (/^\s+$/u.test(part)) flush();
        else {
          token.mixed ||= !!token.native;
          token.text += part;
        }
      }
    } else return breakRow;
    if (tokens.length > 100) return unknownRow;
  }
  flush();
  if (tokens.length > 100) return unknownRow;
  if (!tokens.length) return breakRow;
  if (tokens.some((item) => item.mixed)) return breakRow;
  if (
    tokens.some((item) => !item.native) &&
    (!snapshot.catalogs.length ||
      snapshot.catalogs.some((catalog) => catalog.status !== "ready"))
  )
    return unknownRow;
  let unit: Unit | undefined;
  for (const item of tokens) {
    const selected =
      item.native ??
      snapshot.catalogs.flatMap((catalog) => {
        const identity =
          catalog.channel[item.text] ?? catalog.global[item.text];
        return identity ? [identity] : [];
      })[0];
    if (!selected) return breakRow;
    if (
      unit &&
      (unit.provider !== selected.provider ||
        unit.id !== selected.id ||
        unit.code !== selected.code)
    )
      return breakRow;
    unit = selected;
  }
  return Object.freeze({
    kind: "row",
    provider: unit!.provider,
    emoteId: unit!.id,
    emoteName: unit!.code,
    width: tokens.length,
  });
}
