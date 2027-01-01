import { providerEndpoint } from "@stream3/providers/testing-transport";
import WebSocket from "ws";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Cause from "effect/Cause";
import { randomUUID } from "node:crypto";
import {
  type IntegrationConnection,
  type PlatformEvent,
} from "@stream3/contracts";

import { normalizeIntegrationEvents } from "./providers.ts";
import { RequestError } from "@stream3/workflows/errors";
import { workflow, type Workflow } from "@stream3/workflows";

export function integrationSocket(options: {
  provider: "streamelements" | "streamlabs";
  accountId: string;
  token: string;
  ingest: (event: PlatformEvent) => Workflow<unknown>;
  health: (
    status: IntegrationConnection["status"],
    error: string | null,
  ) => Workflow<unknown>;
  socket?: (url: string) => WebSocket;
}) {
  return Effect.scoped(
    Effect.gen(function* () {
      const inbox = yield* Queue.dropping<string, RequestError>(128);
      const url =
        options.provider === "streamelements"
          ? "wss://astro.streamelements.com"
          : `wss://sockets.streamlabs.com/socket.io/?EIO=3&transport=websocket&token=${encodeURIComponent(options.token)}`;
      const socket = (
        options.socket ??
        ((address) =>
          new WebSocket(providerEndpoint(address), {
            maxPayload: 65536,
            handshakeTimeout: 15000,
          }))
      )(url);
      let ended = false;
      let ready = false;
      let subscribeNonce: string | null = null;
      let canonicalRoom = options.accountId;
      const authenticated = Symbol("authenticated");
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      let timeout: ReturnType<typeof setTimeout>;
      let pingTimeout = 20000;
      const fail = (message: string) => {
        if (ended) return;
        ended = true;
        socket.pause();
        // Closing the queue drains admitted frames in order, then propagates
        // the terminal error to the same fiber that owns the connection.
        Queue.failCauseUnsafe(inbox, Cause.fail(new RequestError(message)));
      };
      const arm = (milliseconds: number) => {
        clearTimeout(timeout);
        timeout = setTimeout(
          () =>
            fail(
              "Integration heartbeat expired; deliveries may have been missed.",
            ),
          milliseconds,
        );
      };
      arm(20000);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          ended = true;
          clearTimeout(timeout);
          clearInterval(heartbeat);
          socket.removeAllListeners();
          socket.on("error", () => {});
          socket.terminate();
        }),
      );
      socket.on("error", () =>
        fail("Integration socket failed; deliveries may have been missed."),
      );
      socket.on("close", () =>
        fail("Integration disconnected; deliveries may have been missed."),
      );
      socket.on("pong", () => arm(60000));
      socket.on("message", (data) => {
        if (ended) return;
        const buffer = Array.isArray(data)
          ? Buffer.concat(data)
          : Buffer.isBuffer(data)
            ? data
            : Buffer.from(data);
        if (
          buffer.byteLength > 65536 ||
          !Queue.offerUnsafe(inbox, buffer.toString())
        ) {
          fail(
            "Integration intake exceeded its bound. Some deliveries may have been missed; inspect the provider dashboard.",
          );
          return;
        }
        if (Queue.sizeUnsafe(inbox) >= 64) socket.pause();
      });
      const handle = Effect.fnUntraced(function* (frame: string) {
        if (!ended && Queue.sizeUnsafe(inbox) < 32) socket.resume();
        const payload = yield* Effect.try({
          try: () => {
            if (options.provider === "streamlabs") {
              if (frame.startsWith("0")) {
                const handshake = JSON.parse(frame.slice(1));
                const interval = Number(handshake.pingInterval);
                pingTimeout = Math.min(
                  120000,
                  Math.max(1000, Number(handshake.pingTimeout) || 20000),
                );
                if (
                  !Number.isFinite(interval) ||
                  interval < 1000 ||
                  interval > 120000
                )
                  throw new Error("Invalid heartbeat");
                clearInterval(heartbeat);
                heartbeat = setInterval(() => {
                  if (socket.readyState === WebSocket.OPEN) {
                    socket.send("2");
                    arm(pingTimeout);
                  }
                }, interval);
                arm(interval + pingTimeout);
                return null;
              }
              if (frame === "40") {
                return authenticated;
              }
              if (frame === "3") {
                arm(180000);
                return null;
              }
              if (frame === "41")
                throw new RequestError(
                  "Integration namespace disconnected",
                  502,
                );
              if (frame.startsWith("44"))
                throw new Error("Integration authentication rejected");
              if (!frame.startsWith("42")) return null;
              const packet = JSON.parse(frame.slice(2));
              return Array.isArray(packet) && packet[0] === "event"
                ? packet[1]
                : null;
            }
            const message = JSON.parse(frame);
            if (message.type === "welcome") {
              if (subscribeNonce) throw new Error("Duplicate welcome");
              subscribeNonce = randomUUID();
              socket.send(
                JSON.stringify({
                  type: "subscribe",
                  nonce: subscribeNonce,
                  data: {
                    topic: "channel.tips",
                    room: options.accountId,
                    token: options.token,
                    token_type: "jwt",
                  },
                }),
              );
              clearInterval(heartbeat);
              heartbeat = setInterval(() => {
                if (socket.readyState === WebSocket.OPEN) socket.ping();
              }, 25000);
              arm(60000);
              return null;
            }
            if (message.type === "response") {
              if (message.error === "rate_limit_exceeded")
                throw new RequestError(
                  "Integration subscription rate limited",
                  429,
                );
              if (!subscribeNonce || message.nonce !== subscribeNonce)
                return null;
              if (message.error)
                throw new RequestError(
                  "Integration subscription rejected",
                  message.error === "err_unauthorized" ? 401 : 502,
                );
              if (
                message.data?.topic !== "channel.tips" ||
                typeof message.data?.room !== "string" ||
                !message.data.room ||
                message.data.room.length > 200
              )
                throw new Error("Invalid subscription acknowledgement");
              if (ready && canonicalRoom !== message.data.room)
                throw new Error("Subscription room changed");
              canonicalRoom = message.data.room;
              return authenticated;
            }
            if (message.type === "reconnect")
              throw new Error("Integration requested reconnect");
            return message.type === "message" &&
              message.topic === "channel.tips"
              ? message
              : null;
          },
          catch: (error) =>
            error instanceof RequestError
              ? error
              : new RequestError(
                  "Integration rejected a protocol message. Check credentials and channel identity.",
                  error instanceof Error &&
                    error.message.includes("authentication")
                    ? 401
                    : 502,
                ),
        });
        if (payload === authenticated) {
          if (!ready) {
            yield* options.health("connected", null);
            ready = true;
          }
        } else if (payload) {
          if (!ready)
            return yield* Effect.fail(
              new RequestError(
                "Integration event arrived before authenticated readiness",
                502,
              ),
            );
          const events = yield* Effect.try({
            try: () =>
              normalizeIntegrationEvents(
                options.provider,
                payload,
                canonicalRoom,
              ),
            catch: () =>
              new RequestError(
                "Integration event was invalid. Inspect the provider dashboard.",
              ),
          });
          for (const event of events) yield* options.ingest(event);
        }
      });
      yield* Effect.forever(
        Queue.take(inbox).pipe(
          Effect.flatMap((frame) =>
            handle(frame).pipe(
              Effect.mapError(
                (error) =>
                  new RequestError(
                    error.message + " Some deliveries may have been missed.",
                    error instanceof RequestError ? error.status : 502,
                  ),
              ),
            ),
          ),
        ),
      ).pipe(
        Effect.catchDefect(() =>
          Effect.fail(
            new RequestError(
              "Integration event handling failed unexpectedly. Some deliveries may have been missed.",
              502,
            ),
          ),
        ),
      );
    }),
  ).pipe(workflow);
}
