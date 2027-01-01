import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import {
  AutomationRuntimeFieldsSchema,
  connectorCatalog,
  connectorProvider,
  type AutomationInput,
  type StudioApp,
} from "@stream3/contracts";
import { providerEndpoint } from "@stream3/providers/testing-transport";
import { external, workflow, type Workflow } from "@stream3/workflows";
import { OperationError, RequestError } from "@stream3/workflows/errors";
import type { PluginWebhookVault } from "../plugins/vault.ts";
import type {
  ConnectorExecute,
  ConnectorTransport,
} from "./connector-session.ts";
import { object } from "./connector-values.ts";
import { avatarClient } from "./vtube.ts";
import { meldClient } from "./meld.ts";
import { speakerClient } from "./speech-apps.ts";
import { voicemodClient } from "./voicemod.ts";

import type {
  Packet,
  Channel,
  LocalOperation,
  StudioClient,
} from "./studio-channel.ts";
const endpoints = {
  vtube: "ws://127.0.0.1:8001/",
  meld: "ws://127.0.0.1:13376/",
  voicemod: "ws://127.0.0.1:59129/v1",
  speakerbot: "ws://127.0.0.1:7680/",
};
export function studioSession(
  options: ConnectorTransport & {
    provider: StudioApp;
    token: string;
    vault: PluginWebhookVault;
    accept: (
      inputs: readonly AutomationInput[],
      at: number,
    ) => Workflow<unknown>;
    ready: (execute: ConnectorExecute) => Workflow<unknown>;
  },
) {
  return Effect.scoped(
    Effect.gen(function* () {
      const { provider } = options;
      const inbox = yield* Queue.dropping<
        { input: AutomationInput; at: number },
        RequestError
      >(128);
      const open = yield* Deferred.make<void, RequestError>();
      const socket = yield* Effect.try({
        try: () =>
          options.dial?.(endpoints[provider], []) ??
          new WebSocket(providerEndpoint(endpoints[provider], provider), {
            handshakeTimeout: 10000,
            maxPayload: 1024 * 1024,
            followRedirects: false,
          }),
        catch: () => new RequestError("Could not open local connection.", 503),
      });
      const lifetime = new AbortController();
      let closed = false,
        alive = true,
        busy = false,
        wrote = false;
      let pending:
        | {
            matches: (packet: Packet) => boolean;
            resolve: (packet: Packet) => void;
            reject: (err: RequestError) => void;
          }
        | undefined;
      const stop = (
        error = new RequestError(
          "Local connection lost. Check for missed events.",
          503,
        ),
      ) => {
        if (closed) return;
        closed = true;
        lifetime.abort(error);
        pending?.reject(error);
        pending = undefined;
        Deferred.doneUnsafe(open, Effect.fail(error));
        Queue.failCauseUnsafe(inbox, Cause.fail(error));
      };
      const heartbeat = setInterval(() => {
        if (closed || socket.readyState !== WebSocket.OPEN) return;
        if (!alive) return stop();
        alive = false;
        try {
          socket.ping();
        } catch {
          stop();
        }
      }, 25000);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          stop();
          clearInterval(heartbeat);
          socket.removeAllListeners();
          socket.on("error", () => {});
          socket.terminate();
        }),
      );
      function send(packet: Packet, flushed?: () => void) {
        if (closed || socket.readyState !== WebSocket.OPEN)
          throw new RequestError("Local connection changed.", 409);
        socket.send(JSON.stringify(packet), (error) => {
          if (error) stop();
          else flushed?.();
        });
      }
      const channel: Channel = {
        send,
        submit: (body) =>
          new Promise<void>((resolve) => {
            send(body, resolve);
            wrote = true;
          }),
        exchange: (body, matches, write = false) =>
          new Promise((resolve, reject) => {
            if (pending || closed)
              throw new RequestError("Local connection unavailable.", 409);
            pending = { matches, resolve, reject };
            try {
              send(body);
              wrote ||= write;
            } catch {
              stop();
            }
          }),
        emit: (event, fields) => {
          if (
            !Queue.offerUnsafe(inbox, {
              at: Date.now(),
              input: {
                type: "event",
                source: provider,
                event,
                id: provider + ":" + randomUUID(),
                userId: "",
                fields: { connection_id: provider, ...fields },
              },
            })
          )
            stop(
              new RequestError(
                "Local event buffer full. Check for missed events.",
                503,
              ),
            );
        },
      };
      const client: StudioClient =
        provider === "vtube"
          ? avatarClient(channel, options.vault)
          : provider === "meld"
            ? meldClient(channel)
            : provider === "voicemod"
              ? voicemodClient(channel, options.token)
              : speakerClient(channel);
      socket.on("open", () => Deferred.doneUnsafe(open, Effect.void));
      socket.on("close", () => stop());
      socket.on("error", () => stop());
      socket.on("pong", () => {
        alive = true;
      });
      socket.on("message", (data) => {
        if (closed) return;
        try {
          const packet = object(
            JSON.parse(
              (Array.isArray(data)
                ? Buffer.concat(data)
                : Buffer.isBuffer(data)
                  ? data
                  : Buffer.from(data)
              ).toString(),
            ),
          );
          client.receive(packet);
          if (pending?.matches(packet)) {
            const reply = pending;
            pending = undefined;
            reply.resolve(packet);
          }
        } catch {
          stop(
            new RequestError(
              "Malformed local event. Check for missed events.",
              502,
            ),
          );
        }
      });
      // Retire an interrupted session. An uncorrelated late response must never
      // resolve a later request, even when the next operation has the same type.
      async function bounded<T>(
        signal: AbortSignal,
        ms: number,
        run: () => Promise<T>,
      ) {
        const timeout = () =>
          stop(new RequestError("Local application request interrupted.", 504));
        const timer = setTimeout(timeout, ms);
        signal.addEventListener("abort", timeout, { once: true });
        let cancel!: () => void;
        const interrupted = new Promise<never>((_, reject) => {
          cancel = () => reject(lifetime.signal.reason);
        });
        lifetime.signal.addEventListener("abort", cancel, { once: true });
        try {
          signal.throwIfAborted();
          lifetime.signal.throwIfAborted();
          return await Promise.race([run(), interrupted]);
        } finally {
          clearTimeout(timer);
          signal.removeEventListener("abort", timeout);
          lifetime.signal.removeEventListener("abort", cancel);
        }
      }
      yield* Deferred.await(open);
      yield* external((signal) =>
        bounded(signal, provider === "vtube" ? 65000 : 12000, client.start),
      );
      const execute: ConnectorExecute = (op) =>
        external(async (signal) => {
          if (busy || closed || connectorProvider(op.type) !== provider)
            throw new OperationError(
              "failure",
              "Local connection changed or busy.",
            );
          busy = true;
          wrote = false;
          try {
            const result = await bounded(signal, 12000, () =>
              client.execute(op as LocalOperation),
            );
            if (
              !Schema.is(connectorCatalog[op.type].output)(result) ||
              !Schema.is(AutomationRuntimeFieldsSchema)(result)
            )
              throw new RequestError("Invalid local response.", 502);
            return result;
          } catch (error) {
            if (error instanceof RequestError && error.status === 401) {
              stop(error);
              throw new OperationError("failure", error.message);
            }
            if (error instanceof OperationError) throw error;
            if (wrote)
              throw new OperationError(
                "unknown",
                "Local command sent without confirmation. Check the application before retrying.",
              );
            throw new OperationError(
              "failure",
              error instanceof RequestError
                ? error.message
                : "Could not read local application state.",
            );
          } finally {
            busy = false;
          }
        });
      if (!closed) yield* options.ready(execute);
      while (true) {
        const { input, at } = yield* Queue.take(inbox);
        yield* options.accept([input], at);
      }
    }),
  ).pipe(workflow);
}
