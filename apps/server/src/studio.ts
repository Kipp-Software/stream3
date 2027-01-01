import { pluginFrameIdentity } from "@stream3/live/plugins/frame";
import { localOrigins } from "@stream3/live/local-origin";
import { installationLease } from "@stream3/live/installation-lease";
import { createLivePeer } from "@stream3/client";
import { liveTransport } from "@stream3/live/transport";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  readFileSync,
  statSync,
  writeFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import * as Effect from "effect/Effect";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import { databaseLayer } from "@stream3/workflows/database";
import { external } from "@stream3/workflows";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
import { bodyText, readBody } from "@stream3/live/http-body";
import { subscriptionPool } from "@stream3/live/subscription-pool";
import {
  WebhookReceiptSchema,
  AppVersion,
  api,
  ProtocolVersion,
  DocumentFormatVersion,
  CompatibilityMessage,
  decodeInput,
  decodeOutput,
  isApiPath,
  pluginFrameDocument,
  pluginFrameAssetPolicy,
  pluginFrameAssetUrls,
  type PluginAsset,
  type PluginRemoteMedia,
  type InstalledPlugin,
  type Snapshot,
  type ChatStreamPacket,
} from "@stream3/contracts";
import { Store } from "./store.ts";
import { studioDatabasePath } from "./persistence/studio-storage.ts";
import { makeStudioService } from "./studio-service.ts";

type LiveEndpoint = { url: string; token: string };
type LiveConnection =
  | LiveEndpoint
  | ((hostId: string, signal: AbortSignal) => Promise<LiveEndpoint>);
const StudioService = Context.Service<{
  store: Store;
  live: LiveEndpoint;
  service: Effect.Success<ReturnType<typeof makeStudioService>>;
}>("stream3/StudioService");

function studioLayer(
  directory: string,
  connection: LiveConnection,
  changed: () => void,
) {
  // The installation lease surrounds SQLite and the service workers, including
  // failed startup. Release in reverse order after the HTTP transport drains.
  const lease = Layer.effectDiscard(
    Effect.acquireRelease(
      Effect.sync(() => installationLease(join(directory, "live"), "owner")),
      (owner) => Effect.sync(() => owner[Symbol.dispose]()),
    ),
  );
  return Layer.effect(
    StudioService,
    Effect.gen(function* () {
      // Authenticate Live against the same store that serves Studio. Retain
      // its installation lease and SQLite connection throughout startup.
      const store = yield* Store.make(directory);
      const live =
        typeof connection === "function"
          ? yield* external((signal) => connection(store.state.hostId, signal))
          : connection;
      const service = yield* makeStudioService({ store, live, changed });
      return { store, live, service };
    }),
  ).pipe(
    Layer.provide(databaseLayer(studioDatabasePath(directory))),
    Layer.provide(lease),
  );
}

/** The editor HTTP boundary owns no show resources. Its only live dependency is
 * an authenticated endpoint; shutdown closes editor work and subscriptions only. */
export async function startStudio(options: {
  directory: string;
  webRoot: string;
  live: LiveConnection;
  port?: number;
  devOrigin?: string;
  onMaintenanceClosed?: () => void;
  // Only the combined development owner also retires a broadcast runtime.
  sharedMaintenance?: {
    restartBlockedReason: () => string | null;
    stopWhenIdle: () => Promise<void>;
  };
}) {
  const { directory, webRoot } = options;
  // Validate configuration before acquiring application resources.
  localOrigins(options.port ?? 43130, options.devOrigin);
  const subscriptions = subscriptionPool<Snapshot>();
  const runtime = ManagedRuntime.make(
    studioLayer(directory, options.live, () => subscriptions.invalidate()),
  );
  const maintenanceToken = randomUUID();
  const lifetime = new AbortController();
  let closing = false;
  let retiring = false;
  const restartBlockedReason = () =>
    retiring
      ? "Studio maintenance is already in progress"
      : (options.sharedMaintenance?.restartBlockedReason() ?? null);
  let port = options.port ?? 43130;
  try {
    const { store, service, live } = await runtime.runPromise(StudioService);
    const authorize = (token: string) => {
      if (!store.isAdministrator(token))
        throw new RequestError("Studio administration is local only", 403);
    };
    const request = (
      path: string,
      input: unknown,
      token: string,
      signal?: AbortSignal,
    ) => runtime.runPromise(service.request(path, input, token), { signal });
    const dispatch = async (
      path: string,
      body: unknown,
      token: string,
      signal?: AbortSignal,
    ) => {
      authorize(token);
      if (path === "/api/host/health") {
        decodeInput(path, body);
        return decodeOutput(path, {
          pid: process.pid,
          hostId: store.state.hostId,
          protocolVersion: ProtocolVersion,
          appVersion: AppVersion,
          uptime: process.uptime(),
          restartBlockedReason: restartBlockedReason(),
        });
      }
      if (path === "/api/host/descriptor") {
        decodeInput(path, body);
        return decodeOutput(path, {
          protocolVersion: ProtocolVersion,
          documentVersion: DocumentFormatVersion,
          appVersion: AppVersion,
          hostId: store.state.hostId,
          capabilities: [
            "state-subscriptions",
            "version-pagination",
            "versioned-storage",
          ],
        });
      }
      if (path !== "/api/sync") return request(path, body, token, signal);
      const input = decodeInput("/api/sync", body);
      const packet = await subscriptions.poll(
        input.overlayId ?? "default",
        (signal) =>
          runtime.runPromise(service.snapshot(input.overlayId), { signal }),
        input.cursor,
        input.waitMs,
        signal,
      );
      authorize(token);
      return decodeOutput(path, packet);
    };
    const requestWebhook = async (
      id: string,
      headers: Record<string, string>,
      body?: string,
      owner = lifetime.signal,
    ) => {
      const signal = AbortSignal.any([owner, AbortSignal.timeout(15000)]);
      try {
        const response = await fetch(
          new URL("/hooks/plugins/" + id, live.url),
          {
            method: body === undefined ? "HEAD" : "POST",
            headers,
            body,
            redirect: "error",
            signal,
          },
        );
        if (!response.ok) {
          const failure = await response.json().catch(() => null);
          throw new RequestError(
            typeof failure?.error === "string"
              ? failure.error
              : "Webhook rejected",
            response.status,
          );
        }
        if (body !== undefined) return await response.json();
      } catch (error) {
        if (error instanceof RequestError) throw error;
        throw new RequestError(
          "Live delivery unconfirmed. Retry with the original event ID.",
          signal.aborted ? 504 : 503,
        );
      }
    };
    const forwardWebhook = async (
      id: string,
      body: string,
      headers: Record<string, string>,
      signal?: AbortSignal,
    ) =>
      Schema.decodeUnknownSync(WebhookReceiptSchema)(
        await requestWebhook(id, headers, body, signal),
      );
    const server = createServer(async (req, res) => {
      const controller = new AbortController();
      res.once("close", () => controller.abort());
      const signal = AbortSignal.any([controller.signal, lifetime.signal]);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("Cache-Control", "no-store");
      try {
        if (closing) throw new RequestError("Studio is shutting down", 503);
        const expected = `127.0.0.1:${port}`;
        if (![expected, `localhost:${port}`].includes(req.headers.host ?? ""))
          throw new RequestError("Invalid host", 403);
        const url = new URL(req.url ?? "/", `http://${expected}`);
        const opaqueAssetRead =
          req.headers.origin === "null" &&
          ["GET", "HEAD"].includes(req.method ?? "") &&
          (/^\/plugin-assets\/[a-f0-9]{64}$/.test(url.pathname) ||
            /^\/plugin-media\/[a-z][a-z0-9._-]{0,79}\/[a-f0-9-]{36}$/.test(
              url.pathname,
            ));
        const origin = req.headers.origin;
        if (
          origin &&
          !opaqueAssetRead &&
          !localOrigins(port, options.devOrigin).includes(origin)
        )
          throw new RequestError("Origin denied", 403);
        if (origin) {
          res.setHeader("Access-Control-Allow-Origin", origin);
          res.setHeader("Vary", "Origin");
          res.setHeader(
            "Access-Control-Allow-Headers",
            "Authorization, Content-Type, X-Stream3-Protocol",
          );
          res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        }
        if (req.method === "OPTIONS") {
          res.writeHead(204);
          res.end();
          return;
        }
        const token = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
        if (url.pathname === "/internal/shutdown") {
          if (req.method !== "POST")
            throw new RequestError("POST required", 405);
          if (origin || token !== maintenanceToken)
            throw new RequestError("Maintenance credentials required", 403);
          const reason = restartBlockedReason();
          if (reason) throw new RequestError(reason, 409);
          retiring = true;
          try {
            await options.sharedMaintenance?.stopWhenIdle();
          } catch (error) {
            retiring = false;
            throw error;
          }
          res.writeHead(202, { Connection: "close" });
          res.end();
          await close();
          options.onMaintenanceClosed?.();
          return;
        }
        if (url.pathname === "/health") {
          res.setHeader("Content-Type", "application/json");
          res.end(
            JSON.stringify({
              ok: true,
              version: AppVersion,
              hostId: store.state.hostId,
            }),
          );
          return;
        }
        const webhook = /^\/hooks\/plugins\/(wh_[a-f0-9]{32})$/.exec(
          url.pathname,
        );
        if (webhook) {
          if (req.method !== "POST")
            throw new RequestError("POST required", 405);
          const headers: Record<string, string> = {};
          for (const name of [
            "content-type",
            "authorization",
            "x-patreon-event",
            "x-patreon-signature",
            "x-fourthwall-hmac-sha256",
          ]) {
            const value = req.headers[name];
            if (typeof value === "string") headers[name] = value;
          }
          const receipt = await forwardWebhook(
            webhook[1],
            await bodyText(req, 65536),
            headers,
            signal,
          );
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(receipt));
          return;
        }
        if (
          url.pathname.startsWith("/chat-assets/") ||
          /^\/plugin-media\/[a-z][a-z0-9._-]{0,79}\/[a-f0-9-]{36}$/.test(
            url.pathname,
          )
        ) {
          if (!["GET", "HEAD"].includes(req.method ?? ""))
            throw new RequestError("GET required", 405);
          const asset = await fetch(new URL(url.pathname, live.url), {
            signal,
            method: req.method,
            redirect: "error",
          });
          res.statusCode = asset.status;
          for (const name of [
            "content-type",
            "content-length",
            "cache-control",
            "etag",
          ]) {
            const value = asset.headers.get(name);
            if (value) res.setHeader(name, value);
          }
          if (asset.body) await pipeline(Readable.from(asset.body), res);
          else res.end();
          return;
        }
        if (url.pathname.startsWith("/design-assets/")) {
          if (!["GET", "HEAD"].includes(req.method ?? ""))
            throw new RequestError("GET required", 405);
          const { asset, bytes } = await runtime.runPromise(
            service.readAsset(url.pathname.slice("/design-assets/".length)),
            { signal },
          );
          res.setHeader("Content-Type", asset.mime);
          res.setHeader("Content-Length", bytes.length);
          res.setHeader(
            "Cache-Control",
            "private, max-age=31536000, immutable",
          );
          res.end(req.method === "HEAD" ? undefined : bytes);
          return;
        }
        if (url.pathname.startsWith("/plugin-assets/")) {
          if (!["GET", "HEAD"].includes(req.method ?? ""))
            throw new RequestError("GET required", 405);
          const hash = url.pathname.slice("/plugin-assets/".length);
          if (!/^[a-f0-9]{64}$/.test(hash))
            throw new RequestError("Invalid asset hash", 400);
          const installed = (await request(
            "/api/plugins/list",
            {},
            store.state.adminToken,
            signal,
          )) as { plugins: InstalledPlugin[] };
          const components = installed.plugins.flatMap(
            (plugin) => plugin.manifest.components,
          );
          for (const document of store.state.documents)
            for (const overlay of [
              document.overlay,
              document.publication?.overlay,
            ])
              for (const layer of overlay?.layers ?? [])
                components.push(...(layer.plugin?.manifest.components ?? []));
          if (
            !components.some(
              (component) =>
                component.html !== undefined &&
                component.assets?.some((asset) => asset.hash === hash),
            )
          )
            throw new RequestError("Component asset not found", 404);
          const response = await fetch(
            new URL(`/internal/community-assets/${hash}`, live.url),
            {
              method: req.method,
              headers: { Authorization: `Bearer ${live.token}` },
              signal,
              redirect: "error",
            },
          );
          res.statusCode = response.status;
          for (const name of [
            "content-type",
            "content-length",
            "cache-control",
          ]) {
            const value = response.headers.get(name);
            if (value) res.setHeader(name, value);
          }
          res.setHeader("Access-Control-Allow-Origin", "*");
          if (response.body) await pipeline(Readable.from(response.body), res);
          else res.end();
          return;
        }
        if (url.pathname.startsWith("/plugin-frame/")) {
          if (req.method !== "GET") throw new RequestError("GET required", 405);
          const digest = url.pathname.slice("/plugin-frame/".length);
          const mount = url.searchParams.get("mount") ?? "";
          if (
            !/^[a-f0-9]{64}$/.test(digest) ||
            !/^[a-z0-9-]{1,80}$/.test(mount)
          )
            throw new RequestError("Invalid plugin frame", 400);
          // Code is addressed by content; source values and credentials never appear
          // in frame URLs. Pinned document snapshots survive package removal.
          let html: string | undefined;
          let componentAssets: readonly PluginAsset[] = [];
          let componentRemoteMedia: PluginRemoteMedia | undefined;
          let access: { chatAssets?: boolean; mediaAppId?: string } = {};
          for (const document of store.state.documents) {
            for (const overlay of [
              document.overlay,
              document.publication?.overlay,
            ]) {
              for (const layer of overlay?.layers ?? []) {
                const component = layer.plugin?.manifest.components.find(
                  (component) => component.id === layer.plugin?.componentId,
                );
                if (
                  component?.html !== undefined &&
                  pluginFrameIdentity({
                    ...component,
                    html: component.html,
                  }) === digest
                ) {
                  html = component.html;
                  componentAssets = component.assets ?? [];
                  componentRemoteMedia = component.remoteMedia;
                  access = component;
                }
              }
            }
          }
          if (html === undefined) {
            const installed = (await request(
              "/api/plugins/list",
              {},
              store.state.adminToken,
              signal,
            )) as {
              plugins: {
                manifest: {
                  components: {
                    html?: string;
                    assets?: readonly PluginAsset[];
                    remoteMedia?: PluginRemoteMedia;
                    chatAssets?: boolean;
                    mediaAppId?: string;
                  }[];
                };
              }[];
            };
            for (const plugin of installed.plugins) {
              for (const component of plugin.manifest.components) {
                if (
                  component.html !== undefined &&
                  pluginFrameIdentity({
                    ...component,
                    html: component.html,
                  }) === digest
                ) {
                  html = component.html;
                  componentAssets = component.assets ?? [];
                  componentRemoteMedia = component.remoteMedia;
                  access = component;
                }
              }
            }
          }
          if (html === undefined)
            throw new RequestError("Plugin component not found", 404);
          const assetBase = options.devOrigin
            ? `${options.devOrigin}/studio`
            : `http://${req.headers.host}`;
          const policy = pluginFrameAssetPolicy(
            componentAssets,
            assetBase,
            componentRemoteMedia,
            access,
          );
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.setHeader(
            "Content-Security-Policy",
            `sandbox allow-scripts; ${policy}`,
          );
          res.end(
            pluginFrameDocument(
              html,
              mount,
              policy,
              pluginFrameAssetUrls(componentAssets, assetBase),
              access.mediaAppId,
            ),
          );
          return;
        }

        if (url.pathname.startsWith("/api/")) {
          authorize(token);
          const protocol = req.headers["x-stream3-protocol"];
          if (
            protocol !== undefined &&
            protocol !== String(ProtocolVersion) &&
            !["/api/host/health", "/api/host/descriptor"].includes(url.pathname)
          ) {
            res.writeHead(409, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                error: CompatibilityMessage,
                code: "incompatible",
              }),
            );
            return;
          }
          if (
            !["/api/state", "/api/overlay/url", "/api/host/health"].includes(
              url.pathname,
            ) &&
            req.method !== "POST"
          )
            throw new RequestError("POST required", 405);
          if (!isApiPath(url.pathname))
            throw new RequestError("Unknown operation", 404);
          const input =
            req.method === "POST"
              ? await readBody(req, api[url.pathname].studioBytes)
              : { overlayId: url.searchParams.get("overlay") ?? undefined };
          const result = await dispatch(url.pathname, input, token, signal);
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(result));
          return;
        }
        if (!["GET", "HEAD"].includes(req.method || ""))
          throw new RequestError("Method not allowed", 405);
        const requested = resolve(
          webRoot,
          "." + decodeURIComponent(url.pathname),
        );
        if (!requested.startsWith(resolve(webRoot) + sep)) {
          if (url.pathname !== "/") throw new RequestError("Not found", 404);
        }
        const file =
          existsSync(requested) && statSync(requested).isFile()
            ? requested
            : join(webRoot, "index.html");
        res.setHeader(
          "Content-Security-Policy",
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: http:; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:* ws://localhost:*; font-src 'self' data:; media-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        );
        res.setHeader(
          "Content-Type",
          (
            {
              ".html": "text/html",
              ".js": "text/javascript",
              ".css": "text/css",
              ".woff2": "font/woff2",
              ".svg": "image/svg+xml",
              ".png": "image/png",
              ".gif": "image/gif",
              ".webp": "image/webp",
              ".jpg": "image/jpeg",
            } as Record<string, string>
          )[extname(file)] || "application/octet-stream",
        );
        const bytes = readFileSync(file);
        if (
          file.startsWith(resolve(webRoot, "chat-preview") + sep) &&
          /\.(png|gif|webp|svg)$/.test(file)
        ) {
          const hash = createHash("sha256").update(bytes).digest("hex");
          const etag = `"${hash}"`;
          res.setHeader("ETag", etag);
          res.setHeader(
            "Cache-Control",
            url.searchParams.get("v") === hash
              ? "public, max-age=31536000, immutable"
              : "public, max-age=0, must-revalidate",
          );
          if (
            req.headers["if-none-match"]
              ?.split(",")
              .map((value) => value.trim())
              .includes(etag)
          ) {
            res.statusCode = 304;
            res.end();
            return;
          }
        }
        res.end(bytes);
      } catch (error) {
        if (res.headersSent || res.destroyed) {
          res.destroy();
          return;
        }
        if (closing) res.setHeader("Connection", "close");
        res.statusCode = error instanceof RequestError ? error.status : 400;
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            error: error instanceof Error ? error.message : "Request failed",
          }),
        );
      }
    });
    let chatPeer: ReturnType<typeof createLivePeer> | undefined;
    const transport = liveTransport({
      maintenance: () => retiring || closing,
      authorizeWebhook: async (id, authorization) => {
        await requestWebhook(id, { Authorization: authorization });
      },
      webhook: (id, body, authorization) =>
        forwardWebhook(id, body, {
          "Content-Type": "application/json",
          Authorization: authorization,
        }),
      devOrigin: options.devOrigin,
      server,
      port: () => port,
      read: dispatch,
      chat: {
        subscribe: (url, token, sink) => {
          authorize(token);
          chatPeer ??= createLivePeer(live.url, live.token, () => {
            chatPeer = undefined;
          });
          return chatPeer.chat(
            url.searchParams.toString(),
            (packet) => sink.send(packet as ChatStreamPacket),
            (error) => sink.end(new RequestError(error.message, 503)),
          );
        },
      },
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    }).catch((error) => {
      transport.close();
      throw error;
    });
    const address = server.address();
    if (address && typeof address !== "string") port = address.port;
    const url = `http://127.0.0.1:${port}`;
    let closingPromise: Promise<void> | undefined;
    const close = () =>
      (closingPromise ??= (async () => {
        closing = true;
        lifetime.abort();
        subscriptions.close();
        transport.close();
        chatPeer?.close();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await runtime.dispose();
      })());
    const temporaryDescriptor = join(
      directory,
      `connection-${randomUUID()}.tmp`,
    );
    try {
      writeFileSync(
        temporaryDescriptor,
        JSON.stringify({
          url,
          token: store.state.adminToken,
          maintenanceToken,
          pid: process.pid,
        }),
        { mode: 0o600 },
      );
      // Readers see either the previous complete descriptor or this complete one.
      renameSync(temporaryDescriptor, join(directory, "connection.json"));
    } catch (error) {
      await close();
      throw error;
    } finally {
      rmSync(temporaryDescriptor, { force: true });
    }
    return { url, store, dispatch, close, [Symbol.asyncDispose]: close };
  } catch (error) {
    subscriptions.close();
    await runtime.dispose();
    throw error;
  }
}
