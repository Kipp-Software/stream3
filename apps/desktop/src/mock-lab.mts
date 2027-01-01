import { createHmac, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { basename, dirname, resolve } from "node:path";
import {
  mockReceiptsSchema,
  parseMockServer,
  parseStudioLink,
  type StudioLink,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";

/** Local control credentials never cross the preload bridge. The address
 * and path are pinned at startup, even when the Lab rotates its credentials. */
export async function readLabConnection(file: string, origin?: string) {
  const info = await lstat(file);
  if (!info.isFile() || info.size > 4096) throw Error("Invalid Lab connection");
  await using descriptor = await open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  const opened = await descriptor.stat();
  if (!opened.isFile() || opened.dev !== info.dev || opened.ino !== info.ino)
    throw Error("Invalid Lab connection");
  const { buffer, bytesRead } = await descriptor.read(
    Buffer.alloc(info.size + 1),
  );
  if (bytesRead !== info.size) throw Error("Invalid Lab connection");
  const raw: unknown = JSON.parse(buffer.toString("utf8", 0, bytesRead));
  if (!raw || typeof raw !== "object") throw Error("Invalid Lab connection");
  const { url, token, grpcPort, mcpPath } = raw as Record<string, unknown>;
  if (
    typeof url !== "string" ||
    parseMockServer(url)?.origin !== url ||
    new URL(url).hostname !== "127.0.0.1" ||
    (origin && url !== origin) ||
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token) ||
    typeof grpcPort !== "number" ||
    !Number.isInteger(grpcPort) ||
    grpcPort < 1 ||
    grpcPort > 65535 ||
    typeof mcpPath !== "string" ||
    !(process.platform === "win32"
      ? /^\\\\\.\\pipe\\stream3-lab-[a-f0-9-]{36}$/.test(mcpPath)
      : resolve(dirname(file), basename(mcpPath)) === mcpPath &&
        /^mcp-[a-f0-9-]{36}\.sock$/.test(basename(mcpPath)))
  )
    throw Error("Invalid Lab connection");
  return { url, token, grpcPort, mcpPath };
}

/** A paired Lab signs each request. Neither the Lab token nor any other
 * credential should ever be sent to an arbitrary listener on the dev port. */
async function listenForLabLinks(
  token: () => Promise<string>,
  open: (target: StudioLink) => void,
  signal: AbortSignal,
  port: number,
) {
  signal.throwIfAborted();
  const recent = new Map<string, number>();
  async function accept(request: IncomingMessage) {
    const { headers, headersDistinct } = request;
    if (request.url !== "/open") return 404;
    if (request.method !== "POST") return 405;
    if (
      headersDistinct.host?.length !== 1 ||
      headers.host !== "127.0.0.1:" + request.socket.localPort ||
      headers.origin !== undefined
    )
      return 403;
    if (
      headersDistinct["content-type"]?.length !== 1 ||
      !/^application\/json(?:;\s*charset=utf-8)?$/i.test(
        headers["content-type"] ?? "",
      )
    )
      return 415;
    const auth = headers.authorization;
    if (
      headersDistinct.authorization?.length !== 1 ||
      !auth ||
      !/^Bearer [a-f0-9]{64}$/.test(auth)
    )
      return 401;
    const length = Number(headers["content-length"]);
    if (!Number.isSafeInteger(length) || length <= 0) return 411;
    if (length > 4096) return 413;
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const signature = auth.slice(7);
    const expected = createHmac("sha256", await token())
      .update("stream3:open\n")
      .update(body)
      .digest();
    if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) return 401;
    let data: unknown;
    try {
      data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
    } catch {
      return 400;
    }
    if (
      !data ||
      typeof data !== "object" ||
      Object.keys(data).length !== 2 ||
      !("at" in data) ||
      typeof data.at !== "number" ||
      !Number.isSafeInteger(data.at) ||
      !("url" in data) ||
      typeof data.url !== "string"
    )
      return 400;
    const target = parseStudioLink(data.url);
    if (!target) return 400;
    const now = Date.now();
    if (Math.abs(data.at - now) > 15_000) return 401;
    for (const [key, expires] of recent) if (expires < now) recent.delete(key);
    if (recent.has(signature)) return 409;
    if (recent.size >= 128) return 429;
    if (signal.aborted || request.socket.destroyed) return 503;
    recent.set(signature, data.at + 15_000);
    open(target);
    return 200;
  }
  const server = createServer(
    {
      headersTimeout: 5000,
      requestTimeout: 5000,
      connectionsCheckingInterval: 1000,
    },
    (request, response) => {
      void accept(request)
        .catch(() => 503)
        .then((status) => {
          response.writeHead(status, {
            "Content-Type": "application/json",
            Connection: "close",
          });
          response.end(JSON.stringify({ opened: status === 200 }));
        });
    },
  );
  server.maxConnections = 8;
  server.maxRequestsPerSocket = 1;
  server.listen({ host: "127.0.0.1", port, signal });
  await once(server, "listening", { signal });
  signal.addEventListener("abort", () => server.closeAllConnections(), {
    once: true,
  });
  return server;
}

export function developerLab(packaged: boolean, env: NodeJS.ProcessEnv) {
  if (
    packaged ||
    env.STREAM3_DEV_SESSION !== "1" ||
    env.STREAM3_DEV_MOCK !== "1"
  )
    return undefined;
  const file = env.STREAM3_MOCK_CONNECTION_FILE;
  const origin = parseMockServer(env.STREAM3_MOCK_URL)?.origin;
  if (!origin || !file) throw Error("Missing mock mode configuration");
  return {
    origin,
    listen(
      open: (target: StudioLink) => void,
      signal: AbortSignal,
      port = 43915,
    ) {
      return listenForLabLinks(
        async () => (await readLabConnection(file, origin)).token,
        open,
        signal,
        port,
      );
    },
    async open(visit: (address: string) => Promise<void>) {
      try {
        const { url, token } = await readLabConnection(file, origin);
        await visit(url + "/#token=" + token);
      } catch {
        throw Error("Could not open the local mock dashboard.");
      }
    },
    async recent() {
      try {
        const { token } = await readLabConnection(file, origin);
        const response = await fetch(origin + "/api/studio/recent", {
          headers: { Authorization: "Bearer " + token },
          redirect: "error",
          signal: AbortSignal.timeout(2000),
        });
        if (!response.ok) throw Error();
        return Schema.decodeUnknownSync(mockReceiptsSchema)(
          await response.json(),
        ).receipts.slice(0, 20);
      } catch {
        throw Error("Mock receipts unavailable.");
      }
    },
  };
}
