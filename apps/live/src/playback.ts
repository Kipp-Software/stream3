import { forkLiveConsumer } from "@stream3/live/activation";
import { EventResources } from "@stream3/live/event-resources";
import { alertCommands } from "@stream3/live/alert-commands";
import { layerVisible } from "@stream3/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import type { makePublications } from "./publications.ts";
import { LiveViews } from "./views.ts";

/** Playback owns its clock, retries and one coalescing signal. Recover before
 * accepting traffic. Pending deliveries and their order are always read from SQL. */
const makePlayback = Effect.fn(function* ({
  playback,
  list,
}: Pick<
  Effect.Success<ReturnType<typeof makePublications>>,
  "playback" | "list"
>) {
  const { events } = yield* EventResources;
  const views = yield* LiveViews;
  const wake = yield* Queue.sliding<void>(1);
  const signal = () => {
    Queue.offerUnsafe(wake, undefined);
  };
  let error: string | null = null;
  yield* Effect.acquireRelease(
    Effect.sync(() =>
      events.subscribe(() => {
        signal();
        views.activity();
      }),
    ),
    (remove) => Effect.sync(remove),
  );
  yield* playback.recover();
  const tick = Effect.gen(function* () {
    const result = yield* playback.tick();
    if (error || result.changed) {
      error = null;
      views.playback();
    }
    if (result.waitMs === null) yield* Queue.take(wake);
    else yield* Effect.raceFirst(Queue.take(wake), Effect.sleep(result.waitMs));
  });
  yield* Effect.forever(tick).pipe(
    forkLiveConsumer("Alert playback", (message) => {
      error = message;
      views.playback();
    }),
  );
  const commands = alertCommands({
    playback,
    events,
    wake: signal,
    overlays: () =>
      list().pipe(
        Effect.map((overlays) =>
          overlays.map((overlay) => ({
            id: overlay.id,
            publishedAlerts: overlay.layers
              .filter(
                (layer) =>
                  layer.kind === "alert" && layerVisible(overlay, layer),
              )
              .map((layer) => ({
                ...layer.alert,
                event: layer.alert?.event ?? "all",
                layerId: layer.id,
                layerName: layer.name,
              })),
          })),
        ),
      ),
  });
  return {
    signal,
    execute: commands.execute,
    snapshot: (id?: string) =>
      playback
        .snapshot(id)
        .pipe(Effect.map((snapshot) => ({ ...snapshot, error }))),
  };
});
export const Playback =
  Context.Service<Effect.Success<ReturnType<typeof makePlayback>>>(
    "stream3/Playback",
  );
export const playbackLayer = (
  publications: Parameters<typeof makePlayback>[0],
) => Layer.effect(Playback, makePlayback(publications));
