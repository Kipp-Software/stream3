import * as Effect from "effect/Effect";
import * as Deferred from "effect/Deferred";
import * as Queue from "effect/Queue";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import WebSocket from "ws";
import {
  providerEndpoint,
  providerFetch,
} from "@stream3/providers/testing-transport";
import {
  AutomationRuntimeFieldsSchema,
  connectorCatalog,
  type AutomationInput,
  type AutomationRuntimeFields,
  type ConnectorOperation,
} from "@stream3/contracts";
import { external, workflow, type Workflow } from "@stream3/workflows";
import { OperationError, RequestError } from "@stream3/workflows/errors";
import { RenewalDue } from "./joystick-authorization.ts";
import { desktopClient, isDesktop } from "./streamlabs-desktop.ts";
import {
  type TipCounter,
  isTipCounter,
  isJoystick,
  joystickEvent,
  joystickOperation,
  gateway,
} from "./joysticktv.ts";
import { object } from "./connector-values.ts";

export type ConnectorExecute = (
  operation: ConnectorOperation,
) => Workflow<AutomationRuntimeFields>;
export type ConnectorTransport = {
  dial?: (url: string, protocols: string[]) => WebSocket;
  request?: typeof fetch;
};
type Session = ConnectorTransport & {
  provider: "joysticktv" | "streamlabs-desktop";
  token: string;
  renewAt?: number;
  counter: (
    op: TipCounter,
    current: () => boolean,
  ) => Workflow<AutomationRuntimeFields>;
  accountId: string;
  accept: (
    inputs: readonly AutomationInput[],
    observedAt: number,
  ) => Workflow<unknown>;
  ready: (execute: ConnectorExecute) => Workflow<unknown>;
};
export function connectorSession(options: Session) {
  return Effect.scoped(
    Effect.gen(function* () {
      const { provider, token, accountId, request = providerFetch } = options;
      const joystick = provider === "joysticktv";
      const lifetime = new AbortController();
      yield* Effect.addFinalizer(() => Effect.sync(() => lifetime.abort()));
      if (joystick)
        yield* external((signal) =>
          joystickOperation(
            { type: "joystick-identity", channelId: accountId },
            accountId,
            token,
            AbortSignal.any([signal, AbortSignal.timeout(12000)]),
            request,
          ),
        );
      const inbox = yield* Queue.dropping<
        { input: AutomationInput; at: number },
        RequestError
      >(128);
      const url = joystick
        ? "wss://api.joystick.tv/cable?token=" + encodeURIComponent(token)
        : "ws://127.0.0.1:59650/api/websocket";
      const dial =
        options.dial ??
        ((address, protocols) =>
          new WebSocket(
            providerEndpoint(address, joystick ? undefined : provider),
            protocols,
            {
              maxPayload: 512 * 1024,
              handshakeTimeout: 12000,
              followRedirects: false,
            },
          ));
      const socket = yield* Effect.try({
        try: () => dial(url, joystick ? ["actioncable-v1-json"] : []),
        catch: () =>
          new RequestError("Could not open the integration connection.", 503),
      });
      const start = yield* Deferred.make<void, RequestError>();
      let confirmed = false;
      let busy = false;
      let live = true;
      const fail = (
        error = new RequestError(
          "Integration disconnected. Some events may have been missed.",
          503,
        ),
      ) => {
        if (lifetime.signal.aborted) return;
        lifetime.abort();
        Deferred.doneUnsafe(start, Effect.fail(error));
        Queue.failCauseUnsafe(inbox, Cause.fail(error));
      };
      const timer = setTimeout(
        () => fail(new RequestError("Integration handshake timed out.", 504)),
        20000,
      );
      const renewal =
        options.renewAt === undefined
          ? undefined
          : setTimeout(
              () => fail(new RenewalDue()),
              Math.max(0, options.renewAt - Date.now()),
            );
      const heartbeat = setInterval(() => {
        if (!confirmed || lifetime.signal.aborted) return;
        if (!live) return fail();
        live = false;
        try {
          socket.ping();
        } catch {
          fail();
        }
      }, 25000);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          lifetime.abort();
          clearInterval(heartbeat);
          clearTimeout(timer);
          clearTimeout(renewal);
          socket.removeAllListeners();
          socket.on("error", () => {});
          socket.terminate();
        }),
      );
      const send = (message: unknown) => {
        if (lifetime.signal.aborted || socket.readyState !== WebSocket.OPEN)
          throw new RequestError("Integration disconnected.", 409);
        socket.send(JSON.stringify(message), (error) => {
          if (error) fail();
        });
      };
      const emit = (input: AutomationInput) => {
        if (!Queue.offerUnsafe(inbox, { input, at: Date.now() }))
          fail(
            new RequestError(
              "Integration event buffer full. Check the channel for missed events.",
              503,
            ),
          );
      };
      const desktop = desktopClient(send, emit);
      const authError = () =>
        new RequestError(
          "Check the JoystickTV access token and event scopes.",
          401,
        );
      socket.on("error", () => fail());
      socket.on("close", (code) =>
        fail(joystick && code === 4401 ? authError() : undefined),
      );
      socket.on("pong", () => {
        live = true;
      });
      socket.on("open", () => {
        if (joystick) {
          try {
            send({ command: "subscribe", identifier: gateway });
          } catch {
            fail();
          }
        } else
          void desktop.start(token, lifetime.signal).then(
            () => Deferred.doneUnsafe(start, Effect.void),
            (error) => fail(error instanceof RequestError ? error : undefined),
          );
      });
      socket.on("message", (data) => {
        if (lifetime.signal.aborted) return;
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
          live = true;
          if (!joystick) return desktop.receive(packet);
          if (
            packet.error ||
            (packet.message &&
              typeof packet.message === "object" &&
              "error" in packet.message)
          )
            return fail(
              new RequestError(
                "JoystickTV rejected a gateway action. Check the target and bot scopes.",
                403,
              ),
            );
          if (
            packet.type === "disconnect" ||
            packet.type === "reject_subscription"
          )
            return fail(
              packet.type === "reject_subscription" ||
                packet.reconnect === false
                ? authError()
                : undefined,
            );
          if (packet.identifier !== undefined && packet.identifier !== gateway)
            return;
          if (
            packet.type === "confirm_subscription" &&
            packet.identifier === gateway
          ) {
            confirmed = true;
            Deferred.doneUnsafe(start, Effect.void);
          } else if (confirmed && !packet.type && packet.message) {
            const input = joystickEvent(packet.message, accountId);
            if (input) emit(input);
          }
        } catch {
          fail(
            new RequestError(
              "Invalid integration event. Check the channel for missed events.",
              502,
            ),
          );
        }
      });
      yield* Deferred.await(start);
      clearTimeout(timer);
      confirmed = true;
      const unmute = (username: string, signal: AbortSignal) =>
        new Promise<void>((resolve, reject) => {
          const aborted = () =>
            reject(
              new OperationError(
                "unknown",
                "Could not confirm JoystickTV unmute submission.",
              ),
            );
          if (signal.aborted) return aborted();
          signal.addEventListener("abort", aborted, { once: true });
          try {
            socket.send(
              JSON.stringify({
                command: "message",
                identifier: gateway,
                data: JSON.stringify({
                  action: "unmute_user",
                  username,
                  channel_id: accountId,
                }),
              }),
              (error) => {
                signal.removeEventListener("abort", aborted);
                if (error) aborted();
                else resolve();
              },
            );
          } catch {
            signal.removeEventListener("abort", aborted);
            aborted();
          }
        });
      const execute: ConnectorExecute = (op) => {
        if (isTipCounter(op))
          return options.counter(
            op,
            () =>
              joystick &&
              !lifetime.signal.aborted &&
              op.channelId === accountId,
          );
        return external(async (signal) => {
          const targetsChannel = "channelId" in op;
          if (lifetime.signal.aborted || joystick !== targetsChannel)
            throw new OperationError(
              "failure",
              "Integration connection changed.",
            );
          if (busy)
            throw new OperationError(
              "failure",
              "Another operation is in progress on this connection.",
            );
          busy = true;
          try {
            const abort = AbortSignal.any([
              signal,
              lifetime.signal,
              AbortSignal.timeout(15000),
            ]);
            if (!isJoystick(op) && !isDesktop(op))
              throw new RequestError("Wrong connection.", 409);
            const result = isJoystick(op)
              ? await joystickOperation(
                  op,
                  accountId,
                  token,
                  abort,
                  request,
                  unmute,
                )
              : await desktop.execute(op, abort);
            if (
              !Schema.is(connectorCatalog[op.type].output)(result) ||
              !Schema.is(AutomationRuntimeFieldsSchema)(result)
            )
              throw new RequestError(
                "Invalid response from the integration.",
                502,
              );
            return result;
          } catch (error) {
            if (error instanceof RequestError) {
              if (error.status === 401) fail(error);
              throw error instanceof OperationError
                ? error
                : new OperationError("failure", error.message);
            }
            throw new RequestError("Integration request failed.", 502);
          } finally {
            busy = false;
          }
        });
      };
      if (!lifetime.signal.aborted) yield* options.ready(execute);
      while (true) {
        const { input, at } = yield* Queue.take(inbox);
        yield* options
          .accept([input], at)
          .pipe(
            Effect.mapError(
              () =>
                new RequestError(
                  "Event admission failed. Check the channel for missed events.",
                  503,
                ),
            ),
          );
      }
    }),
  ).pipe(workflow);
}
