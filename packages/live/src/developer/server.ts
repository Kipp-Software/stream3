import { developerError, DeveloperRequestError } from "./errors.ts";
import { developerDelivery } from "./delivery.ts";
import { developerSubscriptions, type ReadEventPage } from "./subscriptions.ts";
import {
  decodeDeveloperRequest,
  type DeveloperDiagnostics,
} from "@stream3/contracts";
import { Socket } from "node:net";
import { createServer } from "node:http";
import { createSocket } from "node:dgram";
import { WebSocketServer, WebSocket } from "ws";
import type {
  DeveloperConfiguration,
  DeveloperResponse,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import { readBody } from "../http-body.ts";

const maximumResponseBytes = 1024 * 1024;

/** Network resources live here; all authorization/admission stays in the service. */
export async function developerServer(
  configuration: DeveloperConfiguration,
  service: {
    authenticate: (
      token: string,
      externalRequest?: boolean,
    ) => Promise<{ id: string }>;
    eventHead: () => Promise<string>;
    onCommit: (notify: (head: string) => void) => () => void;
    readEvents: (
      token: string,
      ...args: Parameters<ReadEventPage>
    ) => ReturnType<ReadEventPage>;
    dispatch: (
      raw: unknown,
      token: string,
      transport: "http" | "websocket" | "udp",
    ) => Promise<DeveloperResponse>;
  },
) {
  let active = 0,
    closing = false,
    droppedDatagrams = 0,
    eventControls = 0,
    replayGaps = 0,
    slowConsumerDisconnects = 0;
  const pending = new Set<Promise<unknown>>();
  const tracked = <A>(promise: Promise<A>) => {
    pending.add(promise);
    void promise.finally(() => pending.delete(promise)).catch(() => {});
    return promise;
  };
  const responseError = (raw: unknown, error: unknown): DeveloperResponse => ({
    version: 1,
    id:
      raw &&
      typeof raw === "object" &&
      "id" in raw &&
      typeof raw.id === "string"
        ? raw.id.slice(0, 100)
        : "",
    error: developerError(error),
  });
  const dispatch = async (
    raw: unknown,
    token: string,
    transport: "http" | "websocket" | "udp",
  ) => {
    if (closing || active >= 32)
      return responseError(
        raw,
        new DeveloperRequestError(
          "capacity_exceeded",
          "Developer API capacity reached",
          503,
        ),
      );
    active++;
    try {
      const reply = await tracked(service.dispatch(raw, token, transport));
      if (Buffer.byteLength(JSON.stringify(reply)) > maximumResponseBytes)
        return responseError(
          raw,
          new RequestError(
            "Response exceeds 1 MiB; read smaller resources individually",
            413,
          ),
        );
      return reply;
    } catch (error) {
      return responseError(raw, error);
    } finally {
      active--;
    }
  };
  let httpActive = 0;
  const server = createServer(async (req, res) => {
    let admitted = false;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      if (!allowed(req.headers.host, req.headers.origin))
        throw new RequestError("Origin denied", 403);
      if (closing || httpActive >= 16)
        throw new DeveloperRequestError(
          "capacity_exceeded",
          "HTTP capacity reached",
          503,
        );
      httpActive++;
      admitted = true;
      if (req.method !== "POST" || req.url !== "/developer/v1/rpc")
        throw new RequestError("Unknown endpoint", 404);
      const token = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
      await tracked(service.authenticate(token));
      const raw = await readBody(req, 262144).catch((error: unknown) => {
        if (error instanceof SyntaxError)
          throw new RequestError("Invalid JSON", 400);
        throw error;
      });
      const reply = await dispatch(raw, token, "http");
      res.statusCode = "error" in reply ? reply.error.status : 200;
      res.end(JSON.stringify(reply));
    } catch (error) {
      const reply = responseError(null, error);
      res.statusCode = "error" in reply ? reply.error.status : 400;
      res.end(JSON.stringify(reply));
    } finally {
      if (admitted) httpActive--;
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  server.maxConnections = 64;
  const sockets = new Set<Socket>();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.setTimeout(15000, () => socket.destroy());
  });
  let port = configuration.port;
  const allowed = (host?: string, origin?: string) =>
    [`127.0.0.1:${port}`, `localhost:${port}`].includes(host ?? "") &&
    (!origin ||
      [`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(
        origin,
      ));
  const ws = new WebSocketServer({
    noServer: true,
    maxPayload: 262144,
    perMessageDeflate: false,
  });
  const sessions = new Set<ReturnType<typeof developerSubscriptions>>();
  const principalSubscriptions = new Map<string, number>();
  const delivery = developerDelivery();
  const notify = (head: string) => {
    for (const session of sessions) delivery.wake(session, head);
  };
  const unlisten = service.onCommit(notify);
  // Recovery and idle revocation checks only. Committed writes, new readers,
  // remaining pages and acknowledgements drive normal delivery.
  let polling = false;
  const poll = setInterval(() => {
    if (closing || polling || ![...sessions].some((session) => session.active))
      return;
    polling = true;
    void tracked(service.eventHead())
      .then(notify)
      .catch(() => {
        for (const peer of ws.clients)
          peer.close(1011, "Event journal unavailable");
      })
      .finally(() => {
        polling = false;
      });
  }, 1000);
  const heartbeat = setInterval(() => {
    for (const peer of ws.clients) {
      if (!alive.has(peer)) peer.terminate();
      else {
        alive.delete(peer);
        peer.ping();
      }
    }
  }, 15000);
  const alive = new Set<WebSocket>();
  server.on("upgrade", (req, socket, head) => {
    if (
      closing ||
      req.url !== "/developer/v1/ws" ||
      !allowed(req.headers.host, req.headers.origin) ||
      ws.clients.size >= 32
    ) {
      socket.destroy();
      return;
    }
    ws.handleUpgrade(req, socket, head, (peer) => {
      if (socket instanceof Socket) socket.setTimeout(0);
      alive.add(peer);
      peer.on("pong", () => alive.add(peer));
      let principal = "";
      let token = "",
        authenticating = false,
        inFlight = 0;
      const deadline = setTimeout(
        () => peer.close(1008, "Authentication timeout"),
        5000,
      );
      let slowConsumerCounted = false;
      const slowConsumer = () => {
        if (!slowConsumerCounted)
          slowConsumerDisconnects = Math.min(
            Number.MAX_SAFE_INTEGER,
            slowConsumerDisconnects + 1,
          );
        slowConsumerCounted = true;
      };
      const send = (value: unknown) => {
        const encoded = JSON.stringify(value);
        if (
          peer.bufferedAmount + Buffer.byteLength(encoded) >
          maximumResponseBytes
        ) {
          slowConsumer();
          peer.close(1013, "Slow consumer");
          return;
        }
        if (peer.readyState === WebSocket.OPEN) peer.send(encoded);
      };
      const subscriptions = developerSubscriptions({
        read: (types, cursor, capacity) =>
          tracked(service.readEvents(token, types, cursor, capacity)),
        wake: () => delivery.wake(subscriptions),
        authenticate: (externalRequest) =>
          tracked(service.authenticate(token, externalRequest)),
        reserve: () => {
          const count = principalSubscriptions.get(principal) ?? 0;
          if (count >= 64)
            throw new RequestError(
              "Use at most 64 subscriptions per grant",
              429,
            );
          principalSubscriptions.set(principal, count + 1);
        },
        release: () => {
          const count = (principalSubscriptions.get(principal) ?? 1) - 1;
          if (count) principalSubscriptions.set(principal, count);
          else principalSubscriptions.delete(principal);
        },
        send,
        close: (reason) => peer.close(1008, reason),
        slowConsumer,
        replayGap: () => {
          replayGaps = Math.min(Number.MAX_SAFE_INTEGER, replayGaps + 1);
        },
      });
      sessions.add(subscriptions);
      peer.on("close", () => {
        alive.delete(peer);
        sessions.delete(subscriptions);
        delivery.remove(subscriptions);
      });
      peer.on("error", () => peer.terminate());
      peer.on("close", () => clearTimeout(deadline));
      peer.on("message", (data, binary) => {
        const bytes = Buffer.isBuffer(data)
          ? data
          : Array.isArray(data)
            ? Buffer.concat(data)
            : Buffer.from(data);
        if (
          binary ||
          inFlight >= 16 ||
          (!token &&
            (authenticating || Buffer.byteLength(bytes.toString()) > 1024))
        ) {
          peer.close(1008, "Frame limit");
          return;
        }
        let raw: unknown;
        try {
          raw = JSON.parse(bytes.toString());
        } catch {
          peer.close(1008, "Invalid JSON");
          return;
        }
        if (!token) {
          if (
            !raw ||
            typeof raw !== "object" ||
            !("type" in raw) ||
            raw.type !== "authenticate" ||
            !("version" in raw) ||
            raw.version !== 1 ||
            !("token" in raw) ||
            typeof raw.token !== "string"
          ) {
            peer.close(1008, "Authenticate first");
            return;
          }
          const credential = raw.token;
          authenticating = true;
          void tracked(service.authenticate(credential)).then(
            (grant) => {
              principal = grant.id;
              token = credential;
              clearTimeout(deadline);
              send({ version: 1, type: "authenticated" });
            },
            () => peer.close(1008, "Invalid developer grant"),
          );
          return;
        }
        inFlight++;
        const execute = async () => {
          let request;
          try {
            request = decodeDeveloperRequest(raw);
          } catch {
            return responseError(
              raw,
              new RequestError("Invalid public v1 request", 400),
            );
          }
          switch (request.method) {
            case "events.subscribe":
            case "events.ack":
            case "events.unsubscribe":
              eventControls++;
              try {
                return await tracked(subscriptions.command(request));
              } catch (error) {
                return responseError(raw, error);
              } finally {
                eventControls--;
              }
            default:
              return dispatch(raw, token, "websocket");
          }
        };
        void execute()
          .then((reply) => {
            send(reply);
            if ("error" in reply && reply.error.status === 401)
              peer.close(1008, "Grant revoked");
          })
          .finally(() => inFlight--);
      });
    });
  });
  const udp = configuration.udpPort === null ? null : createSocket("udp4");
  // No datagram response: receipt discovery uses authenticated HTTP.
  udp?.on("message", (bytes, remote) => {
    if (
      closing ||
      remote.address !== "127.0.0.1" ||
      bytes.length > 1200 ||
      active >= 32
    ) {
      droppedDatagrams++;
      return;
    }
    try {
      const packet = JSON.parse(bytes.toString()) as {
        token?: unknown;
        request?: unknown;
      };
      if (typeof packet?.token !== "string") {
        droppedDatagrams++;
        return;
      }
      void dispatch(packet.request, packet.token, "udp").then((reply) => {
        if ("error" in reply) droppedDatagrams++;
      });
    } catch {
      droppedDatagrams++;
    }
  });
  const close = async () => {
    closing = true;
    unlisten();
    delivery.close();
    clearInterval(poll);
    clearInterval(heartbeat);
    for (const session of sessions) session.close();
    for (const peer of ws.clients) peer.terminate();
    ws.close();
    for (const socket of sockets) socket.destroy();
    await Promise.all([
      new Promise<void>((resolve) => server.close(() => resolve())),
      ...(udp
        ? [
            new Promise<void>((resolve) => {
              try {
                udp.close(() => resolve());
              } catch {
                resolve();
              }
            }),
          ]
        : []),
    ]);
    await Promise.allSettled(pending);
  };
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => {
        server.removeListener("error", reject);
        resolve();
      });
    });
    const address = server.address();
    if (address && typeof address !== "string") port = address.port;
    if (udp)
      await new Promise<void>((resolve, reject) => {
        udp.once("error", reject);
        udp.bind(configuration.udpPort!, "127.0.0.1", () => {
          udp.removeListener("error", reject);
          resolve();
        });
      });
    // Persistent error handlers prevent asynchronous socket errors from crashing Live.
    server.on("error", () => {
      void close();
    });
    udp?.on("error", () => {
      droppedDatagrams++;
    });
    return {
      url: `http://127.0.0.1:${port}`,
      udpPort: udp?.address().port ?? null,
      diagnostics: (): DeveloperDiagnostics => {
        const delivery = [...sessions].map((session) => session.diagnostics());
        return {
          droppedDatagrams,
          connections: ws.clients.size,
          subscriptions: delivery.reduce(
            (count, session) => count + session.subscriptions,
            0,
          ),
          inFlightCommands: active + eventControls,
          unacknowledgedEvents: delivery.reduce(
            (count, session) => count + session.unacknowledgedEvents,
            0,
          ),
          unacknowledgedBytes: delivery.reduce(
            (count, session) => count + session.unacknowledgedBytes,
            0,
          ),
          replayGaps,
          slowConsumerDisconnects,
        };
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
