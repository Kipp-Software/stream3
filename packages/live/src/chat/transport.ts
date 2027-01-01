import {
  emoteProviders,
  overlayEmoteProviders,
  chatRowBudget,
  selectMixedChatWindows,
  type ExternalChatRow,
  overlayChatWindows,
  decodeChatWindows,
  type ChatWindow,
  type Overlay,
  type AccountConnection,
  type ChatStreamPacket,
} from "@stream3/contracts";
import type { ChatFeed } from "./service.ts";
import type { ProviderEmotes } from "./emotes.ts";
import type { chatProjection } from "./projection.ts";
import { ChatStreamDiff } from "./stream.ts";
import { chatChanges } from "./changes.ts";
import { RequestError } from "@stream3/workflows/errors";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { forkLiveConsumer } from "../activation.ts";

/** One scoped refresh stream per host. Each connection owns only its
 * authorization, visible window and last delivered diff. */
export const chatStreamTransport = Effect.fn(function* ({
  authorize,
  chat,
  providerEmotes,
  chatViews,
  externalChat,
  accounts,
  heartbeatMs = 15000,
}: {
  authorize: (
    token: string,
    overlayId: string | null,
  ) => { admin: boolean; overlay?: Overlay | null };
  chat: Pick<ChatFeed, "subscribe">;
  providerEmotes: Pick<ProviderEmotes, "subscribe">;
  externalChat: {
    read: () => readonly ExternalChatRow[];
    subscribe: (listener: () => void) => () => void;
  };
  chatViews: Pick<ReturnType<typeof chatProjection>, "read">;
  accounts: () => AccountConnection[];
  heartbeatMs?: number;
}) {
  const logger = yield* Console.Console;
  const connections = new Map<
    (error?: RequestError) => void,
    (channels: Record<string, string>) => void
  >();
  const connectedChannels = () =>
    Object.fromEntries(
      accounts()
        .filter(
          (account) => account.status === "connected" && account.accountId,
        )
        .map((account) => [account.provider, account.accountId!]),
    );
  let closed = false;
  const refresh = () => {
    let channels: Record<string, string> | undefined;
    for (const [stop, send] of connections) {
      try {
        send((channels ??= connectedChannels()));
      } catch (error) {
        // A broken subscriber must not take down the shared refresh stream.
        stop(
          error instanceof RequestError
            ? error
            : new RequestError("Chat delivery failed", 500),
        );
      }
    }
  };
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      closed = true;
      for (const stop of connections.keys()) stop();
    }),
  );

  const changes = yield* chatChanges(
    [chat, externalChat, providerEmotes],
    () => connections.size > 0,
    50,
  );
  yield* changes.pipe(
    // Even idle connections need authority and expiry checks.
    Stream.merge(Stream.tick(heartbeatMs).pipe(Stream.drop(1))),
    Stream.runForEach(() => Effect.sync(refresh)),
    forkLiveConsumer("Chat delivery"),
  );
  return {
    subscribe(
      url: URL,
      token: string,
      sink: {
        send: (packet: ChatStreamPacket) => void;
        end: (error?: RequestError) => void;
      },
    ) {
      if (closed) throw new RequestError("Chat streaming is closed", 503);
      if (connections.size >= 128)
        throw new RequestError("Too many chat subscribers", 429);
      const overlayId = url.searchParams.get("overlay");
      const { admin } = authorize(token, overlayId);
      if (url.searchParams.has("preview"))
        throw new RequestError("Chat previews run locally in the editor", 400);
      const requestedProviders = emoteProviders.filter((provider) =>
        url.searchParams.get("providers")?.split(",").includes(provider),
      );
      let requestedWindows: ChatWindow[] | undefined;
      if (admin && url.searchParams.has("windows")) {
        const value = url.searchParams.get("windows")!;
        if (value.length > 16000)
          throw new RequestError("Chat window request too large", 400);
        requestedWindows = decodeChatWindows(JSON.parse(value));
      }
      const externalCursor = new ChatStreamDiff<ExternalChatRow>(chatRowBudget);
      const externalFilter = admin ? url.searchParams.get("external") : null;
      const cursor = new ChatStreamDiff();
      const stop = (error?: RequestError) => {
        if (!connections.delete(stop)) return;
        try {
          sink.end(error);
        } catch {
          // Teardown is per subscriber, including during host finalization.
          logger.warn("Chat subscriber failed to close");
        }
      };
      const send = (channelIds: Record<string, string>) => {
        let current: ReturnType<typeof authorize>;
        try {
          current = authorize(token, overlayId);
          if (current.admin !== admin)
            throw new RequestError("Chat authorization changed", 401);
        } catch (error) {
          stop(
            error instanceof RequestError
              ? error
              : new RequestError("Chat authorization expired", 401),
          );
          return;
        }
        const windows = admin
          ? (requestedWindows ?? overlayChatWindows(current.overlay))
          : overlayChatWindows(current.overlay);
        const providers = admin
          ? requestedProviders
          : overlayEmoteProviders(current.overlay);
        const messages = chatViews.read(windows, providers, channelIds);
        let visible = messages;
        let rows: ExternalChatRow[] = [];
        if (externalFilter === "all") rows = externalChat.read().slice(-200);
        else if (externalFilter?.startsWith("source:"))
          rows = externalChat
            .read()
            .filter((row) => externalFilter === "source:" + row.source)
            .slice(-200);
        else if (windows.some((window) => window.externalSources?.length)) {
          const mixed = selectMixedChatWindows(
            windows,
            messages,
            externalChat.read(),
            Date.now(),
          );
          visible = mixed.messages;
          rows = mixed.external;
        }
        const packet = cursor.next(visible);
        const external = externalCursor.next(rows);
        if (
          external &&
          (external.type !== "snapshot" || external.messages.length)
        ) {
          sink.send({
            ...(packet ?? { type: "delta", upsert: [], remove: [] }),
            external,
          });
        } else if (packet) sink.send(packet);
      };
      connections.set(stop, send);
      try {
        send(connectedChannels());
      } catch (error) {
        stop();
        throw error;
      }
      return stop;
    },
    refresh,
  };
});
