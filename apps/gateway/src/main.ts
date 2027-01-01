import {
  gatewayTransportBudget,
  gatewayTransportLimits,
} from "./transport-budget.ts";
import * as Schema from "effect/Schema";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Effect from "effect/Effect";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Clock from "effect/Clock";
import { superviseConsumer } from "@stream3/workflows";
import type { PluginGateway } from "./plugins.ts";
import {
  GatewayServices,
  gatewayLayer,
  type GatewayOptions,
} from "./services.ts";
import { RequestError } from "@stream3/workflows/errors";
import { createServer } from "node:http";
import { credentialHash, type GatewayConfiguration } from "./identity.ts";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import {
  PluginDeliveryAcknowledgementSchema,
  isRemoteRead,
  remoteRequestPolicy,
  KickModerationIdentitySchema,
  KickModerationReasonSchema,
} from "@stream3/contracts";
export const relayRequestLimits = { total: 100, perTenant: 32, perHost: 16 };

export async function startGateway(options: GatewayOptions = {}) {
  const directory =
    options.directory || process.env.STREAM3_GATEWAY_DATA || ".stream3/gateway";
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const runtime = ManagedRuntime.make(gatewayLayer(directory, options));
  let closed: Promise<void> | undefined;
  const close = () => (closed ??= runtime.dispose());
  try {
    const gateway = await startOwnedGateway(
      options.port ?? Number(process.env.STREAM3_GATEWAY_PORT || 43131),
      runtime,
      options.clock,
    );
    return { ...gateway, close };
  } catch (error) {
    try {
      await close();
    } catch (cleanup) {
      throw new AggregateError(
        [error, cleanup],
        "Gateway startup and cleanup failed",
      );
    }
    throw error;
  }
}

async function startOwnedGateway(
  port: number,
  runtime: ManagedRuntime.ManagedRuntime<GatewayServices, unknown>,
  clock?: Clock.Clock,
) {
  const { identity, peers, kick, pluginsForPort } =
    await runtime.runPromise(GatewayServices);
  let closing = false;
  const cancellation = new AbortController();
  const operations = new Set<Promise<unknown>>();
  const run = <A, E>(effect: Effect.Effect<A, E>, signal?: AbortSignal) => {
    if (closing)
      return Promise.reject(new RequestError("Gateway is shutting down", 503));
    const operation = runtime.runPromise(effect, {
      signal: signal
        ? AbortSignal.any([signal, cancellation.signal])
        : cancellation.signal,
    });
    operations.add(operation);
    void operation.finally(() => operations.delete(operation)).catch(() => {});
    return operation;
  };
  const peerCredentials = new Map<string, string>();
  const responsive = new WeakSet<WebSocket>();
  let plugins: PluginGateway | null = null;
  const pending = new Map<
    string,
    {
      hostId: string;
      tenantId: string;
      done: (status: number, body: unknown) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const transport = gatewayTransportBudget();
  const server = createServer(
    { maxHeaderSize: 16 * 1024, headersTimeout: 10000, requestTimeout: 30000 },
    async (req, res) => {
      const release = transport.request();
      if (!release || closing) {
        release?.();
        res.writeHead(503, {
          Connection: "close",
          "Content-Type": "application/json",
        });
        res.end(
          JSON.stringify({
            error: "Gateway request capacity reached; retry later",
          }),
        );
        return;
      }
      const request = new AbortController();
      let handlerFinished = false,
        responseClosed = false;
      const responseDone = () => {
        responseClosed = true;
        if (handlerFinished) release();
      };
      res.once("close", () => {
        if (!res.writableFinished) request.abort();
        responseDone();
      });
      res.once("finish", responseDone);
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      );
      const send = (status: number, body: unknown) => {
        if (!res.writableEnded) {
          res.writeHead(status);
          res.end(JSON.stringify(body));
        }
      };
      try {
        if (req.headers.origin)
          throw new Error(
            "This gateway accepts native clients and trusted server requests only",
          );
        const requestPath = new URL(req.url || "/", `http://127.0.0.1:${port}`)
          .pathname;
        const pluginHook = requestPath.match(
          /^\/hooks\/plugins\/(pw_[a-f0-9]{32})$/,
        );
        if (pluginHook && req.method !== "POST")
          throw new RequestError("POST required", 405);
        const chunks: Buffer[] = [];
        let bytes = 0;
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > (pluginHook ? 65_536 : 256000)) {
            send(413, {
              error: "Request too large",
            });
            return;
          }
          chunks.push(chunk);
        }
        const raw = Buffer.concat(chunks).toString("utf8");
        if (pluginHook) {
          if (!plugins)
            throw new RequestError(
              "Public plugin webhooks are not configured on this relay",
              503,
            );
          await run(identity.eventEndpoint(pluginHook[1]));
          const contentType = req.headers["content-type"]?.split(";")[0].trim();
          if (
            !["application/json", "application/x-www-form-urlencoded"].includes(
              contentType ?? "",
            )
          )
            throw new RequestError(
              "Use JSON or form-encoded webhook content",
              415,
            );
          send(
            200,
            await run(
              plugins.accept(pluginHook[1], raw, req.headers.authorization, {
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
              }),
            ),
          );
          return;
        }
        const hostId = String(req.headers["x-stream3-host"] || "");
        let hostAuthenticated = false;
        if (
          requestPath.startsWith("/oauth/kick/") &&
          requestPath !== "/oauth/kick/callback"
        ) {
          await run(
            identity.authenticateHost(
              req.headers.authorization?.replace(/^Bearer /, "") || "",
              hostId,
            ),
          );
          hostAuthenticated = true;
        }
        if (
          await run(
            kick.handle(
              requestPath,
              req,
              res,
              raw,
              hostAuthenticated,
              hostId,
              identity.requireHost(
                hostId,
                credentialHash(
                  req.headers.authorization?.replace(/^Bearer /, "") || "",
                ),
              ),
            ),
            request.signal,
          )
        )
          return;
        const body = raw ? JSON.parse(raw) : {},
          path = new URL(req.url || "/", `http://127.0.0.1:${port}`).pathname,
          token = req.headers.authorization?.replace(/^Bearer /, "") || "";
        if (path === "/health") {
          send(200, {
            ok: true,
            hosts: peers.size,
          });
          return;
        }
        const match = path.match(/^\/h\/([a-zA-Z0-9-]+)(\/api\/.*)$/);
        if (match) {
          const policy = remoteRequestPolicy(match[2], req.method);
          if (policy._tag === "NotFound") {
            send(404, { error: "Not found" });
            return;
          }
          if (policy._tag === "MethodNotAllowed") {
            send(405, { error: "Method not allowed" });
            return;
          }
          const authority = await run(identity.remote(match[1]));
          const hostId = match[1],
            peer = peers.get(hostId);
          if (!peer || peer.readyState !== WebSocket.OPEN) {
            send(503, {
              error: "Streaming PC is offline",
            });
            return;
          }
          if (peer.bufferedAmount > 2 * 1024 * 1024) {
            throw new RequestError(
              "Host response buffer is full; retry later",
              503,
            );
          }
          const requests = [...pending.values()];
          if (
            pending.size >= relayRequestLimits.total ||
            requests.filter((request) => request.hostId === hostId).length >=
              relayRequestLimits.perHost ||
            requests.filter(
              (request) => request.tenantId === authority.tenant.id,
            ).length >= relayRequestLimits.perTenant
          ) {
            send(429, {
              error: "Relay busy",
            });
            return;
          }
          if (request.signal.aborted) return;
          const id = randomUUID();
          const read = isRemoteRead(policy.path);
          const cancel = () => {
            if (!pending.delete(id)) return;
            clearTimeout(timer);
            if (read && peer.readyState === WebSocket.OPEN)
              peer.send(JSON.stringify({ type: "cancel-read", id }));
          };
          const timer = setTimeout(() => {
            cancel();
            send(504, {
              error:
                "Host did not acknowledge. Refresh state before trying again.",
            });
          }, 12000);
          pending.set(id, {
            hostId,
            tenantId: authority.tenant.id,
            done: send,
            timer,
          });
          if (read)
            request.signal.addEventListener("abort", cancel, { once: true });
          peer.send(
            JSON.stringify({
              type: "request",
              id,
              path: policy.path,
              method: policy.method,
              body,
              token,
            }),
          );
          return;
        }
        send(404, {
          error: "Not found",
        });
      } catch (e) {
        send(e instanceof RequestError ? e.status : 400, {
          error: (e as Error).message,
        });
      } finally {
        handlerFinished = true;
        if (responseClosed) release();
      }
    },
  );
  server.maxConnections = gatewayTransportLimits.sockets;
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 2000000,
  });
  server.on("upgrade", (req, socket, head) => {
    void (async () => {
      const token = req.headers.authorization?.replace(/^Bearer /, "") || "",
        hostId = String(req.headers["x-stream3-host"] || "");
      if (req.url !== "/host" || !/^[a-zA-Z0-9-]{8,80}$/.test(hostId)) {
        socket.destroy();
        return;
      }
      const hash = credentialHash(token);
      await run(identity.requireHost(hostId, hash));
      if (
        closing ||
        socket.destroyed ||
        (!peers.has(hostId) && peers.size >= gatewayTransportLimits.peers)
      ) {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        peers.get(hostId)?.close();
        peers.set(hostId, ws);
        responsive.add(ws);
        ws.on("pong", () => responsive.add(ws));
        peerCredentials.set(hostId, hash);
        const inbox = transport.peer(
          async (raw) => {
            if (peers.get(hostId) !== ws) return;
            if (ws.bufferedAmount > 2 * 1024 * 1024) {
              ws.close(1013, "Gateway response buffer full; reconnect");
              return;
            }
            let registration: { id?: unknown; revision?: unknown } | undefined;
            let inboxRequestId: string | undefined;
            let inboxResultType = "plugin-inbox-result";
            try {
              try {
                await run(identity.requireHost(hostId, hash));
              } catch {
                ws.terminate();
                return;
              }
              if (peers.get(hostId) !== ws) return;
              const m = JSON.parse(
                new TextDecoder().decode(
                  Array.isArray(raw) ? Buffer.concat(raw) : raw,
                ),
              );
              if (m.type === "kick-inbox") {
                if (
                  typeof m.requestId !== "string" ||
                  !m.requestId ||
                  m.requestId.length > 100
                )
                  return;
                inboxRequestId = m.requestId;
                inboxResultType = "kick-inbox-result";
                if (!["inspect", "hold", "discard"].includes(m.action))
                  throw new RequestError("Invalid Kick inbox action");
                const selected =
                  m.action === "inspect"
                    ? undefined
                    : Schema.decodeUnknownSync(KickModerationIdentitySchema)(
                        m.identity,
                      );
                const reason =
                  m.action === "hold"
                    ? Schema.decodeUnknownSync(KickModerationReasonSchema)(
                        m.reason,
                      )
                    : undefined;
                const result = await run(
                  kick.inboxControl(hostId, m.action, selected, reason),
                );
                if (
                  peers.get(hostId) === ws &&
                  ws.readyState === WebSocket.OPEN
                )
                  ws.send(
                    JSON.stringify({
                      type: "kick-inbox-result",
                      requestId: inboxRequestId,
                      result,
                    }),
                  );
                return;
              }
              if (m.type === "plugin-inbox") {
                if (
                  typeof m.requestId !== "string" ||
                  !m.requestId ||
                  m.requestId.length > 100
                )
                  return;
                inboxRequestId = m.requestId;
                if (!plugins)
                  throw new RequestError(
                    "Public plugin webhooks are not configured on this relay",
                    503,
                  );
                if (m.action !== "inspect" && m.action !== "discard")
                  throw new RequestError("Invalid plugin inbox action");
                const result =
                  m.action === "inspect"
                    ? await run(plugins.inspect(hostId, m.sourceId, m.revision))
                    : await run(
                        plugins.discard(hostId, m.sourceId, m.revision, m.ids),
                      );
                if (
                  peers.get(hostId) === ws &&
                  ws.readyState === WebSocket.OPEN
                )
                  ws.send(
                    JSON.stringify({
                      type: "plugin-inbox-result",
                      requestId: inboxRequestId,
                      result,
                    }),
                  );
                return;
              }
              if (m.type === "plugin-register") {
                registration = m.registration;
                if (!plugins)
                  throw new RequestError(
                    "Configure a public HTTPS gateway URL to receive plugin webhooks",
                    503,
                  );
                const result = await run(
                  plugins.register(hostId, m.registration),
                );
                if (
                  peers.get(hostId) === ws &&
                  ws.readyState === WebSocket.OPEN
                )
                  ws.send(
                    JSON.stringify({
                      type: "plugin-registered",
                      sourceId: m.registration.id,
                      revision: m.registration.revision,
                      ...result,
                    }),
                  );
                return;
              }
              if (m.type === "plugin-ack") {
                const ack = Schema.decodeUnknownSync(
                  PluginDeliveryAcknowledgementSchema,
                )(m);
                if (plugins)
                  await run(
                    plugins.acknowledge(
                      hostId,
                      ack.endpointId,
                      ack.id,
                      ack.outcome === "expired"
                        ? ack
                        : { outcome: "committed", revision: ack.revision },
                    ),
                  );
                return;
              }
              if (m.type === "kick-account") {
                await run(kick.resume(hostId, m.accountId));
                return;
              }
              if (m.type === "kick-ack") {
                await run(
                  kick.acknowledge(
                    hostId,
                    Schema.decodeUnknownSync(KickModerationIdentitySchema)(
                      m.identity,
                    ),
                  ),
                );
                return;
              }
              await run(identity.remote(hostId));
              const p = pending.get(m.id);
              if (!p || p.hostId !== hostId) return;
              clearTimeout(p.timer);
              pending.delete(m.id);
              p.done(
                Number.isInteger(m.status) && m.status >= 200 && m.status <= 599
                  ? m.status
                  : 502,
                m.body,
              );
            } catch (error) {
              if (
                inboxRequestId &&
                peers.get(hostId) === ws &&
                ws.readyState === WebSocket.OPEN
              )
                ws.send(
                  JSON.stringify({
                    type: inboxResultType,
                    requestId: inboxRequestId,
                    error:
                      error instanceof Error
                        ? error.message
                        : "Plugin inbox request failed",
                    status: error instanceof RequestError ? error.status : 503,
                  }),
                );
              if (
                registration &&
                peers.get(hostId) === ws &&
                ws.readyState === WebSocket.OPEN
              )
                ws.send(
                  JSON.stringify({
                    type: "plugin-registered",
                    sourceId:
                      typeof registration.id === "string"
                        ? registration.id
                        : "",
                    revision: Number.isSafeInteger(registration.revision)
                      ? registration.revision
                      : 0,
                    error:
                      error instanceof Error
                        ? error.message
                        : "Plugin relay registration failed",
                  }),
                );
            }
          },
          () => ws.terminate(),
        );
        ws.on("message", (raw) => {
          const data = Array.isArray(raw)
            ? Buffer.concat(raw)
            : raw instanceof ArrayBuffer
              ? new Uint8Array(raw)
              : raw;
          if (!inbox.push(data))
            ws.close(1013, "Gateway message capacity reached; reconnect");
        });
        ws.on("close", () => {
          inbox.close();
          if (peers.get(hostId) !== ws) return;
          peers.delete(hostId);
          peerCredentials.delete(hostId);
          for (const [id, p] of pending) {
            if (p.hostId === hostId) {
              clearTimeout(p.timer);
              pending.delete(id);
              p.done(503, {
                error:
                  "Host disconnected; command outcome may be unknown. Refresh state.",
              });
            }
          }
        });
        ws.on("error", () => {});
      });
    })().catch(() => socket.destroy());
  });
  const authority = Semaphore.makeUnsafe(1);
  const refreshAuthority = Effect.gen(function* () {
    const active = new Map(
      (yield* identity.activeHosts()).map((host) => [host.id, host.hash]),
    );
    for (const [hostId, ws] of peers) {
      if (active.get(hostId) !== peerCredentials.get(hostId)) {
        // Remove synchronously before admitting any more relay requests.
        peers.delete(hostId);
        peerCredentials.delete(hostId);
        ws.terminate();
        for (const [id, request] of pending)
          if (request.hostId === hostId) {
            pending.delete(id);
            clearTimeout(request.timer);
            request.done(401, {
              error:
                "Host authorization revoked; command outcome may be unknown",
            });
          }
      }
    }
    for (const hostId of new Set(
      [...pending.values()].map((request) => request.hostId),
    )) {
      const allowed = yield* identity.remote(hostId).pipe(
        Effect.as(true),
        Effect.catch(() => Effect.succeed(false)),
      );
      if (!allowed)
        for (const [id, request] of pending)
          if (request.hostId === hostId) {
            pending.delete(id);
            clearTimeout(request.timer);
            request.done(403, {
              error:
                "Remote authorization expired; command outcome may be unknown",
            });
          }
    }
  });
  const monitor = Effect.gen(function* () {
    yield* Effect.forkIn(
      Effect.forever(
        Effect.sleep("1 second").pipe(
          Effect.andThen(authority.withPermit(refreshAuthority)),
          Effect.onError(() =>
            Effect.sync(() => {
              for (const ws of peers.values()) ws.terminate();
            }),
          ),
        ),
      ).pipe(superviseConsumer("Gateway authority refresh")),
      runtime.scope,
    );
    yield* Effect.forkIn(
      Effect.forever(
        Effect.sleep("20 seconds").pipe(
          Effect.andThen(
            Effect.sync(() => {
              for (const ws of peers.values()) {
                if (!responsive.delete(ws)) ws.terminate();
                else ws.ping();
              }
            }),
          ),
        ),
      ).pipe(superviseConsumer("Gateway heartbeat")),
      runtime.scope,
    );
  });
  const drain = async () => {
    closing = true;
    cancellation.abort();
    for (const ws of wss.clients) ws.terminate();
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.done(503, {
        error: "Gateway shutting down; command outcome may be unknown",
      });
    }
    pending.clear();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    const stopped = new Promise<void>((resolve) =>
      server.close(() => resolve()),
    );
    server.closeAllConnections();
    await stopped;
    await Promise.allSettled(operations);
  };
  // Register after the service layer so even a failed bind or plugin startup
  // drains the transport before disposing workers, ownership and SQLite.
  await runtime.runPromise(
    Scope.addFinalizer(runtime.scope, Effect.promise(drain)),
  );
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, process.env.STREAM3_GATEWAY_BIND || "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  const boundPort = (server.address() as { port: number }).port;
  plugins = await run(pluginsForPort(boundPort));
  await run(
    monitor.pipe(
      Effect.updateService(Clock.Clock, (current) => clock ?? current),
    ),
  );

  return {
    configure: async (configuration: GatewayConfiguration) => {
      if (closing) throw new RequestError("Gateway is shutting down", 503);
      await run(
        authority.withPermit(
          identity
            .configure(configuration)
            .pipe(Effect.andThen(refreshAuthority)),
        ),
      );
    },
    port: boundPort,
  };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const gateway = await startGateway();
  console.log(`stream3 gateway listening on ${gateway.port}`);
  for (const s of ["SIGINT", "SIGTERM"] as const)
    process.on(s, () => void gateway.close().then(() => process.exit(0)));
}
