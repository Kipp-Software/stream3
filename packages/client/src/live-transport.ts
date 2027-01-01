import * as Schema from "effect/Schema";
import {
  LiveReadPathSchema,
  isMonitorRead,
  LiveServerFrameSchema,
  ProtocolVersion,
  liveTransportLimits as limits,
  type LiveClientFrame,
  type LiveReadPath,
  type RendererReport,
} from "@stream3/contracts";
import { ApiError } from "./index";

const peers = new Map<string, ReturnType<typeof createLivePeer>>();

export function localLiveRead(url: string, path: string): path is LiveReadPath {
  // The Studio service forwards program frames and meters to its local
  // Live owner. Reuse the bounded peer for both legs of those reads.
  if (
    typeof WebSocket === "undefined" ||
    (typeof document === "undefined" && !isMonitorRead(path))
  )
    return false;
  const parsed = new URL(url);
  return (
    ["localhost", "127.0.0.1"].includes(parsed.hostname) &&
    Schema.is(LiveReadPathSchema)(path)
  );
}

/** The last consumer releases the socket. Pending reads are never replayed;
 * projection/feed owners decide how to reconnect from their committed cursor. */
export function createLivePeer(
  url: string,
  token: string,
  idle: () => void = () => {},
) {
  const endpoint = new URL(url);
  endpoint.pathname = `${endpoint.pathname.replace(/\/$/, "")}/api/live`;
  endpoint.search = "";
  endpoint.hash = "";
  endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(endpoint);
  let nextId = 0;
  let closed = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  type Pending = {
    frame: LiveClientFrame;
    value: (value: unknown) => void;
    error: (error: Error) => void;
    chat: boolean;
  };
  const pending = new Map<number, Pending>();
  const end = (error: Error) => {
    if (closed) return;
    closed = true;
    clearTimeout(idleTimer);
    clearTimeout(connectTimer);
    socket.close();
    for (const entry of pending.values()) entry.error(error);
    pending.clear();
    idle();
  };
  const connectTimer = setTimeout(
    () => end(new Error("Live connection timed out")),
    10000,
  );
  idleTimer = setTimeout(
    () => end(new Error("Live connection released")),
    1000,
  );
  const send = (frame: LiveClientFrame) => {
    if (socket.readyState !== WebSocket.OPEN) return;
    const json = JSON.stringify(frame);
    if (
      new TextEncoder().encode(json).length > limits.incomingBytes ||
      socket.bufferedAmount > limits.incomingBytes * limits.perConnection
    ) {
      end(new Error("Live request capacity reached"));
      return;
    }
    socket.send(json);
  };
  const remove = (id: number, cancel: boolean) => {
    if (!pending.delete(id)) return;
    if (cancel && !closed) send({ type: "cancel", id });
    if (!pending.size && !closed)
      idleTimer = setTimeout(
        () => end(new Error("Live connection released")),
        1000,
      );
  };
  socket.addEventListener("open", () => {
    clearTimeout(connectTimer);
    if (closed) {
      socket.close();
      return;
    }
    for (const entry of pending.values()) send(entry.frame);
  });
  socket.addEventListener("message", (event) => {
    try {
      if (
        typeof event.data !== "string" ||
        // One UTF-16 code unit can require at most three UTF-8 bytes.
        (event.data.length * 3 > limits.responseBytes &&
          new TextEncoder().encode(event.data).length > limits.responseBytes)
      )
        throw new Error("Invalid live response");
      const frame = Schema.decodeUnknownSync(LiveServerFrameSchema)(
        JSON.parse(event.data),
      );
      const entry = pending.get(frame.id);
      if (!entry) return;
      if (frame.type === "error")
        entry.error(new ApiError(frame.error, frame.status, frame.code));
      else if ((frame.type === "chat") === entry.chat) entry.value(frame.value);
      else throw new Error("Unexpected live response");
    } catch {
      end(new Error("Invalid live response"));
    }
  });
  socket.addEventListener("close", () =>
    end(new Error("Live connection closed")),
  );
  socket.addEventListener("error", () =>
    end(new Error("Live connection failed")),
  );
  const register = (id: number, entry: Pending) => {
    if (closed || pending.size >= limits.perConnection) {
      entry.error(new Error("Live connection capacity reached"));
      return;
    }
    clearTimeout(idleTimer);
    pending.set(id, entry);
    send(entry.frame);
  };
  const request = (
    frame: (id: number) => LiveClientFrame,
    signal?: AbortSignal,
  ) => {
    return new Promise<unknown>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      const id = nextId++;
      const finish = () => {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", abort);
      };
      const error = (value: Error) => {
        finish();
        remove(id, true);
        reject(value);
      };
      const abort = () => error(new DOMException("Aborted", "AbortError"));
      const timeout = setTimeout(
        () => error(new Error("Live read timed out")),
        15000,
      );
      signal?.addEventListener("abort", abort, { once: true });
      register(id, {
        chat: false,
        frame: frame(id),
        value: (value) => {
          finish();
          remove(id, false);
          resolve(value);
        },
        error,
      });
    });
  };
  return {
    read(path: LiveReadPath, input: unknown, signal?: AbortSignal) {
      return request(
        (id) => ({
          type: "read",
          id,
          token,
          protocol: ProtocolVersion,
          path,
          input,
        }),
        signal,
      );
    },
    health(report: RendererReport, signal?: AbortSignal) {
      return request(
        (id) => ({
          type: "health",
          id,
          token,
          protocol: ProtocolVersion,
          report,
        }),
        signal,
      );
    },
    chat(
      query: string,
      value: (value: unknown) => void,
      failed: (error: Error) => void,
    ) {
      const id = nextId++;
      register(id, {
        chat: true,
        frame: { type: "chat", id, token, protocol: ProtocolVersion, query },
        value,
        error: (error) => {
          remove(id, true);
          failed(error);
        },
      });
      return () => remove(id, true);
    },
    close: () => end(new Error("Live connection closed")),
  };
}
export function livePeer(url: string, token: string) {
  const endpoint = new URL(url);
  const base = endpoint.origin + endpoint.pathname.replace(/\/$/, "");
  const key = JSON.stringify([base, token]);
  let peer = peers.get(key);
  if (!peer) {
    if (peers.size >= 128) throw new Error("Too many live connections");
    peer = createLivePeer(base, token, () => peers.delete(key));
    peers.set(key, peer);
  }
  return peer;
}
