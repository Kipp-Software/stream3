import * as Schema from "effect/Schema";
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { RequestError } from "@stream3/workflows/errors";
import {
  controlLimits,
  FrameSchema,
  type ControlFrame,
} from "./control-protocol.ts";

/** One owner retains admission across socket replacement until handlers settle. */
export function controlAdmission() {
  let active = 0;
  return {
    acquire() {
      if (active >= controlLimits.requests) return undefined;
      active++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active--;
      };
    },
  };
}

/** Private, bounded, bidirectional RPC. Cancellation never retries an admitted command.
 * A missing acknowledgement means unknown outcome; durable command IDs resolve retries. */
export function controlPeer(
  socket: WebSocket,
  handle: (
    method: string,
    payload: unknown,
    signal: AbortSignal,
    acknowledge: (value: unknown) => Promise<void>,
  ) => Promise<unknown>,
  admission = controlAdmission(),
) {
  const pending = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (error: unknown) => void }
  >();
  const incoming = new Map<string, AbortController>();
  const unavailable = () =>
    new RequestError(
      "Broadcast control disconnected. The command outcome is unknown; reconnect and inspect the session before retrying.",
      503,
    );
  const send = (frame: ControlFrame, onSent?: (error?: Error) => void) => {
    const text = JSON.stringify(frame);
    if (Buffer.byteLength(text) > controlLimits.frameBytes)
      throw new RequestError("Broadcast control message is too large", 413);
    if (
      socket.readyState !== WebSocket.OPEN ||
      socket.bufferedAmount + Buffer.byteLength(text) >
        controlLimits.bufferBytes
    ) {
      socket.terminate();
      throw unavailable();
    }
    socket.send(text, onSent);
  };
  const reply = (frame: ControlFrame) => {
    try {
      send(frame);
    } catch {
      socket.terminate();
    }
  };
  socket.on("message", (raw) => {
    let frame: ControlFrame;
    try {
      frame = Schema.decodeUnknownSync(FrameSchema)(
        JSON.parse(
          new TextDecoder().decode(
            Array.isArray(raw) ? Buffer.concat(raw) : raw,
          ),
        ),
      );
    } catch {
      socket.close(1008, "Invalid control message");
      return;
    }
    switch (frame.type) {
      case "success":
        pending.get(frame.id)?.resolve(frame.value);
        return;
      case "failure":
        pending
          .get(frame.id)
          ?.reject(new RequestError(frame.message, frame.status));
        return;
      case "cancel":
        incoming.get(frame.id)?.abort();
        return;
      case "request": {
        if (incoming.has(frame.id)) {
          socket.close(1008, "Duplicate control request");
          return;
        }
        const release = admission.acquire();
        if (!release) {
          reply({
            type: "failure",
            id: frame.id,
            message: "Broadcast control is busy. Command was not admitted.",
            status: 503,
          });
          return;
        }
        const controller = new AbortController();
        incoming.set(frame.id, controller);
        // A terminal handler must flush its response before releasing the socket.
        // Once it takes over the reply, an ambiguous write cannot be retried.
        let replied = false;
        const acknowledge = (value: unknown) =>
          new Promise<void>((resolve, reject) => {
            if (replied) throw new Error("Control response already sent");
            replied = true;
            send({ type: "success", id: frame.id, value }, (error) =>
              error ? reject(error) : resolve(),
            );
          });
        void Promise.resolve()
          .then(() =>
            handle(frame.method, frame.payload, controller.signal, acknowledge),
          )
          .then(
            (value) => {
              if (!replied) reply({ type: "success", id: frame.id, value });
            },
            (error) => {
              if (replied) {
                socket.terminate();
                return;
              }
              reply({
                type: "failure",
                id: frame.id,
                message:
                  error instanceof RequestError
                    ? error.message
                    : "Broadcast control operation failed",
                status: error instanceof RequestError ? error.status : 500,
              });
            },
          )
          .finally(() => {
            incoming.delete(frame.id);
            release();
          });
      }
    }
  });
  socket.on("error", () => {});
  socket.on("close", () => {
    for (const item of pending.values()) item.reject(unavailable());
    for (const controller of incoming.values()) controller.abort();
  });
  return {
    async request(
      method: string,
      payload: unknown = null,
      signal?: AbortSignal,
    ): Promise<unknown> {
      if (pending.size >= controlLimits.requests)
        throw new RequestError(
          "Broadcast control is busy. Command was not admitted.",
          503,
        );
      signal?.throwIfAborted();
      const id = randomUUID();
      let cancel = () => {};
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await new Promise((resolve, reject) => {
          pending.set(id, { resolve, reject });
          cancel = () => {
            reply({ type: "cancel", id });
            reject(unavailable());
          };
          signal?.addEventListener("abort", cancel, { once: true });
          timer = setTimeout(cancel, controlLimits.timeoutMs);
          send({ type: "request", id, method, payload });
        });
      } finally {
        pending.delete(id);
        if (timer) clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
      }
    },
    close: () => socket.terminate(),
  };
}
export type ControlPeer = ReturnType<typeof controlPeer>;
