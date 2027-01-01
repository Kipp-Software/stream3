import { randomUUID } from "node:crypto";
import type WebSocket from "ws";
import type { PluginRelayCommand } from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

/** Owns bounded, cancellable requests on the host's authenticated relay socket. */
export class PluginRelayRequests<Command = PluginRelayCommand> {
  private pending = new Map<
    string,
    {
      socket: WebSocket;
      finish: (error: Error | null, value?: unknown) => void;
    }
  >();
  constructor(
    private readonly socket: () => WebSocket | undefined,
    private readonly channel = "plugin-inbox",
  ) {}

  request(command: Command, signal: AbortSignal): Promise<unknown> {
    const socket = this.socket();
    if (socket?.readyState !== 1)
      return Promise.reject(
        new RequestError(
          "The gateway is disconnected. Reconnect to review queued events.",
          503,
        ),
      );
    if (this.pending.size >= 8)
      return Promise.reject(
        new RequestError("Too many queue requests. Try again shortly.", 429),
      );
    if (signal.aborted)
      return Promise.reject(new RequestError("Queue request cancelled", 499));
    return new Promise((resolve, reject) => {
      const requestId = randomUUID();
      const finish = (error: Error | null, value?: unknown) => {
        if (!this.pending.delete(requestId)) return;
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        if (error) reject(error);
        else resolve(value);
      };
      const abort = () =>
        finish(new RequestError("Queue request cancelled", 499));
      const timer = setTimeout(
        () =>
          finish(
            new RequestError(
              "Gateway queue request timed out. Refresh before trying again.",
              504,
            ),
          ),
        10000,
      );
      this.pending.set(requestId, { socket, finish });
      signal.addEventListener("abort", abort, { once: true });
      try {
        if (socket.bufferedAmount > 256 * 1024)
          throw new RequestError(
            "Gateway connection is busy. Try again shortly.",
            503,
          );
        socket.send(
          JSON.stringify({ type: this.channel, requestId, ...command }),
        );
      } catch (error) {
        finish(
          error instanceof Error
            ? error
            : new Error("Could not send queue request"),
        );
      }
    });
  }

  receive(
    socket: WebSocket,
    message: {
      requestId?: unknown;
      error?: unknown;
      status?: unknown;
      result?: unknown;
    },
  ) {
    if (typeof message.requestId !== "string") return;
    const request = this.pending.get(message.requestId);
    if (!request || request.socket !== socket) return;
    request.finish(
      typeof message.error === "string"
        ? new RequestError(
            message.error.slice(0, 1000),
            typeof message.status === "number" &&
              Number.isInteger(message.status) &&
              message.status >= 400 &&
              message.status <= 599
              ? message.status
              : 502,
          )
        : null,
      message.result,
    );
  }

  disconnect(socket: WebSocket) {
    for (const request of this.pending.values())
      if (request.socket === socket)
        request.finish(
          new RequestError(
            "Gateway disconnected. Refresh the queue before retrying.",
            503,
          ),
        );
  }
}
