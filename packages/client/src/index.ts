import { livePeer, localLiveRead } from "./live-transport";
import {
  ProtocolVersion,
  CompatibilityMessage,
  decodeInput,
  decodeOutput,
  type ApiInput,
  type ApiOutput,
  type ApiPath,
  type RemoteCommand,
  type Session,
} from "@stream3/contracts";
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code = "request_failed",
  ) {
    super(message);
  }
}
export class Stream3Client {
  constructor(public session: Session) {}
  request<P extends ApiPath>(
    path: P,
    body: ApiInput<P>,
    options: { signal?: AbortSignal } = {},
  ): Promise<ApiOutput<P>> {
    return this.forward(path, body, options);
  }
  /** Forward an undecoded request from another transport through the same validation. */
  async forward<P extends ApiPath>(
    path: P,
    body: unknown,
    options: { signal?: AbortSignal } = {},
  ): Promise<ApiOutput<P>> {
    let input: ApiInput<P>;
    try {
      input = decodeInput(path, body);
    } catch (error) {
      throw new ApiError(
        error instanceof Error ? error.message : "Invalid request",
        400,
        "invalid_input",
      );
    }
    if (localLiveRead(this.session.url, path)) {
      const data = await livePeer(this.session.url, this.session.token).read(
        path,
        input,
        options.signal,
      );
      try {
        return decodeOutput(path, data);
      } catch {
        throw new ApiError(CompatibilityMessage, 409, "incompatible");
      }
    }
    const controller = new AbortController();
    const abort = () => controller.abort();
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted) abort();
    const broadcastCommand =
      path === "/api/multistream/command" ||
      (path === "/api/command" && "type" in input && input.type === "stream");
    const timeout = setTimeout(
      () => controller.abort(),
      path === "/api/audio/preview" ? 185000 : broadcastCommand ? 90000 : 15000,
    );
    try {
      const res = await fetch(this.session.url.replace(/\/$/, "") + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Stream3-Protocol": String(ProtocolVersion),
          Authorization: `Bearer ${this.session.token}`,
        },
        body: JSON.stringify(input),
        signal: controller.signal,
      });
      const data: unknown = await res.json();
      if (!res.ok) {
        const error =
          data &&
          typeof data === "object" &&
          "error" in data &&
          typeof data.error === "string"
            ? data.error
            : `Request failed (${res.status})`;
        const code =
          data &&
          typeof data === "object" &&
          "code" in data &&
          typeof data.code === "string"
            ? data.code
            : "request_failed";
        // Older hosts returned raw Effect schema errors for newer, locally valid requests.
        if (
          code === "incompatible" ||
          (res.status === 400 &&
            /^Expected .*readonly|^Expected .* at \[/.test(error))
        )
          throw new ApiError(CompatibilityMessage, 409, "incompatible");
        throw new ApiError(error, res.status, code);
      }
      try {
        return decodeOutput(path, data);
      } catch {
        throw new ApiError(CompatibilityMessage, 409, "incompatible");
      }
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", abort);
    }
  }
  snapshot(overlayId?: string) {
    return this.request("/api/state", { overlayId });
  }
  command(command: RemoteCommand) {
    return this.request("/api/command", command);
  }
  static async pair(url: string, code: string, name: string): Promise<Session> {
    const u = new URL(url);
    if (!["http:", "https:"].includes(u.protocol))
      throw new Error("Use an HTTPS host address");
    if (
      u.protocol !== "https:" &&
      !["localhost", "127.0.0.1"].includes(u.hostname)
    )
      throw new Error("Remote connections require HTTPS");
    if (u.username || u.password || u.hash || u.search)
      throw new Error(
        "Use a host address without credentials, queries, or fragments",
      );
    const data = await new Stream3Client({ url, token: "", name }).request(
      "/api/pair",
      {
        code,
        name,
      },
    );
    return { url, token: data.token, name: data.hostName };
  }
}
export * from "./connection";

export { livePeer, createLivePeer } from "./live-transport";
export { createComponentPlayer } from "./component-player";
