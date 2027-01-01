import { youtubeMockTarget } from "@stream3/providers/testing-transport";
import * as grpc from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import { fileURLToPath } from "node:url";
import { ProviderError } from "@stream3/providers/accounts";
const definition = loadSync(
  fileURLToPath(new URL("./youtube.proto", import.meta.url)),
  {
    longs: String,
    enums: String,
    defaults: false,
    oneofs: false,
  },
);
const service = (grpc.loadPackageDefinition(definition) as any).youtube.api.v3
  .V3DataLiveChatMessageService;
export function youtubeMessage(message: any) {
  const snippet = { ...message.snippet };
  if (typeof snippet.type === "string")
    snippet.type = snippet.type
      .toLowerCase()
      .replace(/_([a-z])/g, (_: string, letter: string) =>
        letter.toUpperCase(),
      );
  return { ...message, snippet };
}
export async function* youtubeStream(
  token: string,
  chatId: string,
  pageToken: string,
  signal: AbortSignal,
  target = "youtube.googleapis.com:443",
  secure = true,
  firstResponseMs = 30000,
): AsyncGenerator<any> {
  const mockTarget = youtubeMockTarget();
  if (mockTarget) {
    target = mockTarget;
    secure = false;
  }
  const client = new service(
    target,
    secure ? grpc.credentials.createSsl() : grpc.credentials.createInsecure(),
    {
      "grpc.max_receive_message_length": 2000000,
      // HTTP/2 progress, rather than chat-message frequency, establishes transport health.
      "grpc.keepalive_time_ms": 60000,
      "grpc.keepalive_timeout_ms": 20000,
    },
  );
  const metadata = new grpc.Metadata();
  metadata.set("authorization", `Bearer ${token}`);
  const call: grpc.ClientReadableStream<any> = client.StreamList(
    {
      liveChatId: chatId,
      part: ["snippet", "authorDetails"],
      ...(pageToken ? { pageToken } : {}),
    },
    metadata,
    { deadline: Date.now() + 3000000 },
  );
  let awaitingFirstResponse = true;
  let firstResponseExpired = false;
  const firstResponse = setTimeout(() => {
    firstResponseExpired = true;
    call.cancel();
  }, firstResponseMs);
  const abort = () => call.cancel();
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) call.cancel();
  try {
    for await (const response of call) {
      if (awaitingFirstResponse) {
        awaitingFirstResponse = false;
        clearTimeout(firstResponse);
      }
      yield {
        ...response,
        items: (response.items ?? []).map(youtubeMessage),
        ...(response.activePollItem
          ? { activePollItem: youtubeMessage(response.activePollItem) }
          : {}),
      };
    }
  } catch (error) {
    if (signal.aborted) return;
    if (firstResponseExpired)
      throw new ProviderError(503, "stream-first-response-timeout");
    const code = (error as grpc.ServiceError).code;
    const exhausted =
      /quotaExceeded|dailyLimitExceeded|daily quota|quota.*per day/i.test(
        (error as grpc.ServiceError).details ?? "",
      );
    throw new ProviderError(
      code === grpc.status.UNAUTHENTICATED
        ? 401
        : code === grpc.status.PERMISSION_DENIED
          ? 403
          : code === grpc.status.RESOURCE_EXHAUSTED
            ? 429
            : code === grpc.status.FAILED_PRECONDITION ||
                code === grpc.status.NOT_FOUND
              ? 404
              : 503,
      code === grpc.status.FAILED_PRECONDITION || code === grpc.status.NOT_FOUND
        ? "liveChatEnded"
        : code === grpc.status.RESOURCE_EXHAUSTED
          ? exhausted
            ? "quotaExceeded"
            : "rateLimitExceeded"
          : "stream",
    );
  } finally {
    clearTimeout(firstResponse);
    signal.removeEventListener("abort", abort);
    call.cancel();
    client.close();
  }
}
