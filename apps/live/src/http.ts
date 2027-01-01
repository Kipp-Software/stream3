import { pluginFrameIdentity } from "@stream3/live/plugins/frame";
import { createServer } from "node:http";
import { randomUUID, createHash } from "node:crypto";
import { readFile, writeFile, rename, rm } from "node:fs/promises";
import { join, resolve, extname, sep } from "node:path";
import * as Schema from "effect/Schema";
import type * as Effect from "effect/Effect";
import type * as ManagedRuntime from "effect/ManagedRuntime";
import type { SqlError } from "effect/sql/SqlError";
import { RequestError } from "@stream3/workflows/errors";
import type { WorkflowError } from "@stream3/workflows";
import { isTagged } from "effect/Predicate";
import type { DatabaseConnection } from "@stream3/workflows/database";
import type { MetricsError } from "@stream3/live/metrics/errors";
import { localOrigins } from "@stream3/live/local-origin";
import { liveReplyBudget } from "@stream3/live/reply-budget";
import { LiveStopRequestSchema } from "@stream3/live/installation";
import { readBody, bodyText } from "@stream3/live/http-body";
import { signInMessage } from "@stream3/providers/accounts";
import {
  pluginFrameAssetPolicy,
  pluginFrameAssetUrls,
  type PluginAsset,
  type PluginRemoteMedia,
  AppVersion,
  ProtocolVersion,
  PublicationActivationSchema,
  publicationLimits,
  api,
  isApiPath,
  type ApiOwner,
  decodeInput,
  decodeOutput,
  pluginFrameDocument,
  PlayerReportSchema,
  type PlayerReport,
  type PlayerResponse,
  type ApiPath,
  type ApiOutput,
  type LiveState,
  type PublicationActivation,
  type Asset,
  type PlatformEvent,
} from "@stream3/contracts";
import type { subscriptionPool } from "@stream3/live/subscription-pool";
import type { liveTransport } from "@stream3/live/transport";
import type { makePlugins } from "@stream3/live/plugins/service";
import type { makeStreamlabsWheel } from "@stream3/live/integrations/streamlabs-wheel-oauth";
import type { makeBroadcastClient } from "@stream3/live/broadcast/client";
import type { Accounts } from "@stream3/live/accounts/service";
import type { ChatAssetCache } from "@stream3/live/chat/assets";
import type { makePublications } from "./publications.ts";
import type { liveLifecycle } from "./lifecycle.ts";
import type { effectApiRouter } from "@stream3/live/api-router";

type DomainApi = ReturnType<
  typeof effectApiRouter<WorkflowError | MetricsError>
>;
type Publications = Effect.Success<ReturnType<typeof makePublications>>;
type Plugins = Effect.Success<ReturnType<typeof makePlugins>>;
export function authorizeLiveAdmin(token: string, controlToken: string) {
  if (token !== controlToken)
    throw new RequestError("Live control authentication required", 401);
}

export type LiveHttpServices = {
  lifecycle: Pick<
    ReturnType<typeof liveLifecycle>,
    "closing" | "maintenance" | "stop" | "close"
  > & {
    port: () => number;
  };
  runtime: Pick<
    ManagedRuntime.ManagedRuntime<DatabaseConnection, SqlError>,
    "runPromise"
  >;
  studioSnapshot: (
    overlayId?: string,
    signal?: AbortSignal,
  ) => Promise<LiveState>;
  studioSubscriptions: Pick<
    ReturnType<typeof subscriptionPool<LiveState>>,
    "poll"
  >;
  streamlabsWheel: Pick<
    Effect.Success<ReturnType<typeof makeStreamlabsWheel>>,
    "request" | "callback"
  >;
  plugins: {
    authorizeSocket: Plugins["authorizeSocket"];
    accept: Plugins["accept"];
    oauth: Pick<Plugins["oauth"], "callback" | "request">;
  };
  accounts: Pick<Accounts, "callback">;
  publications: Pick<Publications, "release" | "receipt" | "current">;
  player?: (report: PlayerReport, token: string) => Promise<PlayerResponse>;
  activatePublication: (
    input: PublicationActivation,
  ) => Promise<Effect.Success<ReturnType<Publications["activate"]>>>;
  pluginComponents: () => Promise<
    readonly {
      readonly html?: string;
      readonly assets?: readonly PluginAsset[];
      readonly remoteMedia?: PluginRemoteMedia;
      readonly chatAssets?: boolean;
      readonly mediaAppId?: string;
    }[]
  >;
  communityImage?: (
    appId: string,
    handle: string,
  ) => { mime: string; data: Uint8Array };
  communityAsset?: (
    hash: string,
    internal: boolean,
  ) => Promise<{ asset: PluginAsset; bytes: Uint8Array }>;
  designAsset: (id: string) => Promise<Asset | undefined>;
  dispatchControl: (
    path: ApiPath,
    input: unknown,
    token: string,
    viaRemote: boolean,
    signal?: AbortSignal,
  ) => Promise<unknown>;
  executionApi: DomainApi;
  pluginApi: DomainApi;
  accountApi: Pick<DomainApi, "request">;
  userGroupApi: Pick<DomainApi, "request">;
  audienceApi: Pick<DomainApi, "request">;
  integrations: Pick<DomainApi, "request">;
  broadcast: Pick<
    Effect.Success<ReturnType<typeof makeBroadcastClient>>,
    "snapshot" | "recovery" | "processLost"
  >;
  chatAssets: Pick<ChatAssetCache, "get">;
  ingestEvent: (event: PlatformEvent) => Promise<unknown>;
  metrics: {
    configure: (input: unknown) => Effect.Effect<unknown, MetricsError>;
  };
  outputChanges: <A, E, R>(
    self: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E, R>;
  read: Parameters<typeof liveTransport>[0]["read"];
  descriptor: ApiOutput<"/api/host/descriptor">;
};

/** Owns HTTP admission and replies while using the process runtime */
export function createLiveHttpServer(
  options: {
    controlToken: string;
    devOrigin?: string;
    hostId: string;
    onShutdown?: () => void;
    renderer: string;
    assetDirectory: string;
  },
  services: LiveHttpServices,
) {
  const {
    lifecycle,
    runtime,
    studioSnapshot,
    studioSubscriptions,
    streamlabsWheel,
    plugins,
    accounts,
    publications,
    activatePublication,
    pluginComponents,
    communityAsset,
    communityImage,
    designAsset,
    dispatchControl,
    executionApi,
    pluginApi,
    accountApi,
    userGroupApi,
    integrations,
    broadcast,
    chatAssets,
    ingestEvent,
    metrics,
    outputChanges,
    read,
    descriptor,
  } = services;
  const { renderer, assetDirectory } = options;
  const adminRouters = {
    execution: executionApi,
    audioArchive: executionApi,
    accounts: accountApi,
    plugins: pluginApi,
    oauth: plugins.oauth,
    streamlabs: streamlabsWheel,
    integrations,
    groups: userGroupApi,
    audience: services.audienceApi,
  } satisfies Record<
    Exclude<
      ApiOwner,
      | "host"
      | "studioCommand"
      | "studioQuery"
      | "device"
      | "control"
      | "output"
      | "liveRead"
    >,
    Pick<DomainApi, "request">
  >;
  const httpReplies = liveReplyBudget();
  let activeRequests = 0;
  return createServer(async (req, res) => {
    let admitted = false;
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    try {
      if (lifecycle.maintenance()) {
        res.setHeader("Connection", "close");
        throw new RequestError("Live engine is shutting down", 503);
      }
      const port = lifecycle.port();
      const origins = localOrigins(port, options.devOrigin);
      const url = new URL(req.url ?? "/", origins[0]);
      const opaqueAssetRead =
        req.headers.origin === "null" &&
        ["GET", "HEAD"].includes(req.method ?? "") &&
        (/^\/plugin-assets\/[a-f0-9]{64}$/.test(url.pathname) ||
          /^\/plugin-media\/[a-z][a-z0-9._-]{0,79}\/[a-f0-9-]{36}$/.test(
            url.pathname,
          ));
      if (
        ![`127.0.0.1:${port}`, `localhost:${port}`].includes(
          req.headers.host ?? "",
        ) ||
        (req.headers.origin &&
          !opaqueAssetRead &&
          !origins.includes(req.headers.origin))
      )
        throw new RequestError("Origin denied", 403);
      if (activeRequests >= 16)
        throw new RequestError("Live HTTP capacity reached", 429);
      activeRequests++;
      admitted = true;
      const controller = new AbortController();
      res.once("close", () => controller.abort());
      const { signal } = controller;
      const token = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
      const admin = () => authorizeLiveAdmin(token, options.controlToken);
      const json = (value: unknown) => {
        const body = JSON.stringify(value);
        const release = httpReplies.peer().reserve(Buffer.byteLength(body));
        if (!release)
          throw new RequestError("Live HTTP reply capacity reached", 429);
        res.once("finish", release);
        res.once("close", release);
        res.setHeader("Content-Type", "application/json");
        res.end(body);
      };
      if (
        url.pathname === "/api/live/state" ||
        url.pathname === "/api/live/sync"
      ) {
        admin();
        if (req.method !== "POST") throw new RequestError("POST required", 405);
        const body = await readBody(req);
        if (url.pathname === "/api/live/state") {
          const input = decodeInput("/api/live/state", body);
          json(
            decodeOutput(
              "/api/live/state",
              await studioSnapshot(input.overlayId, signal),
            ),
          );
        } else {
          const input = decodeInput("/api/live/sync", body);
          json(
            decodeOutput(
              "/api/live/sync",
              await studioSubscriptions.poll(
                JSON.stringify(input.overlayId ?? null),
                (shared) => studioSnapshot(input.overlayId, shared),
                input.cursor,
                input.waitMs,
                signal,
              ),
            ),
          );
        }
        return;
      }
      const nativeCallback = url.pathname.match(
        /^\/oauth\/integrations\/(patreon|fourthwall)\/callback$/,
      );
      const wheelCallback =
        url.pathname === "/oauth/integrations/streamlabs-wheel/callback";
      if (
        url.pathname === "/oauth/callback/youtube" ||
        nativeCallback ||
        wheelCallback
      ) {
        if (req.method !== "GET") throw new RequestError("GET required", 405);
        let message: string;
        try {
          message = wheelCallback
            ? await runtime.runPromise(streamlabsWheel.callback(url), {
                signal,
              })
            : nativeCallback
              ? await runtime.runPromise(
                  plugins.oauth.callback(
                    nativeCallback[1] as "patreon" | "fourthwall",
                    url,
                  ),
                  { signal },
                )
              : (await accounts.callback(url, signal))
                ? "Account connected. Return to stream3."
                : "Sign-in declined. Return to stream3.";
        } catch (error) {
          res.statusCode = 400;
          message = signInMessage(error);
        }
        res.setHeader(
          "Content-Security-Policy",
          "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        );
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end(message);
        return;
      }
      if (url.pathname.startsWith("/hooks/plugins/")) {
        const id = url.pathname.slice("/hooks/plugins/".length);
        if (!/^wh_[a-f0-9]{32}$/.test(id))
          throw new RequestError("Webhook not found", 404);
        if (req.method === "HEAD") {
          await runtime.runPromise(
            plugins.authorizeSocket(id, req.headers.authorization),
          );
          res.writeHead(204).end();
          return;
        }
        if (req.method !== "POST") throw new RequestError("POST required", 405);
        json(
          await runtime.runPromise(
            plugins.accept(
              id,
              await bodyText(req, 65536),
              req.headers.authorization,
              {
                patreonEvent:
                  typeof req.headers["x-patreon-event"] === "string"
                    ? req.headers["x-patreon-event"]
                    : undefined,
                patreonSignature:
                  typeof req.headers["x-patreon-signature"] === "string"
                    ? req.headers["x-patreon-signature"]
                    : undefined,
                fourthwallSignature:
                  typeof req.headers["x-fourthwall-hmac-sha256"] === "string"
                    ? req.headers["x-fourthwall-hmac-sha256"]
                    : undefined,
              },
            ),
          ),
        );
        return;
      }
      if (
        url.pathname.startsWith("/plugin-assets/") ||
        url.pathname.startsWith("/internal/community-assets/")
      ) {
        const internal = url.pathname.startsWith("/internal/");
        if (internal) admin();
        if (!["GET", "HEAD"].includes(req.method ?? ""))
          throw new RequestError("GET required", 405);
        const hash = url.pathname.split("/").at(-1)!;
        if (!/^[a-f0-9]{64}$/.test(hash) || !communityAsset)
          throw new RequestError("Community asset unavailable", 404);
        const { asset, bytes } = await communityAsset(hash, internal);
        res.setHeader("Content-Type", asset.mime);
        res.setHeader("Content-Length", bytes.length);
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        res.end(req.method === "HEAD" ? undefined : bytes);
        return;
      }
      if (url.pathname.startsWith("/plugin-media/")) {
        if (!["GET", "HEAD"].includes(req.method ?? ""))
          throw new RequestError("GET required", 405);
        const match =
          /^\/plugin-media\/([a-z][a-z0-9._-]{0,79})\/([a-f0-9-]{36})$/.exec(
            url.pathname,
          );
        if (!match || !communityImage)
          throw new RequestError("Image unavailable", 404);
        const { mime, data } = communityImage(match[1], match[2]);
        res.setHeader("Content-Type", mime);
        res.setHeader("Content-Length", data.byteLength);
        res.end(req.method === "HEAD" ? undefined : data);
        return;
      }
      if (url.pathname.startsWith("/plugin-frame/")) {
        if (req.method !== "GET") throw new RequestError("GET required", 405);
        const digest = url.pathname.slice("/plugin-frame/".length),
          mount = url.searchParams.get("mount") ?? "";
        if (!/^[a-f0-9]{64}$/.test(digest) || !/^[a-z0-9-]{1,80}$/.test(mount))
          throw new RequestError("Invalid plugin frame", 400);
        const components = await pluginComponents();
        const component = components.find(
          (component) =>
            component.html !== undefined &&
            pluginFrameIdentity({ ...component, html: component.html }) ===
              digest,
        );
        if (component?.html === undefined)
          throw new RequestError("Plugin component not found", 404);
        const assetBase = options.devOrigin ?? `http://${req.headers.host}`;
        const policy = pluginFrameAssetPolicy(
          component.assets,
          assetBase,
          component.remoteMedia,
          component,
        );
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader(
          "Content-Security-Policy",
          `sandbox allow-scripts; ${policy}`,
        );
        res.end(
          pluginFrameDocument(
            component.html,
            mount,
            policy,
            pluginFrameAssetUrls(component.assets ?? [], assetBase),
            component.mediaAppId,
          ),
        );
        return;
      }
      if (isApiPath(url.pathname)) {
        const { owner, liveBytes } = api[url.pathname];
        if (owner === "control" || owner === "device") {
          if (
            req.method !== "POST" &&
            !(url.pathname === "/api/remote/state" && req.method === "GET")
          )
            throw new RequestError("POST required", 405);
          json(
            await dispatchControl(
              url.pathname,
              req.method === "GET" ? {} : await readBody(req, liveBytes),
              token,
              false,
              signal,
            ),
          );
          return;
        }
        if (
          owner !== "host" &&
          owner !== "studioCommand" &&
          owner !== "studioQuery" &&
          owner !== "output" &&
          owner !== "liveRead"
        ) {
          admin();
          if (req.method !== "POST")
            throw new RequestError("POST required", 405);
          json(
            await runtime.runPromise(
              adminRouters[owner].request(
                url.pathname,
                await readBody(req, liveBytes),
              ),
              { signal },
            ),
          );
          return;
        }
      }
      if (url.pathname === "/internal/broadcast" && req.method === "GET") {
        admin();
        json({
          state: broadcast.snapshot(),
          recovery: broadcast.recovery,
          processLost: broadcast.processLost,
        });
        return;
      }
      if (url.pathname === "/internal/health" && req.method === "GET") {
        admin();
        json({
          pid: process.pid,
          hostId: options.hostId,
          protocolVersion: ProtocolVersion,
          appVersion: AppVersion,
        });
        return;
      }
      if (url.pathname === "/internal/stop" && req.method === "POST") {
        admin();
        const request = Schema.decodeUnknownOption(LiveStopRequestSchema, {
          onExcessProperty: "error",
        })(await readBody(req, 256));
        if (request._tag === "None")
          throw new RequestError("Invalid Live stop request", 400);
        await lifecycle.stop(request.value);
        json({ accepted: true });
        setImmediate(() => {
          void lifecycle
            .close()
            .then(() => options.onShutdown?.())
            .catch((error) => {
              console.error(
                "Live shutdown did not complete",
                error instanceof Error ? error.message : "Unknown failure",
              );
            });
        });
        return;
      }
      if (url.pathname.startsWith("/chat-assets/")) {
        if (req.method !== "GET") throw new RequestError("GET required", 405);
        const asset = await chatAssets.get(
          url.pathname.slice("/chat-assets/".length),
        );
        res.setHeader("Content-Type", asset.mime);
        res.setHeader("Cache-Control", "public, max-age=2592000, immutable");
        res.end(asset.bytes);
        return;
      }
      if (url.pathname === "/internal/events" && req.method === "POST") {
        admin();
        json(
          await ingestEvent(
            decodeInput("/api/metrics/event", await readBody(req)),
          ),
        );
        return;
      }
      if (
        url.pathname === "/internal/metrics/source" &&
        req.method === "POST"
      ) {
        admin();
        json(await runtime.runPromise(metrics.configure(await readBody(req))));
        return;
      }
      if (
        url.pathname === "/internal/publication/release" &&
        req.method === "POST"
      ) {
        admin();
        const input = Schema.decodeUnknownSync(PublicationActivationSchema)(
          await readBody(req, publicationLimits.manifestBytes),
        );
        json(
          await runtime.runPromise(outputChanges(publications.release(input))),
        );
        return;
      }
      if (
        url.pathname === "/internal/publication/activate" &&
        req.method === "POST"
      ) {
        admin();
        const input = Schema.decodeUnknownSync(PublicationActivationSchema)(
          await readBody(req, publicationLimits.manifestBytes),
        );
        const result = await activatePublication(input);
        json(result);
        return;
      }
      if (
        url.pathname === "/internal/publication/receipt" &&
        req.method === "GET"
      ) {
        admin();
        json(
          (await runtime.runPromise(
            publications.receipt(url.searchParams.get("id") ?? ""),
          )) ?? null,
        );
        return;
      }
      if (
        url.pathname === "/internal/publication/current" &&
        req.method === "GET"
      ) {
        admin();
        json(
          (await runtime.runPromise(
            publications.current(url.searchParams.get("overlay") ?? ""),
          )) ?? null,
        );
        return;
      }
      if (
        url.pathname.startsWith("/internal/assets/") &&
        req.method === "PUT"
      ) {
        admin();
        const hash = url.pathname.slice("/internal/assets/".length);
        if (!/^[a-f0-9]{64}$/.test(hash))
          throw new RequestError("Invalid asset hash");
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const part of req) {
          const bytes = Buffer.from(part);
          size += bytes.length;
          if (size > publicationLimits.assetBytes)
            throw new RequestError("Asset is too large", 413);
          chunks.push(bytes);
        }
        const bytes = Buffer.concat(chunks);
        if (createHash("sha256").update(bytes).digest("hex") !== hash)
          throw new RequestError("Asset hash mismatch", 409);
        const temporary = join(assetDirectory, `${hash}.${randomUUID()}.tmp`);
        try {
          await writeFile(temporary, bytes, { mode: 0o600 });
          await rename(temporary, join(assetDirectory, hash));
        } catch {
          await rm(temporary, { force: true }).catch(() => {});
          throw new RequestError(
            "Live asset storage is unavailable. Retry the upload.",
            503,
          );
        }
        json({ ok: true });
        return;
      }
      if (
        url.pathname === "/api/overlay/player" &&
        req.method === "POST" &&
        services.player
      ) {
        const report = Schema.decodeUnknownOption(PlayerReportSchema, {
          onExcessProperty: "error",
        })(await readBody(req, 2048));
        if (report._tag === "None")
          throw new RequestError("Invalid playback report", 400);
        json(await services.player(report.value, token));
        return;
      }
      if (url.pathname === "/api/overlay/sync" && req.method === "POST") {
        json(
          await read("/api/overlay/sync", await readBody(req), token, signal),
        );
        return;
      }
      if (url.pathname === "/api/host/descriptor" && req.method === "POST") {
        json(descriptor);
        return;
      }
      if (req.method !== "GET" && req.method !== "HEAD")
        throw new RequestError("Operation unavailable", 404);
      if (url.pathname.startsWith("/design-assets/")) {
        const id = url.pathname.slice("/design-assets/".length);
        // Asset IDs grant read access under the published renderer contract
        const asset = await designAsset(id);
        if (!asset) throw new RequestError("Asset unavailable", 404);
        res.setHeader("Content-Type", asset.mime);
        res.end(await readFile(join(assetDirectory, asset.hash)));
        return;
      }
      if (
        url.pathname !== "/overlay" &&
        !url.pathname.startsWith("/assets/") &&
        !url.pathname.startsWith("/media/")
      )
        throw new RequestError("Not found", 404);
      if (options.devOrigin) {
        res.writeHead(307, {
          Location: `${options.devOrigin}${url.pathname}${url.search}`,
        });
        res.end();
        return;
      }
      const file =
        url.pathname === "/overlay"
          ? join(renderer, "index.html")
          : resolve(renderer, "." + decodeURIComponent(url.pathname));
      if (!file.startsWith(resolve(renderer) + sep))
        throw new RequestError("Not found", 404);
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: http:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      );
      res.setHeader(
        "Content-Type",
        (
          {
            ".html": "text/html",
            ".js": "text/javascript",
            ".css": "text/css",
            ".png": "image/png",
            ".gif": "image/gif",
            ".webp": "image/webp",
            ".svg": "image/svg+xml",
          } as Record<string, string>
        )[extname(file)] ?? "application/octet-stream",
      );
      const bytes = await readFile(file);
      res.end(req.method === "HEAD" ? undefined : bytes);
    } catch (error) {
      if (!res.destroyed) {
        if (lifecycle.closing()) res.setHeader("Connection", "close");
        // Studio can reconcile the original operation after a storage outage.
        // Keep invalid content and uncertain production outcomes as explicit refusals.
        const storage = isTagged(error, "PersistenceError");
        res.statusCode = storage
          ? 503
          : error instanceof RequestError
            ? error.status
            : 400;
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            error: storage
              ? "Live storage is unavailable. Retry after recovery."
              : error instanceof Error
                ? error.message
                : "Live request failed",
          }),
        );
      }
    } finally {
      if (admitted) activeRequests--;
    }
  });
}
