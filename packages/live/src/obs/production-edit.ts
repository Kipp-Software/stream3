import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
import {
  isLoopback,
  productionLimits,
  sourceRectLimit,
  validSourceRect,
  SourceGeometrySchema,
  type SourceGeometry,
  type SourceRect,
  type ApiInput,
} from "@stream3/contracts";
import type { ObsRequests } from "./client.ts";
import { compositionMarker } from "./composition.ts";

const conflict = (message: string) => new RequestError(message, 409);
const scene = Schema.Struct({
  sceneUuid: Schema.NonEmptyString,
  sceneName: Schema.NonEmptyString,
});
const decodeScenes = Schema.decodeUnknownSync(
  Schema.Struct({
    currentProgramSceneUuid: Schema.NonEmptyString,
    scenes: Schema.Array(scene).check(
      Schema.isMaxLength(productionLimits.scenes),
    ),
  }),
);
const decodeInputs = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      inputUuid: Schema.NonEmptyString,
      inputName: Schema.NonEmptyString,
      inputKind: Schema.NonEmptyString,
    }),
  ).check(Schema.isMaxLength(productionLimits.sources)),
);
const decodeItems = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      sourceUuid: Schema.NonEmptyString,
      sceneItemId: Schema.Int,
    }),
  ).check(Schema.isMaxLength(1024)),
);

async function scenes(client: ObsRequests) {
  return decodeScenes(await client.call("GetSceneList"));
}

/** The frontend list can lag a successful native command. Only repeat the
 * observation, never the mutation, and require identity as well as name. */
async function confirmScene(
  client: ObsRequests,
  sceneUuid: string,
  expectedName: string | null,
) {
  const deadline = performance.now() + 1000;
  for (;;) {
    const { scenes: list } = await scenes(client);
    const current = list.find((item) => item.sceneUuid === sceneUuid);
    if (expectedName === null ? !current : current?.sceneName === expectedName)
      return;
    if (performance.now() >= deadline)
      throw conflict(
        "The scene change could not be confirmed. Refresh scenes.",
      );
    await delay(50);
  }
}

async function inactive(client: ObsRequests, sourceUuid: string) {
  const current = await client.call("GetSourceActive", { sourceUuid });
  if (current.videoActive !== false)
    throw conflict(
      "This source or scene is on program. Switch scenes before removing it.",
    );
}

function checkScene(
  list: ReadonlyArray<typeof scene.Type>,
  request: ApiInput<"/api/obs/scene-remove">,
) {
  if (
    !list.some(
      (item) =>
        item.sceneUuid === request.sceneUuid &&
        item.sceneName === request.expectedName,
    )
  )
    throw conflict("The scene changed. Refresh scenes before trying again.");
}

export async function createScene(
  client: ObsRequests,
  { name }: ApiInput<"/api/obs/scene-create">,
) {
  const sceneName = name.trim();
  const { scenes: list } = await scenes(client);
  if (list.length >= productionLimits.scenes)
    throw conflict("Remove an unused scene before adding another.");
  if (list.some((item) => item.sceneName === sceneName))
    throw conflict("Choose an unused scene name.");
  const { sceneUuid } = await client.call("CreateScene", { sceneName });
  await confirmScene(client, sceneUuid, sceneName);
}

export async function renameScene(
  client: ObsRequests,
  request: ApiInput<"/api/obs/scene-rename">,
) {
  const { sceneUuid, name } = request;
  const newSceneName = name.trim();
  const { scenes: list } = await scenes(client);
  checkScene(list, request);
  if (newSceneName === request.expectedName) return;
  if (list.some((item) => item.sceneName === newSceneName))
    throw conflict("Choose an unused scene name.");
  await client.call("SetSceneName", { sceneUuid, newSceneName });
  await confirmScene(client, sceneUuid, newSceneName);
}

/** Include groups, nested scenes and hidden items. Never infer absence after a failed read. */
async function unused(client: ObsRequests, uuid: string) {
  const { scenes: list } = await scenes(client);
  const { groups } = await client.call("GetGroupList");
  if (groups.length + list.length > productionLimits.containers)
    throw conflict("The source library is too large to check for references.");
  const check = (items: unknown) => {
    if (decodeItems(items).some((item) => item.sourceUuid === uuid))
      throw conflict("Remove this item from its scenes and groups first.");
  };
  for (const { sceneUuid } of list)
    check((await client.call("GetSceneItemList", { sceneUuid })).sceneItems);
  for (const sceneName of groups)
    check(
      (await client.call("GetGroupSceneItemList", { sceneName })).sceneItems,
    );
}

async function checkedScene(client: ObsRequests, sceneUuid: string) {
  const current = await scenes(client);
  if (sceneUuid === current.currentProgramSceneUuid)
    throw conflict(
      "Switch away from this scene before removing it or any of its sources.",
    );
  if (!current.scenes.some((item) => item.sceneUuid === sceneUuid))
    throw conflict("This scene is no longer available.");
  await inactive(client, sceneUuid);
  const items = decodeItems(
    (await client.call("GetSceneItemList", { sceneUuid })).sceneItems,
  );
  return { items, list: current.scenes };
}

export async function removeScene(
  client: ObsRequests,
  request: ApiInput<"/api/obs/scene-remove">,
) {
  const { sceneUuid } = request;
  await unused(client, sceneUuid);
  const { items, list } = await checkedScene(client, sceneUuid);
  checkScene(list, request);
  if (list.length <= 1) throw conflict("Keep at least one scene.");
  if (items.length) throw conflict("Remove the sources from this scene first.");
  await client.call("RemoveScene", { sceneUuid });
  await confirmScene(client, sceneUuid, null);
}

const inputs = async (client: ObsRequests) =>
  decodeInputs((await client.call("GetInputList")).inputs);

function publishedUrl(url: unknown) {
  if (typeof url !== "string" || !URL.canParse(url)) return false;
  const parsed = new URL(url);
  return (
    isLoopback(parsed) &&
    parsed.pathname === "/overlay" &&
    parsed.searchParams.has("overlay")
  );
}

/** Managed graphics, anchors and adopted camera placements must go through
 * publication or explicit detachment to keep ownership receipts coherent. */
async function assertManual(
  client: ObsRequests,
  inputUuid: string,
  placement?: ApiInput<"/api/obs/source-unplace">,
) {
  const all = await inputs(client);
  const input = all.find((item) => item.inputUuid === inputUuid);
  if (!input) throw conflict("This source is no longer available.");
  for (const item of all) {
    if (item.inputKind !== "browser_source") continue;
    const { inputSettings } = await client.call("GetInputSettings", {
      inputUuid: item.inputUuid,
    });
    const marker = compositionMarker(inputSettings);
    if (
      (item.inputUuid === inputUuid &&
        (marker || publishedUrl(inputSettings.url))) ||
      marker?.placements.some(
        (target) =>
          (!placement || target.sceneUuid === placement.sceneUuid) &&
          [...target.items, ...(target.bands ?? [])].some(
            (owned) =>
              owned.inputUuid === inputUuid &&
              (!placement || owned.sceneItemId === placement.sceneItemId),
          ),
      )
    )
      throw conflict(
        "This item belongs to a published overlay. Remove it in the overlay editor or detach the overlay first.",
      );
  }
  return input;
}

export async function renameSource(
  client: ObsRequests,
  { inputUuid, expectedName, name }: ApiInput<"/api/obs/source-rename">,
) {
  const newInputName = name.trim();
  const input = await assertManual(client, inputUuid);
  if (input.inputName !== expectedName)
    throw conflict(
      "The source changed. Refresh the library before renaming it.",
    );
  if (newInputName === input.inputName) return;
  await client.call("SetInputName", { inputUuid, newInputName });
  if (
    !(await inputs(client)).some(
      (item) => item.inputUuid === inputUuid && item.inputName === newInputName,
    )
  )
    throw conflict(
      "The new name could not be confirmed. Refresh the source library.",
    );
}

export async function setPlacement(
  client: ObsRequests,
  {
    sceneUuid,
    inputUuid,
    sceneItemId,
    group,
    enabled,
  }: ApiInput<"/api/obs/source-placement">,
) {
  const { sceneItems } = await client.call(
    group ? "GetGroupSceneItemList" : "GetSceneItemList",
    { sceneUuid },
  );
  if (
    !decodeItems(sceneItems).some(
      (item) =>
        item.sourceUuid === inputUuid && item.sceneItemId === sceneItemId,
    )
  )
    throw conflict("This placement changed. Refresh the source library.");
  const key = { sceneUuid, sceneItemId };
  await client.call("SetSceneItemEnabled", {
    ...key,
    sceneItemEnabled: enabled,
  });
  if (
    (await client.call("GetSceneItemEnabled", key)).sceneItemEnabled !== enabled
  )
    throw conflict(
      "Visibility could not be confirmed. Refresh the source library.",
    );
}

export async function removeSource(
  client: ObsRequests,
  { inputUuid, expectedName }: ApiInput<"/api/obs/source-remove">,
) {
  await unused(client, inputUuid);
  await assertManual(client, inputUuid);
  const special = await client.call("GetSpecialInputs");
  if (Object.values(special).includes(expectedName))
    throw conflict("This device is assigned to the global audio mix.");
  await inactive(client, inputUuid);
  if (
    !(await inputs(client)).some(
      (item) => item.inputUuid === inputUuid && item.inputName === expectedName,
    )
  )
    throw conflict(
      "The source changed. Refresh the library before removing it.",
    );
  await client.call("RemoveInput", { inputUuid });
  if ((await inputs(client)).some((item) => item.inputUuid === inputUuid))
    throw conflict(
      "Removal could not be confirmed. Refresh the source library.",
    );
}

export async function unplaceSource(
  client: ObsRequests,
  request: ApiInput<"/api/obs/source-unplace">,
) {
  const { sceneUuid, sceneItemId, inputUuid } = request;
  await assertManual(client, inputUuid, request);
  const { items } = await checkedScene(client, sceneUuid);
  if (
    !items.some(
      (item) =>
        item.sceneItemId === sceneItemId && item.sourceUuid === inputUuid,
    )
  )
    throw conflict("This placement changed. Refresh the source library.");
  await client.call("RemoveSceneItem", { sceneUuid, sceneItemId });
  const current = decodeItems(
    (await client.call("GetSceneItemList", { sceneUuid })).sceneItems,
  );
  if (
    current.some(
      (item) =>
        item.sceneItemId === sceneItemId && item.sourceUuid === inputUuid,
    )
  )
    throw conflict(
      "Removal could not be confirmed. Refresh the source library.",
    );
}

/** Scaling uses native bounds, so camera resolution changes keep the framing. */
function framing(
  mode: Exclude<ApiInput<"/api/obs/source-frame">["mode"], "front" | "back">,
  width: number,
  height: number,
) {
  const reset = {
    positionX: 0,
    positionY: 0,
    alignment: 5, // Left + top.
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    cropToBounds: false,
    cropTop: 0,
    cropRight: 0,
    cropBottom: 0,
    cropLeft: 0,
    boundsType: "OBS_BOUNDS_NONE",
  };
  if (mode === "reset") return reset;
  const corner = mode !== "fit" && mode !== "fill";
  const boundsWidth = corner ? Math.round(width / 4) : width;
  const boundsHeight = corner ? Math.round(height / 4) : height;
  const margin = Math.round(height * 0.025);
  return {
    ...reset,
    positionX: !corner
      ? 0
      : mode.endsWith("right")
        ? width - boundsWidth - margin
        : margin,
    positionY: !corner
      ? 0
      : mode.startsWith("bottom")
        ? height - boundsHeight - margin
        : margin,
    boundsType:
      mode === "fill" ? "OBS_BOUNDS_SCALE_OUTER" : "OBS_BOUNDS_SCALE_INNER",
    boundsWidth,
    boundsHeight,
    boundsAlignment: 0,
  };
}

const decodePlacements = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      sourceUuid: Schema.NonEmptyString,
      sceneItemId: Schema.Int,
      sceneItemLocked: Schema.Boolean,
      sceneItemEnabled: Schema.Boolean,
      sceneItemTransform: Schema.Unknown,
    }),
  ).check(Schema.isMaxLength(1024)),
);

async function editablePlacement(
  client: ObsRequests,
  request: ApiInput<"/api/obs/source-geometry">,
) {
  const { sceneUuid, sceneItemId, inputUuid } = request;
  await assertManual(client, inputUuid, request);
  const { baseWidth, baseHeight } = await client.call("GetVideoSettings");
  if (
    ![baseWidth, baseHeight].every(
      (size) => Number.isInteger(size) && size >= 16 && size <= sourceRectLimit,
    )
  )
    throw conflict("The canvas size could not be verified.");
  const program = await scenes(client);
  if (!program.scenes.some((scene) => scene.sceneUuid === sceneUuid))
    throw conflict("This scene is no longer available.");
  const items = decodePlacements(
    (await client.call("GetSceneItemList", { sceneUuid })).sceneItems,
  );
  const item = items.find(
    (item) => item.sceneItemId === sceneItemId && item.sourceUuid === inputUuid,
  );
  if (!item)
    throw conflict("This placement changed. Refresh the source library.");
  if (item.sceneItemLocked)
    throw conflict("Unlock this placement before moving it.");
  return {
    key: { sceneUuid, sceneItemId },
    item,
    count: items.length,
    current: program.currentProgramSceneUuid === sceneUuid,
    canvas: { width: baseWidth, height: baseHeight },
  };
}

export async function frameSource(
  client: ObsRequests,
  request: ApiInput<"/api/obs/source-frame">,
) {
  const { mode } = request;
  const { key, count, canvas } = await editablePlacement(client, request);
  if (mode === "front" || mode === "back") {
    const sceneItemIndex = mode === "front" ? count - 1 : 0;
    await client.call("SetSceneItemIndex", { ...key, sceneItemIndex });
    const actual = await client.call("GetSceneItemIndex", key);
    if (actual.sceneItemIndex !== sceneItemIndex)
      throw conflict(
        "The new layer order could not be confirmed. Refresh the scene.",
      );
    return;
  }
  const transform = framing(mode, canvas.width, canvas.height);
  await client.call("SetSceneItemTransform", {
    ...key,
    sceneItemTransform: transform,
  });
  const { sceneItemTransform } = await client.call(
    "GetSceneItemTransform",
    key,
  );
  // Native scale fields are recomputed from source dimensions when bounds are active.
  for (const [field, value] of Object.entries(transform)) {
    if (mode !== "reset" && (field === "scaleX" || field === "scaleY"))
      continue;
    if (sceneItemTransform[field] !== value)
      throw conflict(
        "The new framing could not be confirmed. Refresh the scene.",
      );
  }
}

const finite = Schema.Number.check(Schema.isFinite());
const transform = Schema.Struct({
  positionX: finite,
  positionY: finite,
  scaleX: finite,
  scaleY: finite,
  alignment: Schema.Literal(5),
  rotation: Schema.Literal(0),
  cropTop: Schema.Literal(0),
  cropBottom: Schema.Literal(0),
  cropLeft: Schema.Literal(0),
  cropRight: Schema.Literal(0),
  cropToBounds: Schema.Literal(false),
  boundsType: Schema.Literals([
    "OBS_BOUNDS_NONE",
    "OBS_BOUNDS_STRETCH",
    "OBS_BOUNDS_SCALE_INNER",
    "OBS_BOUNDS_SCALE_OUTER",
  ]),
  boundsWidth: finite,
  boundsHeight: finite,
  boundsAlignment: Schema.Int,
  sourceWidth: Schema.Int,
  sourceHeight: Schema.Int,
});
const isTransform = Schema.is(transform);
const isSize = Schema.is(SourceGeometrySchema.fields.source);
const isRect = Schema.is(SourceGeometrySchema.fields.rect);
const unsupported = () =>
  conflict(
    "This placement uses unsupported framing. Reset the placement before adjusting its position and size.",
  );

/** Fit and fill center the image inside the native bounds. Convert the actual
 * image edges to canvas coordinates so dragging a letterboxed camera does not
 * stretch it to the entire bounds on Apply. */
function imageRect(t: typeof transform.Type): SourceRect {
  if (t.scaleX <= 0 || t.scaleY <= 0) throw unsupported();
  const { sourceWidth, sourceHeight, boundsWidth, boundsHeight } = t;
  let width = sourceWidth * t.scaleX,
    height = sourceHeight * t.scaleY;
  let x = t.positionX,
    y = t.positionY;
  if (t.boundsType !== "OBS_BOUNDS_NONE") {
    width = boundsWidth;
    height = boundsHeight;
    if (t.boundsType !== "OBS_BOUNDS_STRETCH") {
      if (t.boundsAlignment !== 0) throw unsupported();
      const scale =
        t.boundsType === "OBS_BOUNDS_SCALE_INNER" ? Math.min : Math.max;
      const ratio = scale(
        boundsWidth / sourceWidth,
        boundsHeight / sourceHeight,
      );
      width = sourceWidth * ratio;
      height = sourceHeight * ratio;
      x += (boundsWidth - width) / 2;
      y += (boundsHeight - height) / 2;
    }
  }
  const rect = {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
  if (!isRect(rect)) throw unsupported();
  return rect;
}

export async function sourceGeometry(
  client: ObsRequests,
  request: ApiInput<"/api/obs/source-geometry">,
  connection: string | null,
): Promise<SourceGeometry> {
  if (!connection)
    throw conflict("Reconnect the production engine and reopen the placement.");
  const { key, item, current, canvas } = await editablePlacement(
    client,
    request,
  );
  const t = item.sceneItemTransform;
  if (!isTransform(t)) throw unsupported();
  const source = { width: t.sourceWidth, height: t.sourceHeight };
  if (!isSize(source))
    throw conflict(
      "No video size is available. Check the source settings and show the source before adjusting its position.",
    );
  const enabled = item.sceneItemEnabled;
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        connection,
        key,
        item.sourceUuid,
        current,
        enabled,
        canvas,
        t,
      ]),
    )
    .digest("hex");
  return { canvas, source, current, enabled, rect: imageRect(t), revision };
}

export async function resizeSource(
  client: ObsRequests,
  request: ApiInput<"/api/obs/source-resize">,
  connection: string | null,
) {
  const { rect, sceneUuid, sceneItemId, revision } = request;
  const before = await sourceGeometry(client, request, connection);
  if (before.revision !== revision)
    throw conflict(
      "The scene or source changed. Reopen the placement and review its position and size.",
    );
  if (!validSourceRect(rect, before.canvas))
    throw conflict("Keep part of the source inside the canvas.");
  await client.call("SetSceneItemTransform", {
    sceneUuid,
    sceneItemId,
    sceneItemTransform: {
      ...framing("reset", before.canvas.width, before.canvas.height),
      positionX: rect.x,
      positionY: rect.y,
      boundsType: "OBS_BOUNDS_STRETCH",
      boundsAlignment: 0,
      boundsWidth: rect.width,
      boundsHeight: rect.height,
    },
  });
  const after = await sourceGeometry(client, request, connection);
  if (
    after.enabled !== before.enabled ||
    after.current !== before.current ||
    after.source.width !== before.source.width ||
    after.source.height !== before.source.height ||
    after.canvas.width !== before.canvas.width ||
    after.canvas.height !== before.canvas.height ||
    after.rect.x !== rect.x ||
    after.rect.y !== rect.y ||
    after.rect.width !== rect.width ||
    after.rect.height !== rect.height
  )
    throw conflict(
      "The new position and size could not be confirmed. Refresh the scene before editing again.",
    );
  return after;
}
