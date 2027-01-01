import type {
  Broadcast,
  LiveState,
  RemoteState,
  SyncCursor,
} from "@stream3/contracts";
import { rendererHealth } from "@stream3/live/renderer-health";
import { browserTests } from "./browser-tests.ts";
import { subscriptionPool } from "@stream3/live/subscription-pool";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Reactivity from "effect/reactivity/Reactivity";

// The host owns one key registry. Only the bounded subscription pools own
// readers, cursors and patches. Never enqueue per-client snapshots here.
const makeViews = Effect.gen(function* () {
  const keys = yield* Reactivity.make;
  const studio = subscriptionPool<LiveState>();
  const remote = subscriptionPool<RemoteState>();
  const output = subscriptionPool<Broadcast>({ immutable: true });
  let pluginRevision = 0;
  const releaseStudio = keys.registerUnsafe(
    [
      "host",
      "studio",
      "activity",
      "metrics",
      "playback",
      "plugins",
      "publication",
      "widgets",
    ],
    studio.invalidate,
  );
  const releaseRemote = keys.registerUnsafe(
    ["host", "activity"],
    remote.invalidate,
  );
  const releaseOutput = keys.registerUnsafe(
    ["activity", "metrics", "playback", "plugins"],
    output.invalidate,
  );
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      releaseStudio();
      releaseRemote();
      releaseOutput();
      output.close();
      studio.close();
      remote.close();
    }),
  );

  // Credential scope and invalidation scope are independent. An overlay ID
  // can have several credential generations awaiting a final authority check.
  const overlay = (id: string) => "overlay:" + id;
  const browserKey = (id: string) => "browser:" + id;
  const health = yield* Effect.acquireDisposable(
    Effect.sync(() => rendererHealth(() => keys.invalidateUnsafe(["studio"]))),
  );
  const browser = yield* Effect.acquireDisposable(
    Effect.sync(() =>
      browserTests(health, (id) => keys.invalidateUnsafe([browserKey(id)])),
    ),
  );
  return {
    health,
    browser,
    studio,
    remote,
    pollOutput: (
      id: string,
      token: string,
      read: (
        signal: AbortSignal,
        observeChat: () => void,
      ) => Promise<Broadcast>,
      cursor?: SyncCursor,
      waitMs?: number,
      signal?: AbortSignal,
      manual = false,
    ) => {
      // Demand belongs to this credential's current projection. Subscribe as
      // the first chat input is read, before another asynchronous layer can yield.
      let watchChat: (() => void) | undefined;
      let releaseChat: (() => void) | undefined;
      return output.poll(
        JSON.stringify([id, token, manual]),
        async (shared) => {
          let usesChat = false;
          const value = await read(shared, () => {
            usesChat = true;
            if (!shared.aborted) watchChat?.();
          });
          if (!shared.aborted && !usesChat) {
            releaseChat?.();
            releaseChat = undefined;
          }
          return manual
            ? { ...value, browserTest: browser.snapshot(id) }
            : value;
        },
        cursor,
        waitMs,
        signal,
        (invalidate) => {
          const release = keys.registerUnsafe(
            manual ? [overlay(id), browserKey(id)] : [overlay(id)],
            invalidate,
          );
          watchChat = () => {
            releaseChat ??= keys.registerUnsafe(["chat"], invalidate);
          };
          return () => {
            watchChat = undefined;
            releaseChat?.();
            release();
          };
        },
      );
    },
    host: () => keys.invalidateUnsafe(["host"]),
    studioOnly: () => keys.invalidateUnsafe(["studio"]),
    chat: () => keys.invalidateUnsafe(["chat"]),
    // Studio fetches draft plugin data separately. Advance its cursor even
    // when the rest of the Live snapshot is unchanged.
    get pluginRevision() {
      return pluginRevision;
    },
    plugins: () => {
      pluginRevision++;
      keys.invalidateUnsafe(["plugins"]);
    },
    metrics: () => keys.invalidateUnsafe(["metrics"]),
    activity: () => keys.invalidateUnsafe(["activity"]),
    playback: () => keys.invalidateUnsafe(["playback"]),
    publication: (id: string) => {
      browser.clear(id);
      keys.invalidateUnsafe(["publication", overlay(id)]);
    },
    widgets: (id: string) => keys.invalidateUnsafe(["widgets", overlay(id)]),
  };
});
export const LiveViews =
  Context.Service<Effect.Success<typeof makeViews>>("stream3/LiveViews");
export const viewsLayer = Layer.effect(LiveViews, makeViews);
