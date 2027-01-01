import { RelayDiagnostics, relayFailureReason } from "./diagnostics.ts";
import { mediaProcess } from "./process.ts";
import { verticalArguments } from "./vertical.ts";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as Schema from "effect/Schema";
import type {
  AccountProvider,
  BroadcastFeed,
  DestinationStatus,
  VerticalLayout,
} from "@stream3/contracts";

const ForwardList = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      state: Schema.Literals(["idle", "forwarding", "error"]),
      outboundBytes: Schema.Number,
      lastError: Schema.String,
    }),
  ),
});
class RelayRequestError extends Error {
  constructor(readonly status: number) {
    super(`Media relay request failed (${status})`);
  }
}
type Route = {
  feed: BroadcastFeed;
  state: "pending" | "configured" | "uncertain";
};
const token = () => randomBytes(24).toString("hex");
const delay = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(new Error("Relay operation canceled"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
async function availablePort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Could not allocate relay port");
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return address.port;
}
export function relayBinary() {
  if (process.env.STREAM3_MEDIAMTX) return process.env.STREAM3_MEDIAMTX;
  const name = process.platform === "win32" ? "mediamtx.exe" : "mediamtx";
  const packaged = fileURLToPath(new URL(`../media/${name}`, import.meta.url));
  if (existsSync(packaged)) return packaged;
  return resolve(
    ".stream3/media",
    `1.21.1-${process.platform}-${process.arch}`,
    name,
  );
}
/** Owns a single native media process. All listeners bind to loopback; credentials
 * and forwarding URLs remain inside this adapter and are never returned as status.
 */
export class LocalRelay {
  private process: ReturnType<typeof mediaProcess> | null = null;
  private vertical: ReturnType<typeof mediaProcess> | null = null;
  private verticalFrames = 0;
  private api = "";
  private apiPassword = token();
  private readerPassword = token();
  private rtspPort = 0;
  private rtmpPort = 0;
  private paths: Record<BroadcastFeed, string> = {
    program: `program-${token()}`,
    vertical: `vertical-${token()}`,
    portrait: `portrait-${token()}`,
  };
  private directory = "";
  private diagnostics: RelayDiagnostics | null = null;
  private outputs = new Map<string, Route>();
  private progress = new Map<string, { bytes: number; at: number }>();
  constructor(private binary = relayBinary()) {}
  get alive() {
    return this.process?.alive ?? false;
  }
  input(feed: BroadcastFeed) {
    return {
      server: `rtmp://127.0.0.1:${this.rtmpPort}`,
      key: this.paths[feed],
    };
  }
  async start(directory: string, signal: AbortSignal) {
    if (this.process) throw new Error("The media relay is already running");
    if (!existsSync(this.binary))
      throw new Error(
        "The media relay is missing. Reinstall stream3 to restore it.",
      );
    this.diagnostics = new RelayDiagnostics(join(directory, "diagnostics"));
    this.rtmpPort = await availablePort();
    this.rtspPort = await availablePort();
    const apiPort = await availablePort();
    this.api = `http://127.0.0.1:${apiPort}`;
    this.directory = join(directory, `relay-${token()}`);
    await mkdir(this.directory, { mode: 0o700, recursive: true });
    const config = {
      logLevel: "error",
      logDestinations: ["stdout"],
      readTimeout: "10s",
      writeTimeout: "10s",
      writeQueueSize: 256,
      api: true,
      apiAddress: `127.0.0.1:${apiPort}`,
      rtsp: true,
      rtspAddress: `127.0.0.1:${this.rtspPort}`,
      rtspTransports: ["tcp"],
      rtmp: true,
      rtmpAddress: `127.0.0.1:${this.rtmpPort}`,
      hls: false,
      webrtc: false,
      srt: false,
      moq: false,
      authInternalUsers: [
        {
          user: "admin",
          pass: this.apiPassword,
          ips: ["127.0.0.1"],
          permissions: [{ action: "api" }],
        },
        {
          user: "reader",
          pass: this.readerPassword,
          ips: ["127.0.0.1"],
          permissions: [{ action: "read" }],
        },
        {
          user: "any",
          ips: ["127.0.0.1"],
          permissions: Object.values(this.paths).map((path) => ({
            action: "publish",
            path,
          })),
        },
      ],
      pathDefaults: { maxReaders: 16, overridePublisher: false },
      paths: Object.fromEntries(
        Object.values(this.paths).map((path) => [path, {}]),
      ),
    };
    const file = join(this.directory, "mediamtx.json");
    await writeFile(file, JSON.stringify(config), { mode: 0o600 });
    // Native logs can contain destination credentials. They are deliberately not
    // inherited or retained; public failures come from the sanitized API below.
    this.process = mediaProcess(this.binary, [file]);
    try {
      for (let attempt = 0; attempt < 50; attempt++) {
        if (!this.alive) throw new Error("The media relay could not start");
        try {
          await this.request("/v3/config/global/get", "GET", undefined, signal);
          return;
        } catch {
          if (signal.aborted) throw new Error("Relay startup canceled");
        }
        await delay(100, signal);
      }
      throw new Error("The media relay did not become ready");
    } catch (error) {
      await this.close();
      throw error;
    }
  }
  readUrl(feed: BroadcastFeed) {
    return `rtsp://reader:${this.readerPassword}@127.0.0.1:${this.rtspPort}/${this.paths[feed]}`;
  }
  async feedReady(feed: BroadcastFeed, signal: AbortSignal) {
    const value = await this.request(
      `/v3/paths/get/${this.paths[feed]}`,
      "GET",
      undefined,
      signal,
    ).catch(() => null);
    return (
      value !== null &&
      Schema.decodeUnknownSync(Schema.Struct({ ready: Schema.Boolean }))(value)
        .ready
    );
  }
  async startVertical(layout: VerticalLayout, signal: AbortSignal) {
    if (this.vertical?.alive) return;
    const binary =
      process.env.STREAM3_FFMPEG ??
      join(
        this.binary,
        "..",
        process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
      );
    if (!existsSync(binary))
      throw new Error(
        "The portrait encoder is missing. Reinstall stream3 to restore it.",
      );
    for (let attempt = 0; attempt < 80; attempt++) {
      if (await this.feedReady("program", signal)) break;
      if (attempt === 79)
        throw new Error("Program video did not reach the portrait encoder");
      await delay(100, signal);
    }
    const input = this.input("vertical");
    this.verticalFrames = 0;
    this.vertical = mediaProcess(
      binary,
      verticalArguments(
        layout,
        this.readUrl("program"),
        `${input.server}/${input.key}`,
      ),
      true,
    );
    let buffer = "";
    this.vertical.output?.on("data", (chunk: Buffer) => {
      buffer = (buffer + chunk.toString()).slice(-16384);
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines)
        if (line.startsWith("frame="))
          this.verticalFrames = Number(line.slice(6)) || 0;
    });
    try {
      for (let attempt = 0; attempt < 150; attempt++) {
        if (!this.vertical.alive)
          throw new Error(
            "The portrait encoder stopped. Check the layout and video format.",
          );
        if (this.verticalFrames > 0) return;
        await delay(100, signal);
      }
      throw new Error("The vertical encoder did not produce video in time");
    } catch (error) {
      await this.vertical.close();
      this.vertical = null;
      throw error;
    }
  }
  private async request(
    path: string,
    method: string,
    body?: unknown,
    signal?: AbortSignal,
  ) {
    const response = await fetch(`${this.api}${path}`, {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`admin:${this.apiPassword}`).toString("base64")}`,
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(3000)])
        : AbortSignal.timeout(3000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new RelayRequestError(response.status);
    }
    if (response.headers.get("content-type")?.includes("application/json"))
      return response.json() as Promise<unknown>;
    await response.body?.cancel();
    return null;
  }
  async add(
    destination: {
      id: string;
      feed: BroadcastFeed;
      server: string;
      provider?: AccountProvider | "custom";
    },
    key: string,
    signal: AbortSignal,
  ) {
    if (this.outputs.has(destination.id))
      throw new Error(
        "This destination still owns a relay route. Stop it before retrying.",
      );
    const target = new URL(destination.server);
    target.hash = key;
    const route: Route = { feed: destination.feed, state: "pending" };
    // Own the intent before I/O: a missing acknowledgement is not a rollback.
    this.outputs.set(destination.id, route);
    const path = `destination-${destination.id}`;
    try {
      await this.request(
        `/v3/config/paths/add/${path}`,
        "POST",
        {
          source: this.readUrl(destination.feed),
          rtspTransport: "tcp",
          sourceOnDemand: false,
          forward: [{ dest: target.toString() }],
        },
        signal,
      );
      route.state = "configured";
    } catch (error) {
      route.state = "uncertain";
      throw error;
    }
    this.progress.set(destination.id, { bytes: 0, at: performance.now() });
    await this.diagnostics?.start(
      destination.id,
      destination.provider ?? "custom",
      destination.feed,
    );
  }
  async remove(id: string, signal: AbortSignal) {
    if (!this.outputs.has(id)) return;
    try {
      await this.request(
        `/v3/config/paths/delete/destination-${id}`,
        "DELETE",
        undefined,
        signal,
      );
    } catch (error) {
      // A retry after a lost deletion acknowledgement can legitimately be absent.
      if (!(error instanceof RelayRequestError && error.status === 404))
        throw error;
    }
    this.outputs.delete(id);
    this.progress.delete(id);
    await this.diagnostics?.stop(id);
    if (
      ![...this.outputs.values()].some((route) => route.feed === "vertical")
    ) {
      await this.vertical?.close();
      this.vertical = null;
    }
  }
  async status(id: string, signal: AbortSignal): Promise<DestinationStatus> {
    if (!this.alive)
      return {
        state: "failed",
        message:
          "The local media relay stopped. End the session before starting again.",
      };
    const route = this.outputs.get(id);
    if (!route) return { state: "idle" };
    if (this.outputs.get(id)?.state !== "configured")
      return {
        state: "failed",
        message:
          "Relay configuration was not confirmed. Turn this destination off before retrying.",
      };
    if (this.outputs.get(id)?.feed === "vertical" && !this.vertical?.alive)
      return {
        state: "failed",
        message:
          "The vertical encoder stopped. Turn this destination off and on to retry.",
      };
    let result: typeof ForwardList.Type;
    try {
      result = Schema.decodeUnknownSync(ForwardList)(
        await this.request(
          `/v3/paths/forward-dests/list?path=destination-${id}&itemsPerPage=1`,
          "GET",
          undefined,
          signal,
        ),
      );
    } catch (error) {
      if (signal.aborted) throw error;
      if (this.outputs.get(id) !== route) return { state: "idle" };
      await this.diagnostics?.observe(id, "reconnecting", "status_unavailable");
      return {
        state: "reconnecting",
        message:
          "Delivery status is temporarily unavailable. Checking the relay again.",
      };
    }
    // A stopped/recreated route must never inherit old byte progress or diagnostics.
    if (this.outputs.get(id) !== route) return { state: "idle" };
    const destination = result.items[0];
    const previous = this.progress.get(id);
    const now = performance.now();
    if (
      destination?.state === "forwarding" &&
      destination.outboundBytes > 0 &&
      (!previous || previous.bytes !== destination.outboundBytes)
    )
      this.progress.set(id, { bytes: destination.outboundBytes, at: now });
    const progress = this.progress.get(id);
    const reason =
      destination?.state === "error"
        ? relayFailureReason(destination.lastError)
        : progress && now - progress.at > 15000
          ? "timeout"
          : null;
    const sending =
      destination?.state === "forwarding" &&
      destination.outboundBytes > 0 &&
      reason === null;
    const state = sending
      ? "sending"
      : reason || (previous && previous.bytes > 0)
        ? "reconnecting"
        : "connecting";
    await this.diagnostics?.observe(id, state, reason);
    if (sending)
      return { state: "sending", bytesSent: destination!.outboundBytes };
    if (state === "connecting") return { state: "connecting" };
    return {
      state: "reconnecting",
      message:
        reason === "destination_rejected"
          ? "The destination rejected the stream. Check its server URL and stream key."
          : "Connection interrupted. The relay is retrying this destination.",
    };
  }

  async close() {
    if (!this.alive)
      for (const id of this.outputs.keys())
        await this.diagnostics?.observe(id, "failed", "relay_process_exited");
    await this.vertical?.close();
    this.vertical = null;
    await this.process?.close();
    this.process = null;
    await this.diagnostics?.close();
    this.outputs.clear();
    this.progress.clear();
    if (this.directory)
      await rm(this.directory, { recursive: true, force: true });
  }
}
