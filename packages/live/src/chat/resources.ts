import { join } from "node:path";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { forkLiveConsumer } from "../activation.ts";
import { ChatAssetCache } from "./assets.ts";
import { chatChanges } from "./changes.ts";
import { ProviderEmotes } from "./emotes.ts";
import { chatProjection } from "./projection.ts";
import { ChatFeed } from "./service.ts";

const makeChatResources = Effect.fn(function* (options: {
  directory: string;
  emoteFetcher?: typeof fetch;
  invalidate: () => void;
}) {
  const clock = yield* Clock.Clock;
  const now = () => clock.currentTimeMillisUnsafe();
  const chatAssets = yield* Effect.acquireRelease(
    Effect.sync(
      () => new ChatAssetCache(join(options.directory, "chat-cache")),
    ),
    (assets) => Effect.sync(() => assets.close()),
  );
  const chat = new ChatFeed(chatAssets, now);
  const emotes = yield* Effect.acquireRelease(
    Effect.sync(
      () => new ProviderEmotes(chatAssets, options.emoteFetcher, now),
    ),
    (provider) => Effect.sync(() => provider.close()),
  );
  const chatViews = yield* Effect.acquireRelease(
    Effect.sync(() => chatProjection(chat, emotes, now)),
    (views) => Effect.sync(() => views.close()),
  );

  // Only outputs that have recently projected plugin chat need a new snapshot.
  let activeUntil = 0;
  const changes = yield* chatChanges(
    [chat, emotes],
    () => now() < activeUntil,
    80,
  );
  yield* changes.pipe(
    Stream.runForEach(() => Effect.sync(options.invalidate)),
    forkLiveConsumer("Plugin chat refresh"),
  );
  return {
    chatAssets,
    chat,
    emotes,
    chatViews,
    pluginWindow: (...args: Parameters<typeof chatViews.component>) => {
      activeUntil = now() + 30_000;
      const [source, accountId] = args;
      return source.window
        ? chatViews.component(...args)
        : chatViews.latest(source.provider, accountId);
    },
  };
});

export class ChatResources extends Context.Service<
  ChatResources,
  Effect.Success<ReturnType<typeof makeChatResources>>
>()("stream3/ChatResources") {}

export const chatResourcesLayer = (
  options: Parameters<typeof makeChatResources>[0],
) => Layer.effect(ChatResources, makeChatResources(options));
