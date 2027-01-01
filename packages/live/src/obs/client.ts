import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { Socket } from "node:net";
import {
  obsProtocolEventNames,
  type EngineEvents,
  type EngineRequests,
  type EngineResults,
} from "@stream3/contracts";
import {
  encodeFrame,
  enginePath,
  engineProof,
  engineProtocol,
  FrameReader,
  isEngineToken,
  isPacket,
  matchesEngineProof,
  writeLimit,
  type Packet,
} from "../engine/transport.ts";
export { EngineAddressSchema } from "../engine/transport.ts";

const knownEvents = new Set<string>(obsProtocolEventNames);
const disconnected =
  "The production engine disconnected. Reconnect before retrying.";
const stopped =
  "The production engine stopped responding. Check the production engine before retrying. The command may have completed.";
export type ObsClientEvents = {
  [E in keyof EngineEvents]: [EngineEvents[E]];
} & {
  ConnectionClosed: [];
  ConnectionError: [];
};
type Pending = {
  resolve: (data: unknown) => void;
  reject: (failure: Error) => void;
  timer: NodeJS.Timeout;
};
type Session = {
  socket: Socket;
  pending: Map<number, Pending>;
  serial: number;
  login?: {
    resolve: () => void;
    reject: (failure: Error) => void;
    credentials: { address: string; secret: string; subscriptions: number };
    proof?: string;
    timer: NodeJS.Timeout;
  };
};
function mask(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff)
    throw new Error("Invalid engine subscription.");
  return value;
}

/** Only a failed OS connect proves that a published endpoint has no listener.
 * Authentication, protocol errors and a slow peer never authorize recovery. */
function unavailable(error: NodeJS.ErrnoException) {
  return (
    error.syscall === "connect" &&
    (error.code === "ENOENT" || error.code === "ECONNREFUSED")
  );
}
export class EngineEndpointUnavailable extends Error {}

/** Passive discovery only. Send no credentials or requests, and defer an
 * ambiguous result to normal authenticated attachment. */
export function engineMayBeListening(address: string) {
  const path = enginePath(address);
  return new Promise<boolean>((resolve) => {
    const socket = new Socket();
    const finish = (listening: boolean) => {
      socket.destroy();
      resolve(listening);
    };
    socket.once("error", (error) => finish(!unavailable(error)));
    // Give the listener a chance to accept and send its initial challenge.
    socket.once("data", () => finish(true));
    socket.once("close", () => resolve(true));
    socket.setTimeout(1_000, () => finish(true));
    socket.connect(path);
  });
}

/** An explicit engine refusal, distinct from an interrupted request. */
export class EngineRequestError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

/** One authenticated stream owns the lifetime of its requests and events.
 * Late replies or a close from the previous socket cannot affect a replacement. */
export class ObsClient extends EventEmitter<ObsClientEvents> {
  private session?: Session;
  async connect(
    address: string,
    secret: string,
    options = { eventSubscriptions: 0 },
  ) {
    const path = enginePath(address);
    if (!isEngineToken(secret))
      throw new Error("Invalid production engine credentials.");
    const subscriptions = mask(options.eventSubscriptions);
    if (this.session)
      throw new Error("The production engine is already connected.");
    const socket = new Socket();
    const reader = new FrameReader();
    return new Promise<void>((resolve, reject) => {
      const lost = () => this.closeSession(session, disconnected, true);
      const session: Session = {
        socket,
        pending: new Map(),
        serial: 0,
        login: {
          resolve,
          reject,
          credentials: { address, secret, subscriptions },
          timer: setTimeout(lost, 5000),
        },
      };
      this.session = session;
      socket.once("error", (error) => {
        if (unavailable(error))
          this.closeSession(
            session,
            new EngineEndpointUnavailable(disconnected),
            true,
          );
        else lost();
      });
      socket.once("close", lost);
      socket.on("data", (chunk) => {
        if (session !== this.session) return;
        try {
          if (typeof chunk === "string") return lost();
          reader.read(chunk, (packet) => {
            if (session === this.session) this.receive(session, packet);
          });
        } catch {
          lost();
        }
      });
      try {
        socket.connect(path);
      } catch {
        lost();
      }
    });
  }

  private receive(session: Session, packet: Packet) {
    const login = session.login;
    if (login) {
      if (packet.protocol !== engineProtocol)
        throw new Error("Invalid engine protocol");
      if (!login.proof) {
        if (!isEngineToken(packet.challenge))
          throw new Error("Invalid engine challenge");
        const { address, secret, subscriptions } = login.credentials;
        const nonce = randomBytes(32).toString("hex");
        const fields = [
          address,
          secret,
          packet.challenge,
          nonce,
          subscriptions,
        ] as const;
        login.proof = engineProof("server", ...fields);
        session.socket.write(
          encodeFrame({
            nonce,
            subscriptions,
            proof: engineProof("client", ...fields),
          }),
        );
        return;
      }
      if (!matchesEngineProof(packet.proof, login.proof))
        throw new Error("Invalid engine identity");
      clearTimeout(login.timer);
      session.login = undefined;
      login.resolve();
      return;
    }
    if (typeof packet.event === "string") {
      if (!knownEvents.has(packet.event)) return;
      this.emit(packet.event as keyof EngineEvents, packet.data as never);
      return;
    }
    const id = packet.id;
    if (typeof id !== "number") throw new Error("Invalid engine reply");
    const request = session.pending.get(id);
    if (!request) throw new Error("Unexpected engine reply");
    const { error } = packet;
    if (
      isPacket(error) &&
      Number.isInteger(error.code) &&
      typeof error.code === "number" &&
      typeof error.message === "string" &&
      !Object.hasOwn(packet, "result")
    ) {
      request.reject(new EngineRequestError(error.code, error.message));
    } else if (
      Object.hasOwn(packet, "result") &&
      !Object.hasOwn(packet, "error")
    ) {
      request.resolve(packet.result);
    } else throw new Error("Invalid engine reply");
    clearTimeout(request.timer);
    session.pending.delete(id);
  }

  private closeSession(
    session: Session,
    message: string | Error,
    failed = false,
  ) {
    if (this.session !== session) return;
    this.session = undefined;
    session.socket.destroy();
    const error = typeof message === "string" ? new Error(message) : message;
    if (session.login) {
      clearTimeout(session.login.timer);
      session.login.reject(error);
      session.login = undefined;
    }
    for (const request of session.pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    session.pending.clear();
    if (failed) this.emit("ConnectionError");
    this.emit("ConnectionClosed");
  }

  async disconnect() {
    if (this.session) this.closeSession(this.session, disconnected);
  }

  async reidentify({ eventSubscriptions }: { eventSubscriptions: number }) {
    await this.request({ subscriptions: mask(eventSubscriptions) });
  }

  callRaw(
    method: string,
    data: Record<string, unknown>,
    onAttempt: () => void,
  ): Promise<unknown> {
    return this.request({ method, data }, onAttempt);
  }

  call<M extends keyof EngineRequests>(
    method: M,
    data?: EngineRequests[M],
    onDispatchAttempt?: () => void,
  ): Promise<EngineResults[M]> {
    return this.request(
      { method, data: data ?? {} },
      onDispatchAttempt,
    ) as Promise<EngineResults[M]>;
  }

  private async request(fields: object, onAttempt?: () => void) {
    const session = this.session;
    if (!session || session.login || !session.socket.writable)
      throw new Error(disconnected);
    if (session.pending.size >= 256)
      throw new Error(
        "The production engine has too many pending requests. Wait before retrying.",
      );
    const id = ++session.serial;
    if (id > 0xffffffff) {
      this.closeSession(session, disconnected);
      throw new Error(disconnected);
    }
    const packet = encodeFrame({ id, ...fields });
    if (session.socket.writableLength + packet.length > writeLimit)
      throw new Error("The production engine is busy. Wait before retrying.");
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(
        () => this.closeSession(session, stopped, true),
        30000,
      );
      session.pending.set(id, { resolve, reject, timer });
      try {
        // Local admission, encoding and size failures precede this boundary.
        onAttempt?.();
        session.socket.write(packet);
      } catch {
        this.closeSession(session, disconnected, true);
      }
    });
  }
}

/** A workflow gets only protocol calls, never connection/event ownership. */
export type ObsRequests = Pick<ObsClient, "call">;

/** The controller owns exactly one transport for its lifetime. */
export type ObsTransport = EventEmitter<ObsClientEvents> &
  Pick<ObsClient, "connect" | "disconnect" | "reidentify" | "call" | "callRaw">;

/** Recheck mutable conditions for every write, including nested cleanup calls. */
export function beforeEachObsMutation(
  client: ObsRequests,
  checks: {
    beforeMutation?: () => Promise<void>;
    checkConnection?: () => void;
  },
): ObsRequests {
  return {
    async call<Type extends keyof EngineRequests>(
      requestType: Type,
      requestData?: EngineRequests[Type],
      onDispatchAttempt?: () => void,
    ): Promise<EngineResults[Type]> {
      if (!requestType.startsWith("Get") && checks.beforeMutation)
        await checks.beforeMutation();
      // A reconnect can begin while awaiting a program-scene check.
      checks.checkConnection?.();
      return client.call(requestType, requestData, onDispatchAttempt);
    },
  };
}

/** All nested composition writes share one durable publication reservation.
 * Keep a rejected promise too, so a failed reservation cannot be bypassed.
 */
export function beforeFirstObsMutation(
  client: ObsRequests,
  reserve: () => Promise<void>,
): ObsRequests {
  let boundary: Promise<void> | undefined;
  return beforeEachObsMutation(client, {
    beforeMutation: () => (boundary ??= Promise.resolve().then(reserve)),
  });
}
