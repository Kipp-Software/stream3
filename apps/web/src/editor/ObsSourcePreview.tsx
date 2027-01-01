import * as stylex from "@stylexjs/stylex";
import { useEffect, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import {
  layerVisible,
  obsSourceFraming,
  type Overlay,
  type OverlayLayer,
} from "@stream3/contracts";
import { MediaStatus } from "../ui/MediaStatus";
import {
  sourceCrop,
  sourceViewport,
  type SourcePreview,
} from "./obs-source-preview";

/** One sequential preview loop per editor; repeated layers share frames by source UUID. */
export function useObsSourcePreviews(
  client: Stream3Client | undefined,
  overlay: Overlay,
  enabled: boolean,
  layers: readonly OverlayLayer[] = overlay.layers,
) {
  const key = JSON.stringify(
    [
      ...new Set(
        layers
          .filter(
            (layer) =>
              layer.kind === "obs-source" && layerVisible(overlay, layer),
          )
          .map((layer) =>
            layer.kind === "obs-source" ? layer.obsSource.inputUuid : "",
          )
          .filter(Boolean),
      ),
    ].slice(0, 4),
  );
  const [previews, setPreviews] = useState<Record<string, SourcePreview>>({});
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], key) ||
    !Object.is(previousInputs[2], enabled)
  ) {
    setPreviousInputs([client, key, enabled]);
    setPreviews({});
  }
  useEffect(() => {
    const ids = JSON.parse(key) as string[];
    if (!enabled || !client || !ids.length) return;
    let stopped = false;
    let index = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | undefined;
    const poll = async () => {
      if (stopped || document.hidden) return;
      const started = performance.now();
      let failed = false;
      const id = ids[index++ % ids.length]!;
      const controller = new AbortController();
      request = controller;
      try {
        const frame = await client.request(
          "/api/obs/source-preview",
          { inputUuid: id },
          { signal: controller.signal },
        );
        if (!stopped && !controller.signal.aborted)
          setPreviews((previous) => ({
            ...previous,
            [id]: { status: "ready", frame },
          }));
      } catch (error) {
        failed = true;
        if (!stopped && !controller.signal.aborted)
          setPreviews((previous) => ({
            ...previous,
            [id]: {
              status: "error",
              message:
                error instanceof Error
                  ? error.message
                  : "Source preview unavailable",
            },
          }));
      } finally {
        if (request === controller) request = undefined;
        if (!stopped && !document.hidden)
          timer = setTimeout(
            () => void poll(),
            failed
              ? 500
              : Math.max(1, 1000 / 15 - (performance.now() - started)),
          );
      }
    };
    const visibility = () => {
      clearTimeout(timer);
      if (document.hidden) {
        request?.abort();
        setPreviews({});
      } else if (!request) void poll();
    };
    document.addEventListener("visibilitychange", visibility);
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
      request?.abort();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [client, key, enabled]);
  return { frames: enabled ? previews : {}, ids: JSON.parse(key) as string[] };
}

export function ObsSourcePreview({
  layer,
  preview,
  connected,
  eligible = true,
}: {
  layer: Extract<OverlayLayer, { kind: "obs-source" }>;
  preview?: SourcePreview;
  connected: boolean;
  eligible?: boolean;
}) {
  const [failedImage, setFailedImage] = useState<string>();
  if (!layer.obsSource.inputUuid)
    return <MediaStatus>Choose a source</MediaStatus>;
  if (!connected)
    return (
      <MediaStatus>
        Retry the production engine to preview this source
      </MediaStatus>
    );
  if (!eligible)
    return <MediaStatus>Preview limited to 4 visible sources</MediaStatus>;
  if (!preview) return <MediaStatus>Loading source preview…</MediaStatus>;
  if (preview.status === "error")
    return (
      <MediaStatus>
        {preview.message === "Failed to render screenshot."
          ? "No image yet. Check the input in Configure shared source."
          : preview.message}
      </MediaStatus>
    );
  const framing = layer.obsSource.framing
    ? obsSourceFraming(preview.frame, layer)
    : undefined;
  if (layer.obsSource.framing && !framing)
    return <MediaStatus>Framing leaves no source image</MediaStatus>;
  const box = sourceCrop(preview.frame, framing?.crop ?? layer.obsSource.crop);
  if (!box) return <MediaStatus>Crop leaves no source image</MediaStatus>;
  if (failedImage === preview.frame.image)
    return <MediaStatus>Source preview failed to load</MediaStatus>;
  const viewport = framing
    ? {
        width: (100 * framing.width) / layer.width,
        height: (100 * framing.height) / layer.height,
        left: (100 * framing.x) / layer.width,
        top: (100 * framing.y) / layer.height,
      }
    : sourceViewport(preview.frame, layer);
  return (
    <div {...stylex.props(styles.clip)}>
      <div
        {...stylex.props(
          styles.viewport,
          styles.image(
            viewport.width,
            viewport.height,
            viewport.left,
            viewport.top,
          ),
        )}
      >
        <img
          src={preview.frame.image}
          alt={layer.obsSource.inputName}
          draggable={false}
          onError={() => setFailedImage(preview.frame.image)}
          {...stylex.props(
            styles.image(box.width, box.height, box.left, box.top),
          )}
        />
      </div>
    </div>
  );
}
const styles = stylex.create({
  clip: {
    position: "absolute",
    inset: 0,
    overflow: "hidden",
    pointerEvents: "none",
  },
  viewport: { overflow: "hidden" },
  image: (width: number, height: number, left: number, top: number) => ({
    position: "absolute",
    width: `${width}%`,
    height: `${height}%`,
    left: `${left}%`,
    top: `${top}%`,
    maxWidth: "none",
  }),
});
