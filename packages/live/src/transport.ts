import { localOrigins } from "./local-origin.ts";
import { liveReplyBudget } from "./reply-budget.ts";
import { STATUS_CODES } from "node:http";
import type { Server, IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, WebSocket } from "ws";
import * as Schema from "effect/Schema";
import {
  LiveClientFrameSchema,
  liveTransportLimits as limits,
  ProtocolVersion,
  CompatibilityMessage,
  decodeInput,
  decodeOutput,
  type LiveServerFrame,
  type LiveReadPath,
  type RendererReport,
  type WebhookReceipt,
  type WebhookReply,
  type ChatStreamPacket,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

/** One bounded socket multiplexes replaceable reads and chat. Reservations include
 * cancelled reads until their handlers finish; disconnect never retries work. */
export function liveTransport(options: {
  devOrigin?: string;
  health?: {
    report: (owner: object, report: RendererReport, token: string) => void;
    remove: (owner: object) => void;
  };
  server: Server;
  port: () => number;
  maintenance?: () => boolean;
  authorizeWebhook?: (source: string, authorization: string) => Promise<void>;
  webhook?: (
    source: string,
    body: string,
    authorization: string,
  ) => Promise<WebhookReceipt>;
  chat: {
    subscribe: (
      url: URL,
      token: string,
      sink: {
        send: (packet: ChatStreamPacket) => void;
        end: (error?: RequestError) => void;
      },
    ) => () => void;
  };
  read: (
    path: LiveReadPath,
    input: unknown,
    token: string,
    signal: AbortSignal,
    owner?: object,
  ) => Promise<unknown>;
}) {
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: limits.incomingBytes,
  });
  const hooks = new WebSocketServer({
    noServer: true,
    maxPayload: 65536,
    perMessageDeflate: false,
  });
  const authenticating = new Set<Duplex>();
  let submissions = 0;
  let closed = false;
  let operations = 0;
  const replies = liveReplyBudget();
  const responsive = new WeakSet<WebSocket>();
  const heartbeat = setInterval(() => {
    for (const socket of [...sockets.clients, ...hooks.clients]) {
      if (!responsive.delete(socket)) socket.terminate();
      else socket.ping();
    }
  }, 15000);
  sockets.on("connection", (socket) => {
    responsive.add(socket);
    socket.on("pong", () => responsive.add(socket));
    const budget = replies.peer();
    const active = new Map<number, () => void>();
    const send = (frame: LiveServerFrame) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      const json = JSON.stringify(frame);
      const bytes = Buffer.byteLength(json);
      if (bytes > limits.responseBytes) {
        send({
          type: "error",
          id: frame.id,
          status: 413,
          code: "live_response_too_large",
          error: "This live response exceeds the 64 MiB transfer limit.",
        });
        return;
      }
      const release = budget.reserve(bytes);
      if (!release) {
        socket.terminate();
        return;
      }
      try {
        socket.send(json, (error) => {
          release();
          if (error) socket.terminate();
        });
      } catch {
        release();
        socket.terminate();
      }
    };
    const fail = (id: number, error: unknown) =>
      send({
        type: "error",
        id,
        status: error instanceof RequestError ? error.status : 400,
        error: error instanceof Error ? error.message : "Live request failed",
        code: "request_failed",
      });
    socket.on("message", (bytes, binary) => {
      if (closed || socket.readyState !== WebSocket.OPEN) return;
      let frame: Schema.Schema.Type<typeof LiveClientFrameSchema>;
      try {
        if (binary) throw new Error("Text frames required");
        frame = Schema.decodeUnknownSync(LiveClientFrameSchema)(
          JSON.parse(
            (Array.isArray(bytes)
              ? Buffer.concat(bytes)
              : Buffer.from(bytes as Uint8Array)
            ).toString("utf8"),
          ),
        );
      } catch {
        socket.close(1008, "Invalid live request");
        return;
      }
      if (frame.type === "cancel") {
        active.get(frame.id)?.();
        return;
      }
      if (active.has(frame.id)) {
        socket.close(1008, "Duplicate live request ID");
        return;
      }
      if (frame.protocol !== ProtocolVersion) {
        send({
          type: "error",
          id: frame.id,
          status: 409,
          code: "incompatible",
          error: CompatibilityMessage,
        });
        return;
      }
      if (
        active.size >= limits.perConnection ||
        operations >= limits.operations
      ) {
        fail(
          frame.id,
          new RequestError("Live subscription capacity reached", 429),
        );
        return;
      }
      if (frame.type === "health") {
        try {
          if (!options.health)
            throw new RequestError("Renderer health unavailable", 503);
          options.health.report(socket, frame.report, frame.token);
          send({ type: "result", id: frame.id, value: { ok: true } });
        } catch (error) {
          fail(frame.id, error);
        }
        return;
      }
      operations++;
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        active.delete(frame.id);
        operations--;
      };
      if (frame.type === "chat") {
        // Register cancellation before subscribing: initial snapshot delivery is synchronous.
        let stop: (() => void) | undefined;
        active.set(frame.id, () => {
          stop?.();
          release();
        });
        try {
          stop = options.chat.subscribe(
            new URL(`http://localhost/?${frame.query}`),
            frame.token,
            {
              send: (value) => send({ type: "chat", id: frame.id, value }),
              end: (error) => {
                release();
                if (error) fail(frame.id, error);
              },
            },
          );
          if (released || socket.readyState !== WebSocket.OPEN) {
            stop();
            release();
          }
        } catch (error) {
          release();
          fail(frame.id, error);
        }
        return;
      }
      const controller = new AbortController();
      active.set(frame.id, () => controller.abort());
      const request = frame;
      void (async () => {
        try {
          const input = decodeInput(request.path, request.input);
          const result = await options.read(
            request.path,
            input,
            request.token,
            controller.signal,
            socket,
          );
          if (!controller.signal.aborted)
            send({
              type: "result",
              id: request.id,
              value: decodeOutput(request.path, result),
            });
        } catch (error) {
          if (!controller.signal.aborted) fail(request.id, error);
        } finally {
          release();
        }
      })();
    });
    socket.on("error", () => socket.terminate());
    socket.once("close", () => {
      options.health?.remove(socket);
      for (const cancel of active.values()) cancel();
    });
  });
  const upgrade = async (
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ) => {
    const expected = `127.0.0.1:${options.port()}`;
    const origin = request.headers.origin;
    if (closed || options.maintenance?.()) {
      socket.end(
        "HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n",
      );
      return;
    }
    const hook = /^\/hooks\/plugins\/(wh_[a-f0-9]{32})$/.exec(
      request.url ?? "",
    );
    const accept = options.webhook;
    const authorization = request.headers.authorization;
    if (
      (request.url !== "/api/live" &&
        !(hook && accept && authorization?.startsWith("Bearer "))) ||
      ![expected, `localhost:${options.port()}`].includes(
        request.headers.host ?? "",
      ) ||
      (origin &&
        !localOrigins(options.port(), options.devOrigin).includes(origin))
    ) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    if (
      sockets.clients.size + hooks.clients.size + authenticating.size >=
        limits.connections ||
      (hook && hooks.clients.size + authenticating.size >= 16)
    ) {
      socket.end(
        "HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n",
      );
      return;
    }
    if (hook && accept && authorization) {
      authenticating.add(socket);
      const onSocketError = () => socket.destroy();
      socket.on("error", onSocketError);
      try {
        if (!options.authorizeWebhook)
          throw new RequestError("Webhook unavailable", 503);
        await options.authorizeWebhook(hook[1], authorization);
      } catch (error) {
        const status = error instanceof RequestError ? error.status : 503;
        if (!socket.destroyed)
          socket.end(
            `HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\n\r\n`,
          );
        return;
      } finally {
        authenticating.delete(socket);
      }
      if (closed || socket.destroyed) return;
      if (options.maintenance?.()) {
        socket.end(
          "HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n",
        );
        return;
      }
      socket.off("error", onSocketError);
      hooks.handleUpgrade(request, socket, head, (peer) => {
        responsive.add(peer);
        peer.on("pong", () => responsive.add(peer));
        peer.on("error", () => peer.terminate());
        let busy = false;
        peer.on("message", async (data, binary) => {
          if (binary) return peer.close(1003, "Send JSON text");
          if (peer.readyState !== WebSocket.OPEN) return;
          if (
            closed ||
            options.maintenance?.() ||
            busy ||
            submissions >= 16 ||
            peer.bufferedAmount > 65536
          )
            return peer.close(1013, "Retry with the original event ID");
          busy = true;
          submissions++;
          try {
            const receipt = await accept(
              hook[1],
              (Array.isArray(data)
                ? Buffer.concat(data)
                : Buffer.isBuffer(data)
                  ? data
                  : Buffer.from(data)
              ).toString("utf8"),
              authorization,
            );
            if (peer.readyState === WebSocket.OPEN)
              peer.send(
                JSON.stringify({
                  accepted: true,
                  receipt,
                } satisfies WebhookReply),
              );
          } catch (error) {
            if (peer.readyState === WebSocket.OPEN) {
              const status = error instanceof RequestError ? error.status : 500;
              peer.send(
                JSON.stringify({
                  accepted: false,
                  status,
                  error:
                    error instanceof Error
                      ? error.message
                      : "Submission failed",
                } satisfies WebhookReply),
              );
              if ([401, 403, 404].includes(status))
                peer.close(1008, "Source unavailable");
            }
          } finally {
            submissions--;
            busy = false;
          }
        });
      });
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) =>
      sockets.emit("connection", ws, request),
    );
  };
  options.server.on("upgrade", upgrade);
  options.server.once("close", () => options.server.off("upgrade", upgrade));
  return {
    close() {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      for (const socket of authenticating) socket.destroy();
      for (const socket of [...sockets.clients, ...hooks.clients])
        socket.terminate();
      sockets.close();
      hooks.close();
    },
  };
}
