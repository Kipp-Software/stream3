import { overlayMetricProjection, type Broadcast } from "@stream3/contracts";
import { EventResources } from "@stream3/live/event-resources";
import { Metrics } from "@stream3/live/metrics/service";
import { outputWidgets } from "@stream3/live/overlay-widgets";
import type { makePlugins } from "@stream3/live/plugins/service";
import { RequestError } from "@stream3/workflows/errors";
import * as Effect from "effect/Effect";
import { Playback } from "./playback.ts";
import type { makePublications } from "./publications.ts";

// Each subscription owns its projection cache. Credentials are checked on
// every poll, every shared refresh and again before the transport responds.
export const makeOutput = Effect.fn(function* (
  publications: Pick<
    Effect.Success<ReturnType<typeof makePublications>>,
    "current"
  >,
  plugins: Pick<Effect.Success<ReturnType<typeof makePlugins>>, "read">,
) {
  const { orm } = yield* EventResources;
  const metrics = yield* Metrics;
  const playback = yield* Playback;
  return (overlayId: string, token: string) => {
    const projectMetrics = overlayMetricProjection();
    const authorize = Effect.gen(function* () {
      const row = yield* publications.current(overlayId);
      if (!row?.publication || row.publication.token !== token)
        return yield* Effect.fail(new RequestError("Output unavailable", 401));
      return { publication: row.publication, generation: row.generation };
    });
    const snapshot = Effect.fn(function* (observeChat: () => void) {
      const { publication, generation } = yield* authorize;
      const { overlay, revision, version } = publication;
      const readings = yield* metrics.snapshot;
      return {
        overlay,
        revision,
        version,
        activity: [],
        pluginData: yield* plugins.read(overlay, observeChat),
        widgets: yield* outputWidgets(orm, overlay, generation),
        metrics: projectMetrics(overlay, readings),
        alertPlayback: yield* playback.snapshot(overlayId),
      } satisfies Broadcast;
    });
    return { authorize, snapshot };
  };
});
