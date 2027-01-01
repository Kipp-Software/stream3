import { type PluginAsset, type PluginRemoteMedia } from "./assets";
import { PlayerReceiptSchema, type PlayerReceipt } from "./player";
import * as Schema from "effect/Schema";
const readReceipt = Schema.decodeUnknownOption(PlayerReceiptSchema, {
  onExcessProperty: "error",
});

/** Canonical frame input: author HTML plus every asset map/CSP descriptor. */
export function pluginFrameContent(component: {
  readonly html: string;
  readonly assets?: readonly PluginAsset[];
  readonly remoteMedia?: PluginRemoteMedia;
  readonly chatAssets?: boolean;
  readonly mediaAppId?: string;
}): string {
  return JSON.stringify([
    component.html,
    (component.assets ?? []).map((asset) => [
      asset.path,
      asset.hash,
      asset.mime,
      asset.bytes,
    ]),
    component.remoteMedia?.images ?? [],
    component.remoteMedia?.media ?? [],
    component.chatAssets === true,
    component.mediaAppId ?? null,
  ]);
}

const choicePattern = /^[a-z0-9-]{1,32}$/;
export const isFrameChoice = (input: unknown): input is string =>
  typeof input === "string" && choicePattern.test(input);

/** Latest summaries may coalesce; this bridge is not a durable event executor. */
export function createPluginFrameSender<T>(
  port: MessagePort,
  mountId: string,
  onPlayback?: (receipt: PlayerReceipt) => void,
  onChoice?: (choice: string | null) => void,
) {
  let closed = false;
  let sequence = 0;
  let inFlight: number | undefined;
  let pending: { value: T } | undefined;
  const send = (value: T) => {
    inFlight = ++sequence;
    port.postMessage({ type: "stream3:data", mountId, sequence, value });
  };
  port.onmessage = (event) => {
    if (
      !closed &&
      onChoice &&
      event.data?.type === "stream3:choice" &&
      event.data.mountId === mountId
    ) {
      const choice: unknown = event.data.choice;
      if (choice === null || isFrameChoice(choice)) onChoice(choice);
      return;
    }
    if (
      !closed &&
      onPlayback &&
      event.data?.type === "stream3:playback" &&
      event.data.mountId === mountId
    ) {
      const result = readReceipt(event.data.receipt);
      if (result._tag === "Some") onPlayback(result.value);
      return;
    }
    if (
      closed ||
      event.data?.type !== "stream3:ack" ||
      event.data.mountId !== mountId ||
      inFlight === undefined ||
      event.data.sequence !== inFlight
    )
      return;
    inFlight = undefined;
    if (pending) {
      const next = pending;
      pending = undefined;
      send(next.value);
    }
  };
  port.start();
  return {
    update(value: T) {
      if (closed) return;
      if (inFlight !== undefined) pending = { value };
      else send(value);
    },
    close() {
      if (closed) return;
      closed = true;
      pending = undefined;
      inFlight = undefined;
      port.onmessage = null;
      port.close();
    },
  };
}

// A mismatched iframe/root scheme forces an opaque canvas in Chromium.
// Keep component defaults independent of the Studio shell's theme.
export const pluginFrameColorScheme = "only light";
export const pluginFrameSandbox = "allow-scripts";
export const pluginFramePolicy =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
export function pluginFrameAssetUrls(
  assets: readonly PluginAsset[],
  baseUrl: string,
) {
  const base = new URL(baseUrl).href.replace(/\/$/, "");
  return Object.fromEntries(
    assets.map((asset) => [asset.path, `${base}/plugin-assets/${asset.hash}`]),
  );
}
export function pluginFrameAssetPolicy(
  assets: readonly PluginAsset[] = [],
  origin = "",
  remoteMedia?: PluginRemoteMedia,
  options: { chatAssets?: boolean; mediaAppId?: string } = {},
) {
  if (
    !options.chatAssets &&
    !options.mediaAppId &&
    !assets.length &&
    !remoteMedia?.images?.length &&
    !remoteMedia?.media?.length
  )
    return pluginFramePolicy;
  const base = origin ? new URL(origin).href.replace(/\/$/, "") : "";
  const managed = [
    options.chatAssets ? base + "/chat-assets/" : "",
    options.mediaAppId && /^[a-z][a-z0-9._-]{0,79}$/.test(options.mediaAppId)
      ? base + "/plugin-media/" + options.mediaAppId + "/"
      : "",
  ];
  const urls = assets.length ? pluginFrameAssetUrls(assets, origin) : {};
  const paths = (prefix: string) =>
    assets
      .filter((asset) => asset.mime.startsWith(prefix))
      .map((asset) => urls[asset.path])
      .join(" ");
  return (
    pluginFramePolicy
      .replace(
        "img-src data:",
        `img-src data: ${[paths("image/"), ...managed, ...(remoteMedia?.images ?? [])].filter(Boolean).join(" ")}`,
      )
      .replace("font-src data:", `font-src data: ${paths("font/")}`) +
    `; media-src ${[paths("audio/"), paths("video/"), ...(remoteMedia?.media ?? [])].filter(Boolean).join(" ") || "'none'"}`
  );
}
// No dynamic payload is interpolated into this script. Only the host-owned port can supply data.
export const pluginFrameBootstrap = `(() => {
  const mountId = document.currentScript.dataset.mount;
  const mediaApp = document.currentScript.dataset.media;
  let port;
  let latest;
  let choice = null;
  const validChoice = value => typeof value === "string" && ${choicePattern}.test(value);
  let properties = Object.freeze({});
  let disposed = false;
  const callbacks = new Set();
  const notify = (callback, value) => { try { callback(value); } catch { /* Isolate component callbacks. */ } };
  Object.defineProperty(window, 'stream3', { value: Object.freeze({
    image(handle) {
      if (!mediaApp || typeof handle !== "string" || !/^[a-f0-9-]{36}$/.test(handle)) return "";
      return new URL("../plugin-media/" + mediaApp + "/" + handle, location.href).href;
    },
    get properties(){return properties;},
    get choice(){return choice;},
    rememberChoice(value) {
      if (disposed || !port || (value !== null && !validChoice(value))) return false;
      if (choice !== value) {
        choice = value;
        port.postMessage({type:"stream3:choice",mountId,choice});
      }
      return true;
    },
    playback(receipt) {
      if (disposed || !port || !latest?.playback || latest.playback.playbackId !== receipt?.playbackId) return false;
      port.postMessage({type:"stream3:playback",mountId,receipt});
      return true;
    },
    subscribe(callback) {
      if (disposed) return () => {};
      if (typeof callback !== 'function') throw new TypeError('subscribe requires a callback');
      if (callbacks.size >= 32) throw new Error('Maximum 32 component listeners');
      callbacks.add(callback);
      if (latest !== undefined) notify(callback, latest);
      return () => callbacks.delete(callback);
    }
  }), writable: false, configurable: false });
  const connect = event => {
    if (disposed || event.source !== parent) return;
    if (event.data?.type === 'stream3:probe') {
      parent.postMessage({type: 'stream3:ready', mountId}, '*');
      return;
    }
    if (event.data?.type !== 'stream3:connect' || event.data.mountId !== mountId || event.ports.length !== 1) return;
    if (port) { port.onmessage = null; port.close(); }
    choice = validChoice(event.data.choice) ? event.data.choice : null;
    const connected = event.ports[0];
    port = connected;
    let sequence = 0;
    connected.onmessage = event => {
      if (disposed || port !== connected || event.data?.type !== 'stream3:data' ||
          event.data.mountId !== mountId || !Number.isSafeInteger(event.data.sequence) ||
          event.data.sequence <= sequence) return;
      sequence = event.data.sequence;
      latest = event.data.value;
      properties = Object.freeze(latest?.properties ?? {});
      for (const callback of Array.from(callbacks)) notify(callback, latest);
      connected.postMessage({type: 'stream3:ack', mountId, sequence});
    };
    connected.start();
  };
  window.addEventListener('message', connect);
  window.addEventListener('pagehide', () => {
    disposed = true;
    window.removeEventListener('message', connect);
    if (port) { port.onmessage = null; port.close(); }
    port = undefined;
    latest = undefined;
    choice = null;
    callbacks.clear();
  }, {once: true});
})();`;
/** Policy and bootstrap precede author markup. Author data never becomes executable HTML. */
export function pluginFrameDocument(
  html: string,
  mountId: string,
  policy = pluginFramePolicy,
  assetUrls?: Readonly<Record<string, string>>,
  mediaAppId?: string,
): string {
  if (mediaAppId && !/^[a-z][a-z0-9._-]{0,79}$/.test(mediaAppId))
    throw new Error("Invalid media identity");
  if (!/^[a-z0-9-]{1,80}$/.test(mountId))
    throw new Error("Invalid component mount identity");
  const assets = `<script>Object.defineProperty(globalThis,"stream3Assets",{value:Object.freeze(${JSON.stringify(assetUrls ?? {}).replaceAll("<", "\\u003c")})});</script>`;
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><style>html{color-scheme:${pluginFrameColorScheme}}html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}*,*::before,*::after{box-sizing:border-box}</style>${assets}<script data-mount="${mountId}"${mediaAppId ? ` data-media="${mediaAppId}"` : ""}>${pluginFrameBootstrap}</script></head><body>${html}</body></html>`;
}
/** Route carries only content identity and a per-mount handshake nonce. */
export function pluginFrameUrl(
  origin: string,
  digest: string,
  mountId: string,
): string {
  if (!/^[a-f0-9]{64}$/.test(digest) || !/^[a-z0-9-]{1,80}$/.test(mountId))
    throw new Error("Invalid component frame identity");
  return `${origin.replace(/\/$/, "")}/plugin-frame/${digest}?mount=${mountId}`;
}
