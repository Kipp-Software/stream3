import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  ObsConnectionAddressSchema,
  obsProtocolEventNames,
  type EngineEvents,
  type EngineRequests,
  type EngineResults,
} from "@stream3/contracts";
import { providerEndpoint } from "@stream3/providers/testing-transport";
import * as Schema from "effect/Schema";
import WebSocket from "ws";
import { isPacket, type Packet } from "../engine/transport.ts";
import { EngineRequestError, type ObsClientEvents } from "./client.ts";

const knownEvents = new Set<string>(obsProtocolEventNames);
const limit = 8 * 1024 * 1024;
const disconnected =
  "OBS disconnected. Check the WebSocket server in OBS and reconnect.";
const invalid =
  "OBS returned an invalid response. Check the address and update OBS Studio.";
const authFailed =
  "OBS rejected the password. Check the WebSocket Server Settings in OBS and reconnect.";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("base64");

// Only locally constructed descriptions may reach the connection list. Proxy
// errors, close reasons and protocol rejection comments can contain secrets.
export class ExternalConnectionError extends Error {
  constructor(
    message: string,
    readonly retry = true,
  ) {
    super(message);
  }
}

type Wait<T> = {
  resolve: (value: T) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};
type Session = {
  socket: WebSocket;
  pending: Map<string, Wait<unknown> & { method: string }>;
  serial: number;
  hello?: { password: string; eventSubscriptions: number };
  identify?: Wait<void>;
  ready: boolean;
};

/** Adapt the public OBS WebSocket v5 JSON protocol to the shared controller.
 * The connection owner never opens a native endpoint or uses its credentials. */
export class ExternalObsClient extends EventEmitter<ObsClientEvents> {
  private session?: Session;
  readonly rpcVersion = 1;
  async connect(
    address: string,
    password: string,
    options = { eventSubscriptions: 0 },
  ) {
    if (!Schema.is(ObsConnectionAddressSchema)(address))
      throw new ExternalConnectionError(
        "Invalid OBS WebSocket address.",
        false,
      );
    if (this.session)
      throw new ExternalConnectionError("OBS is already connected.");
    const socket = new WebSocket(providerEndpoint(address, "obs"), {
      handshakeTimeout: 5000,
      followRedirects: false,
      perMessageDeflate: false,
      maxPayload: limit,
    });
    const session: Session = {
      socket,
      serial: 0,
      pending: new Map(),
      hello: { password, eventSubscriptions: options.eventSubscriptions },
      ready: false,
    };
    this.session = session;
    socket.once("error", () => this.closeSession(session, disconnected));
    socket.once("close", (code) =>
      this.closeSession(session, code === 4009 ? authFailed : disconnected),
    );
    socket.on("message", (message, binary) => {
      if (session !== this.session) return;
      try {
        if (binary || !Buffer.isBuffer(message))
          return this.closeSession(session, invalid);
        const packet: unknown = JSON.parse(message.toString("utf8"));
        if (!isPacket(packet) || !isPacket(packet.d))
          return this.closeSession(session, invalid);
        this.receive(session, packet.op, packet.d);
      } catch {
        this.closeSession(session, invalid);
      }
    });
    return this.waitForIdentity(session);
  }

  private waitForIdentity(session: Session) {
    return new Promise<void>((resolve, reject) => {
      session.identify = {
        resolve,
        reject,
        timer: setTimeout(() => this.closeSession(session, disconnected), 5000),
      };
    });
  }

  async reidentify({ eventSubscriptions }: { eventSubscriptions: number }) {
    const session = this.connected();
    if (session.identify)
      throw new ExternalConnectionError("OBS is changing subscriptions.");
    const acknowledged = this.waitForIdentity(session);
    try {
      session.socket.send(JSON.stringify({ op: 3, d: { eventSubscriptions } }));
    } catch {
      this.closeSession(session, disconnected);
    }
    return acknowledged;
  }

  private receive(session: Session, op: unknown, data: Packet) {
    if (session.hello) {
      if (op !== 0 || data.rpcVersion !== this.rpcVersion)
        return this.closeSession(session, invalid);
      const { password, eventSubscriptions } = session.hello;
      session.hello = undefined;
      let authentication: string | undefined;
      if (data.authentication !== undefined) {
        const auth = data.authentication;
        if (
          !isPacket(auth) ||
          typeof auth.challenge !== "string" ||
          typeof auth.salt !== "string"
        )
          return this.closeSession(session, invalid);
        if (!password) return this.closeSession(session, authFailed);
        authentication = hash(hash(password + auth.salt) + auth.challenge);
      }
      session.socket.send(
        JSON.stringify({
          op: 1,
          d: {
            rpcVersion: this.rpcVersion,
            eventSubscriptions,
            authentication,
          },
        }),
      );
      return;
    }
    if (
      op === 2 &&
      session.identify &&
      data.negotiatedRpcVersion === this.rpcVersion
    ) {
      clearTimeout(session.identify.timer);
      session.identify.resolve();
      session.identify = undefined;
      session.ready = true;
      return;
    }
    if (!session.ready) return this.closeSession(session, invalid);
    if (op === 5 && typeof data.eventType === "string") {
      if (!knownEvents.has(data.eventType)) return;
      const payload = data.eventData;
      if (isPacket(payload)) {
        if (
          typeof payload.outputState === "string" &&
          payload.outputState.startsWith("OBS_WEBSOCKET_OUTPUT_")
        )
          payload.outputState = payload.outputState
            .slice("OBS_WEBSOCKET_OUTPUT_".length)
            .toLowerCase();
        if (
          typeof payload.mediaAction === "string" &&
          payload.mediaAction.startsWith("OBS_WEBSOCKET_MEDIA_INPUT_ACTION_")
        )
          payload.mediaAction = payload.mediaAction
            .slice("OBS_WEBSOCKET_MEDIA_INPUT_ACTION_".length)
            .toLowerCase();
      }
      this.emit(data.eventType as keyof EngineEvents, payload as never);
      return;
    }
    if (op !== 7 || typeof data.requestId !== "string")
      return this.closeSession(session, invalid);
    const pending = session.pending.get(data.requestId);
    const status = data.requestStatus;
    if (
      !pending ||
      pending.method !== data.requestType ||
      !isPacket(status) ||
      typeof status.code !== "number" ||
      !Number.isInteger(status.code) ||
      typeof status.result !== "boolean" ||
      (status.result
        ? status.code !== 100
        : status.code < 200 || status.code >= 1000) ||
      (status.result &&
        data.responseData !== undefined &&
        !isPacket(data.responseData))
    )
      return this.closeSession(session, invalid);
    if (
      status.result &&
      pending.method === "GetRecordStatus" &&
      (!isPacket(data.responseData) ||
        typeof data.responseData.outputActive !== "boolean" ||
        typeof data.responseData.outputPaused !== "boolean")
    )
      return this.closeSession(session, invalid);
    session.pending.delete(data.requestId);
    clearTimeout(pending.timer);
    if (status.result) pending.resolve(data.responseData ?? {});
    else
      pending.reject(
        new EngineRequestError(
          status.code,
          `OBS rejected this request (code ${status.code}).`,
        ),
      );
  }

  private closeSession(session: Session, message?: string) {
    if (this.session !== session) return;
    this.session = undefined;
    session.socket.terminate();
    session.hello = undefined;
    const failure = new ExternalConnectionError(
      message ?? disconnected,
      message !== authFailed && message !== invalid,
    );
    if (session.identify) {
      clearTimeout(session.identify.timer);
      session.identify.reject(failure);
      session.identify = undefined;
    }
    for (const request of session.pending.values()) {
      clearTimeout(request.timer);
      request.reject(failure);
    }
    session.pending.clear();
    if (message) this.emit("ConnectionError");
    this.emit("ConnectionClosed");
  }

  async disconnect() {
    if (this.session) this.closeSession(this.session);
  }

  private connected() {
    if (
      !this.session?.ready ||
      this.session.socket.readyState !== WebSocket.OPEN
    )
      throw new ExternalConnectionError(disconnected);
    return this.session;
  }

  call<M extends keyof EngineRequests>(
    method: M,
    data?: EngineRequests[M],
    onAttempt?: () => void,
  ): Promise<EngineResults[M]> {
    const body: Packet = { ...data };
    if (
      (method === "SetPersistentData" || method === "GetPersistentData") &&
      body.realm === "profile"
    )
      body.realm = "OBS_WEBSOCKET_DATA_REALM_PROFILE";
    return this.callRaw(method, body, onAttempt) as Promise<EngineResults[M]>;
  }

  async callRaw(
    method: string,
    requestData: Packet,
    onAttempt?: () => void,
  ): Promise<unknown> {
    if (
      !/^[A-Z]/.test(method) ||
      ["GetProgramFrame", "GetInputVolumeMeters", "CallVendorRequest"].includes(
        method,
      )
    )
      throw new Error("This request requires the built-in production engine.");
    const session = this.connected();
    // Authored actions use the short names. Also accept raw v5 action
    // constants in a custom request without prefixing them a second time.
    if (
      method === "TriggerMediaInputAction" &&
      typeof requestData.mediaAction === "string" &&
      ["play", "pause", "stop", "restart", "next", "previous"].includes(
        requestData.mediaAction,
      )
    )
      requestData = {
        ...requestData,
        mediaAction:
          "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_" +
          requestData.mediaAction.toUpperCase(),
      };
    const requestId = String(++session.serial);
    const message = JSON.stringify({
      op: 6,
      d: { requestType: method, requestId, requestData },
    });
    if (
      session.pending.size >= 256 ||
      session.socket.bufferedAmount + Buffer.byteLength(message) > limit
    )
      throw new ExternalConnectionError("OBS is busy. Wait before retrying.");
    onAttempt?.();
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          this.closeSession(
            session,
            "OBS stopped responding. Check whether the command completed before retrying.",
          ),
        30000,
      );
      session.pending.set(requestId, { method, resolve, reject, timer });
      try {
        session.socket.send(message);
      } catch {
        this.closeSession(session, disconnected);
      }
    });
  }
}
