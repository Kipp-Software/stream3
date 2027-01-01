import * as Schema from "effect/Schema";
import {
  visualSourceKind,
  productionLimits,
  layerVisible,
  obsGraphicsBands,
  obsSourceFraming,
  type Overlay,
} from "@stream3/contracts";
import type { ObsRequests } from "./client.ts";
import { prepareMediaFrame } from "./source-bridge.ts";

const directPlacementSchema = Schema.Struct({
  sceneUuid: Schema.String,
  anchorSceneItemId: Schema.Int,
  bands: Schema.optional(
    Schema.Array(
      Schema.Struct({
        after: Schema.String,
        sceneItemId: Schema.Int,
        inputUuid: Schema.String,
      }),
    ).check(Schema.isMaxLength(160)),
  ),
  items: Schema.Array(
    Schema.Struct({
      layerId: Schema.String,
      adopted: Schema.optional(Schema.Boolean),
      sceneItemId: Schema.Int,
      inputUuid: Schema.String,
    }),
  ).check(Schema.isMaxLength(160)),
});
const markerKey = "stream3Composition";
type DirectPlacement = Schema.Schema.Type<typeof directPlacementSchema>;
const directMarkerSchema = Schema.Struct({
  mode: Schema.Literal("direct"),
  placements: Schema.Array(directPlacementSchema).check(
    Schema.isMaxLength(160),
  ),
});
export type DirectCompositionMarker = Schema.Schema.Type<
  typeof directMarkerSchema
>;
export type DirectCompositionTarget = {
  sceneName: string;
  sceneUuid: string;
  sceneItemId: number;
};
export function compositionMarker(
  settings: Record<string, unknown>,
): DirectCompositionMarker | undefined {
  return settings[markerKey] === undefined
    ? undefined
    : Schema.decodeUnknownSync(directMarkerSchema)(settings[markerKey]);
}
export function sourceBindings(
  overlay: Overlay,
  inputs: readonly Record<string, unknown>[],
) {
  const selected = overlay.layers
    .filter((layer) => layer.kind === "obs-source")
    .flatMap((layer) => {
      const source = inputs.find(
        (input) => input.inputUuid === layer.obsSource.inputUuid,
      );
      // A deleted or not-yet-selected input leaves an empty native slot.
      // Keep the layer in the document so it can be connected later.
      if (!source) return [];
      if (
        !visualSourceKind(source.inputKind) ||
        typeof source.inputName !== "string"
      )
        throw new Error(
          `Choose an available source for “${layer.name}” before publishing.`,
        );
      return [{ layer, sourceName: source.inputName }];
    });
  return selected;
}

type SourceBinding = ReturnType<typeof sourceBindings>[number];
type SceneItem = Record<string, unknown>;
const present = (
  items: readonly SceneItem[],
  item: { sceneItemId: number; inputUuid: string },
) =>
  items.some(
    (actual) =>
      actual.sceneItemId === item.sceneItemId &&
      actual.sourceUuid === item.inputUuid,
  );

/** Validate the complete ownership delta before creating or changing any placements. */
export function planComposition(
  overlay: Overlay,
  selected: readonly SourceBinding[],
  marker: DirectPlacement,
  sceneItems: readonly SceneItem[],
  url: unknown,
) {
  if (typeof url !== "string")
    throw new Error("The overlay Browser Source URL is missing.");
  const baseUrl = new URL(url);
  const sources = selected.map((binding) => {
    const item = marker.items.find(
      (item) =>
        item.layerId === binding.layer.id &&
        item.inputUuid === binding.layer.obsSource.inputUuid,
    );
    if (item && !present(sceneItems, item))
      throw new Error(
        `The managed placement for “${binding.layer.name}” changed. Restore it before publishing.`,
      );
    return { ...binding, item };
  });
  const bands = obsGraphicsBands(overlay)
    .filter((band) => band.after)
    .map((band) => {
      const item = marker.bands?.find((item) => item.after === band.after);
      if (item && !present(sceneItems, item))
        throw new Error(
          "A managed graphics placement changed. Restore it before publishing.",
        );
      return { ...band, item };
    });
  // Newly created identities are durably marked before stale ones are removed.
  if (
    marker.items.length + sources.filter((source) => !source.item).length >
    160
  )
    throw new Error(
      "Composition capacity reached. Restore the previous source layout and publish before adding sources.",
    );
  if (
    (marker.bands?.length ?? 0) + bands.filter((band) => !band.item).length >
    160
  )
    throw new Error("Graphics composition capacity reached.");
  return { sources, bands, baseUrl };
}

function sourcePlacement(
  layer: SourceBinding["layer"],
  transform: Record<string, unknown>,
) {
  const { sourceWidth: width, sourceHeight: height } = transform;
  if (
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0
  )
    throw new Error(
      `The production engine has no image for “${layer.name}”. Open Configure shared source and check the selected display, device or file.`,
    );
  const { left, top, right, bottom } = layer.obsSource.crop;
  if (width <= left + right || height <= top + bottom)
    throw new Error(
      `Crop for “${layer.name}” leaves no source image. Check the source resolution and crop.`,
    );
  const framing = obsSourceFraming({ width, height }, layer);
  if (!framing)
    throw new Error(
      `Framing for “${layer.name}” leaves no source image. Reduce zoom or adjust crop.`,
    );
  return framing;
}

/** Project the overlay's coordinates through its existing browser placement.
 * Cropping happens in unrotated source coordinates; only then is the affine map applied.
 */
export function directPlacementProjection(
  overlay: Pick<Overlay, "width" | "height">,
  transform: Record<string, unknown>,
) {
  const number = (key: string, fallback: number) => {
    const value =
      transform[key] === undefined ? fallback : Number(transform[key]);
    if (!Number.isFinite(value))
      throw new Error(
        "The overlay placement has an invalid transform. Reset its transform before publishing.",
      );
    return value;
  };
  const scaleX = number("scaleX", 1),
    scaleY = number("scaleY", 1);
  if (
    scaleX <= 0 ||
    scaleY <= 0 ||
    (transform.boundsType !== undefined &&
      transform.boundsType !== "OBS_BOUNDS_NONE")
  )
    throw new Error(
      "The overlay placement uses bounds or flipping. Reset its bounding-box type to No bounds and remove flipping before publishing sources.",
    );
  const cropLeft = number("cropLeft", 0),
    cropTop = number("cropTop", 0),
    cropRight = number("cropRight", 0),
    cropBottom = number("cropBottom", 0);
  const width = overlay.width - cropLeft - cropRight,
    height = overlay.height - cropTop - cropBottom;
  if (
    Math.min(cropLeft, cropTop, cropRight, cropBottom) < 0 ||
    width <= 0 ||
    height <= 0
  )
    throw new Error(
      "The overlay placement crop leaves no image. Reset its crop before publishing sources.",
    );
  const alignment = number("alignment", 5),
    rotation = number("rotation", 0);
  const positionX = number("positionX", 0),
    positionY = number("positionY", 0);
  const alignX = alignment & 1 ? 0 : alignment & 2 ? 1 : 0.5;
  const alignY = alignment & 4 ? 0 : alignment & 8 ? 1 : 0.5;
  const radians = (rotation * Math.PI) / 180,
    cos = Math.cos(radians),
    sin = Math.sin(radians);
  const point = (x: number, y: number) => {
    const localX = (x - cropLeft - width * alignX) * scaleX;
    const localY = (y - cropTop - height * alignY) * scaleY;
    return {
      positionX: positionX + localX * cos - localY * sin,
      positionY: positionY + localX * sin + localY * cos,
    };
  };
  return {
    browserTransform: {
      positionX,
      positionY,
      scaleX,
      scaleY,
      rotation,
      alignment,
      cropLeft,
      cropTop,
      cropRight,
      cropBottom,
      boundsType: "OBS_BOUNDS_NONE",
    },
    source(
      layer: SourceBinding["layer"],
      framing: NonNullable<ReturnType<typeof obsSourceFraming>>,
    ) {
      const x = layer.x + framing.x,
        y = layer.y + framing.y;
      const left = Math.max(
        0,
        Math.ceil((cropLeft - x) / framing.scaleX - 1e-9),
      );
      const top = Math.max(0, Math.ceil((cropTop - y) / framing.scaleY - 1e-9));
      const right = Math.max(
        0,
        Math.ceil(
          (x + framing.width - (overlay.width - cropRight)) / framing.scaleX -
            1e-9,
        ),
      );
      const bottom = Math.max(
        0,
        Math.ceil(
          (y + framing.height - (overlay.height - cropBottom)) /
            framing.scaleY -
            1e-9,
        ),
      );
      const visible =
        framing.width > (left + right) * framing.scaleX &&
        framing.height > (top + bottom) * framing.scaleY;
      return {
        visible,
        transform: {
          ...point(
            x + (visible ? left * framing.scaleX : 0),
            y + (visible ? top * framing.scaleY : 0),
          ),
          rotation,
          alignment: 5,
          scaleX: framing.scaleX * scaleX,
          scaleY: framing.scaleY * scaleY,
          cropLeft: framing.crop.left + (visible ? left : 0),
          cropTop: framing.crop.top + (visible ? top : 0),
          cropRight: framing.crop.right + (visible ? right : 0),
          cropBottom: framing.crop.bottom + (visible ? bottom : 0),
          boundsType: "OBS_BOUNDS_NONE",
          cropToBounds: false,
        },
      };
    },
  };
}

/** Managed items occupy one contiguous block; foreign items retain their relative order. */
export function directCompositionOrder(
  items: readonly { sceneItemId: number }[],
  anchor: number,
  managed: readonly number[],
) {
  const owned = new Set(managed);
  const other = items
    .map((item) => item.sceneItemId)
    .filter((id) => !owned.has(id));
  const before = items
    .slice(
      0,
      items.findIndex((item) => item.sceneItemId === anchor),
    )
    .filter((item) => !owned.has(item.sceneItemId)).length;
  return [...other.slice(0, before), ...managed, ...other.slice(before)];
}

/** Source inputs remain user owned. Only marked scene items next to this browser anchor are edited. */
export async function reconcileComposition(
  client: ObsRequests,
  inputName: string,
  overlay: Overlay,
  target: DirectCompositionTarget,
) {
  const { sceneName, sceneUuid, sceneItemId: anchorSceneItemId } = target;
  const { inputSettings } = await client.call("GetInputSettings", {
    inputName,
  });
  const stored = compositionMarker(inputSettings);
  let direct: DirectCompositionMarker = stored ?? {
    mode: "direct",
    placements: [],
  };
  let marker = direct.placements.find(
    (placement) =>
      placement.sceneUuid === sceneUuid &&
      placement.anchorSceneItemId === anchorSceneItemId,
  ) ?? { sceneUuid, anchorSceneItemId, items: [], bands: [] };
  const { scenes } = await client.call("GetSceneList");
  if (
    !scenes.some(
      (scene) => scene.sceneName === sceneName && scene.sceneUuid === sceneUuid,
    )
  )
    throw new Error(
      "The destination scene changed. Refresh before publishing.",
    );
  const { sceneItems } = await client.call("GetSceneItemList", { sceneName });
  if (
    !sceneItems.some(
      (item) =>
        item.sceneItemId === anchorSceneItemId && item.sourceName === inputName,
    )
  )
    throw new Error(
      "The overlay placement changed. Restore it before publishing.",
    );
  const { inputs } = await client.call("GetInputList");
  const selected = sourceBindings(overlay, inputs);
  const planned = planComposition(
    overlay,
    selected,
    marker,
    sceneItems,
    inputSettings.url,
  );
  if (
    inputs.length + planned.bands.filter((band) => !band.item).length >
    productionLimits.sources
  )
    throw new Error(
      "Remove unused sources to make room for this overlay's graphics.",
    );
  if (direct.placements.length >= 160 && !direct.placements.includes(marker))
    throw new Error("Overlay placement capacity reached.");
  // A creation receipt identifies exactly one scene item, scoped to its original
  // overlay/layer. Never adopt arbitrary existing uses of the same camera.
  const candidates = planned.sources.filter(({ layer, item }) => {
    const origin = layer.obsSource.createdPlacement;
    return (
      !item &&
      origin &&
      origin.overlayId === overlay.id &&
      origin.layerId === layer.id &&
      origin.sceneUuid === sceneUuid &&
      present(sceneItems, {
        sceneItemId: origin.sceneItemId,
        inputUuid: layer.obsSource.inputUuid,
      })
    );
  });
  const adopted = new Set<string>();
  if (candidates.length) {
    const claimed = new Set<number>();
    // Another anchor may already have adopted the receipt (including after a
    // restart or a partial publication). Ownership stays with its durable marker.
    for (const input of inputs) {
      if (
        input.inputKind !== "browser_source" ||
        typeof input.inputName !== "string"
      )
        continue;
      const settings =
        input.inputName === inputName
          ? inputSettings
          : (
              await client.call("GetInputSettings", {
                inputName: input.inputName,
              })
            ).inputSettings;
      for (const placement of compositionMarker(settings)?.placements ?? []) {
        if (placement.sceneUuid !== sceneUuid) continue;
        for (const item of placement.items) claimed.add(item.sceneItemId);
      }
    }
    for (const candidate of candidates) {
      const origin = candidate.layer.obsSource.createdPlacement!;
      if (claimed.has(origin.sceneItemId)) continue;
      candidate.item = {
        adopted: true,
        layerId: candidate.layer.id,
        inputUuid: candidate.layer.obsSource.inputUuid,
        sceneItemId: origin.sceneItemId,
      };
      claimed.add(origin.sceneItemId);
      adopted.add(candidate.layer.id);
    }
  }
  const [anchor, enabled, locked] = await Promise.all([
    client.call("GetSceneItemTransform", {
      sceneName,
      sceneItemId: anchorSceneItemId,
    }),
    client.call("GetSceneItemEnabled", {
      sceneName,
      sceneItemId: anchorSceneItemId,
    }),
    client.call("GetSceneItemLocked", {
      sceneName,
      sceneItemId: anchorSceneItemId,
    }),
  ]);
  const projection = directPlacementProjection(
    overlay,
    anchor.sceneItemTransform,
  );
  // Publication can run without the editor ever having requested a preview.
  const readPlacement = async (
    layer: SourceBinding["layer"],
    sceneItemId: number,
  ) => {
    const transform = async () =>
      (await client.call("GetSceneItemTransform", { sceneName, sceneItemId }))
        .sceneItemTransform;
    let current = await transform();
    if (
      (current.sourceWidth === 0 || current.sourceHeight === 0) &&
      (await prepareMediaFrame(client, layer.obsSource.inputUuid))
    )
      current = await transform();
    return sourcePlacement(layer, current);
  };
  const existingFraming = new Map<string, ReturnType<typeof sourcePlacement>>();
  for (const { layer, item } of planned.sources) {
    if (!item) continue;
    existingFraming.set(layer.id, await readPlacement(layer, item.sceneItemId));
  }
  const save = async () => {
    const remaining = direct.placements.filter(
      (placement) =>
        placement.sceneUuid !== sceneUuid ||
        placement.anchorSceneItemId !== anchorSceneItemId,
    );
    direct = { ...direct, placements: [...remaining, marker] };
    await client.call("SetInputSettings", {
      inputName,
      inputSettings: { [markerKey]: direct },
      overlay: true,
    });
  };
  const plan = [];
  for (const { layer, sourceName, item: existing } of planned.sources) {
    let item = existing;
    if (item && adopted.has(layer.id)) {
      marker = { ...marker, items: [...marker.items, item] };
      await save();
    }
    if (!item) {
      const created = await client.call("CreateSceneItem", {
        sceneName,
        sourceName,
        sceneItemEnabled: false,
      });
      item = {
        layerId: layer.id,
        inputUuid: layer.obsSource.inputUuid,
        sceneItemId: created.sceneItemId,
      };
      marker = { ...marker, items: [...marker.items, item] };
      await save();
    }
    const framing =
      existingFraming.get(layer.id) ??
      (await readPlacement(layer, item.sceneItemId));
    plan.push({ layer, item, framing });
  }
  for (const { layer, item, framing } of plan) {
    const projected = projection.source(layer, framing);
    await client.call("SetSceneItemTransform", {
      sceneName,
      sceneItemId: item.sceneItemId,
      sceneItemTransform: projected.transform,
    });
    await client.call("SetSceneItemEnabled", {
      sceneName,
      sceneItemId: item.sceneItemId,
      sceneItemEnabled:
        enabled.sceneItemEnabled &&
        projected.visible &&
        layerVisible(overlay, layer),
    });
    await client.call("SetSceneItemLocked", {
      sceneName,
      sceneItemId: item.sceneItemId,
      sceneItemLocked: locked.sceneItemLocked,
    });
  }
  const retained = new Set(
    selected.map(({ layer }) => `${layer.id}/${layer.obsSource.inputUuid}`),
  );
  for (const item of marker.items) {
    if (retained.has(`${item.layerId}/${item.inputUuid}`)) continue;
    if (present(sceneItems, item))
      await releasePlacement(client, sceneName, item);
  }
  marker = {
    ...marker,
    items: marker.items.filter((item) =>
      retained.has(`${item.layerId}/${item.inputUuid}`),
    ),
  };
  const { baseUrl, bands } = planned;
  if (!baseUrl.searchParams.has("obs-band")) {
    baseUrl.searchParams.set("obs-band", "");
    await client.call("SetInputSettings", {
      inputName,
      inputSettings: { url: baseUrl.href },
      overlay: true,
    });
  }
  for (const band of bands) {
    let item = band.item;
    if (!item) {
      const { inputs } = await client.call("GetInputList");
      const { scenes } = await client.call("GetSceneList");
      const occupied = new Set([
        ...inputs.map((input) => input.inputName),
        ...scenes.map((scene) => scene.sceneName),
      ]);
      const base = `${inputName} · Graphics`;
      let name = base;
      for (let suffix = 2; occupied.has(name); suffix++)
        name = `${base} (${suffix})`;
      const url = new URL(baseUrl.href);
      url.searchParams.set("obs-band", band.after);
      const created = await client.call("CreateInput", {
        sceneName,
        inputName: name,
        inputKind: "browser_source",
        inputSettings: {
          url: url.href,
          width: overlay.width,
          height: overlay.height,
          shutdown: false,
          reroute_audio: false,
        },
        sceneItemEnabled: false,
      });
      const { inputs: updated } = await client.call("GetInputList");
      const input = updated.find((input) => input.inputName === name);
      if (typeof input?.inputUuid !== "string")
        throw new Error(
          "The production engine did not confirm the graphics source identity.",
        );
      item = {
        after: band.after,
        sceneItemId: created.sceneItemId,
        inputUuid: input.inputUuid,
      };
      marker = { ...marker, bands: [...(marker.bands ?? []), item] };
      await save();
    }
    const url = new URL(baseUrl.href);
    url.searchParams.set("obs-band", band.after);
    const current = await client.call("GetInputSettings", {
      inputUuid: item.inputUuid,
    });
    if (current.inputSettings.url !== url.href)
      await client.call("SetInputSettings", {
        inputUuid: item.inputUuid,
        inputSettings: { url: url.href },
        overlay: true,
      });
    await client.call("SetSceneItemTransform", {
      sceneName,
      sceneItemId: item.sceneItemId,
      sceneItemTransform: projection.browserTransform,
    });
    await client.call("SetSceneItemEnabled", {
      sceneName,
      sceneItemId: item.sceneItemId,
      sceneItemEnabled: enabled.sceneItemEnabled,
    });
    await client.call("SetSceneItemLocked", {
      sceneName,
      sceneItemId: item.sceneItemId,
      sceneItemLocked: locked.sceneItemLocked,
    });
  }

  for (const item of marker.bands ?? []) {
    if (bands.some((band) => band.after === item.after)) continue;
    if (present(sceneItems, item))
      await client.call("RemoveSceneItem", {
        sceneName,
        sceneItemId: item.sceneItemId,
      });
    await removeUnusedGraphics(client, item.inputUuid);
  }
  marker = {
    ...marker,
    bands: (marker.bands ?? []).filter((item) =>
      bands.some((band) => band.after === item.after),
    ),
  };
  await save();
  const block = [anchorSceneItemId];
  for (const layer of overlay.layers) {
    if (layer.kind !== "obs-source") continue;
    const source = plan.find((entry) => entry.layer.id === layer.id);
    if (source) block.push(source.item.sceneItemId);
    const band = marker.bands?.find((band) => band.after === layer.id);
    if (band) block.push(band.sceneItemId);
  }
  const current = (await client.call("GetSceneItemList", { sceneName }))
    .sceneItems;
  const ordered = [...current].sort(
    (a, b) => Number(a.sceneItemIndex) - Number(b.sceneItemIndex),
  );
  const desired = directCompositionOrder(
    ordered.map((item) => ({ sceneItemId: Number(item.sceneItemId) })),
    anchorSceneItemId,
    block,
  );
  if (!ordered.every((item, index) => item.sceneItemId === desired[index])) {
    // First gather only our items at the top, then insert the block at its anchor.
    // Moving foreign items is unnecessary and their relative order never changes.
    for (const sceneItemId of block)
      await client.call("SetSceneItemIndex", {
        sceneName,
        sceneItemId,
        sceneItemIndex: ordered.length - 1,
      });
    const start = desired.indexOf(anchorSceneItemId);
    for (const [offset, sceneItemId] of block.entries())
      await client.call("SetSceneItemIndex", {
        sceneName,
        sceneItemId,
        sceneItemIndex: start + offset,
      });
  }
  return sceneName;
}

/** The engine destroys an input with its last placement. Return the user's
 * original placement to the library hidden and unlocked, preserving the device
 * and its settings. Only remove placements created solely for composition. */
async function releasePlacement(
  client: ObsRequests,
  sceneName: string,
  item: { sceneItemId: number; adopted?: boolean },
) {
  const key = { sceneName, sceneItemId: item.sceneItemId };
  if (!item.adopted) {
    await client.call("RemoveSceneItem", key);
    return;
  }
  await client.call("SetSceneItemEnabled", { ...key, sceneItemEnabled: false });
  await client.call("SetSceneItemLocked", { ...key, sceneItemLocked: false });
}

type SceneIdentity = { sceneName?: unknown; sceneUuid?: unknown };
async function removeDirectPlacements(
  client: ObsRequests,
  inputName: string,
  stored: DirectCompositionMarker,
  removing: readonly DirectPlacement[],
  scenes: readonly SceneIdentity[],
) {
  if (!removing.length) return;
  for (const placement of removing) {
    const scene = scenes.find(
      (scene) => scene.sceneUuid === placement.sceneUuid,
    );
    if (typeof scene?.sceneName !== "string") continue;
    const sceneName = scene.sceneName;
    const { sceneItems } = await client.call("GetSceneItemList", { sceneName });
    for (const item of [...placement.items, ...(placement.bands ?? [])]) {
      if (present(sceneItems, item))
        await releasePlacement(client, sceneName, item);
    }
  }
  for (const placement of removing)
    for (const item of placement.bands ?? [])
      await removeUnusedGraphics(client, item.inputUuid);
  await client.call("SetInputSettings", {
    inputName,
    inputSettings: {
      [markerKey]: {
        ...stored,
        placements: stored.placements.filter(
          (placement) => !removing.includes(placement),
        ),
      },
    },
    overlay: true,
  });
}

/** Remove only ownership-matched items; preserve browser anchors and reused graphics inputs. */
export async function removeDirectComposition(
  client: ObsRequests,
  inputName: string,
  target?: DirectCompositionTarget,
) {
  const { inputSettings } = await client.call("GetInputSettings", {
    inputName,
  });
  const stored = compositionMarker(inputSettings);
  if (!stored) return;
  const { scenes } = await client.call("GetSceneList");
  const removing = stored.placements.filter(
    (placement) =>
      !target ||
      (placement.sceneUuid === target.sceneUuid &&
        placement.anchorSceneItemId === target.sceneItemId),
  );
  await removeDirectPlacements(client, inputName, stored, removing, scenes);
}

/** A deleted browser anchor must not leave duplicate native sources on the next installation. */
export async function pruneDirectComposition(
  client: ObsRequests,
  inputName: string,
) {
  const { inputSettings } = await client.call("GetInputSettings", {
    inputName,
  });
  const stored = compositionMarker(inputSettings);
  if (!stored) return;
  const { scenes } = await client.call("GetSceneList");
  const items = new Map<string, readonly SceneItem[]>();
  const removing: DirectPlacement[] = [];
  for (const placement of stored.placements) {
    const scene = scenes.find(
      (scene) => scene.sceneUuid === placement.sceneUuid,
    );
    if (typeof scene?.sceneName !== "string") {
      removing.push(placement);
      continue;
    }
    let sceneItems = items.get(placement.sceneUuid);
    if (!sceneItems) {
      sceneItems = (
        await client.call("GetSceneItemList", { sceneName: scene.sceneName })
      ).sceneItems;
      items.set(placement.sceneUuid, sceneItems);
    }
    if (
      !sceneItems.some(
        (item) =>
          item.sceneItemId === placement.anchorSceneItemId &&
          item.sourceName === inputName,
      )
    )
      removing.push(placement);
  }
  await removeDirectPlacements(client, inputName, stored, removing, scenes);
}

/** Retain any graphics input the user has explicitly reused outside the managed scene. */
export async function removeUnusedGraphics(
  client: ObsRequests,
  inputUuid: string,
) {
  const { scenes } = await client.call("GetSceneList");
  const visited = new Set<string>();
  const used = async (sceneName: string, group = false): Promise<boolean> => {
    if (visited.has(sceneName)) return false;
    visited.add(sceneName);
    const { sceneItems } = await client.call(
      group ? "GetGroupSceneItemList" : "GetSceneItemList",
      { sceneName },
    );
    for (const item of sceneItems) {
      if (item.sourceUuid === inputUuid) return true;
      if (
        item.isGroup &&
        typeof item.sourceName === "string" &&
        (await used(item.sourceName, true))
      )
        return true;
    }
    return false;
  };
  for (const scene of scenes)
    if (typeof scene.sceneName === "string" && (await used(scene.sceneName)))
      return;
  const { inputs } = await client.call("GetInputList");
  if (inputs.some((input) => input.inputUuid === inputUuid))
    await client.call("RemoveInput", { inputUuid });
}
