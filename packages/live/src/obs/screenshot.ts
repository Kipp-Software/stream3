import * as Schema from "effect/Schema";
import {
  obsScreenshotDirectoryFamily,
  obsScreenshotPath,
  type AutomationObsScreenshot,
  type AutomationFields,
} from "@stream3/contracts";
import type { ObsRequests } from "./client.ts";
import {
  acknowledgedObsCommand,
  ObsAutomationError,
} from "./automation-command.ts";

const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const versionSchema = Schema.Struct({
  platform: Schema.optional(text(64)),
  supportedImageFormats: Schema.Array(text(32)).check(Schema.isMaxLength(128)),
  availableRequests: Schema.Array(text(128)).check(Schema.isMaxLength(512)),
});
const sourceSchema = Schema.Struct({
  sourceName: text(2000),
  sourceUuid: text(200),
});
const scenesSchema = Schema.Struct({
  scenes: Schema.Array(
    Schema.Struct({ sceneName: text(2000), sceneUuid: text(200) }),
  ).check(Schema.isMaxLength(1000)),
});
const itemSchema = Schema.Struct({
  sceneItemId: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(0),
  ),
});
function fail(message: string): never {
  throw new ObsAutomationError("failure", message);
}

/** Save on the selected production computer. Return only the path and acknowledgement. */
export async function saveObsScreenshot(
  client: ObsRequests,
  operation: AutomationObsScreenshot,
  check: () => void,
  onAttempt: () => void,
  complete: (result: AutomationFields) => void,
  onRejected: (error: ObsAutomationError) => void,
  external = false,
): Promise<AutomationFields> {
  const path = obsScreenshotPath(operation);
  const version = Schema.decodeUnknownSync(versionSchema)(
    await client.call("GetVersion"),
  );
  check();
  // Live and the native engine share one filesystem. A named OBS target
  // may be on a different OS and is responsible for writing its own file.
  const platform = external ? version.platform : undefined;
  if (
    external &&
    (!platform ||
      !["windows", "macos", "ubuntu", "arch", "cachyos", "nixos"].includes(
        platform,
      ))
  )
    fail("OBS did not report a supported platform for saving screenshots.");
  const windows = external
    ? platform === "windows"
    : process.platform === "win32";
  const family = windows ? "windows" : "posix";
  if (family !== obsScreenshotDirectoryFamily(operation.directory))
    fail(
      "The screenshot directory does not match the selected computer's path format.",
    );
  const requests =
    operation.target.type === "scene"
      ? ["GetSceneList", "SaveSourceScreenshot"]
      : ["GetSceneItemId", "GetSceneItemSource", "SaveSourceScreenshot"];
  if (requests.some((request) => !version.availableRequests.includes(request)))
    fail("The production engine cannot capture this target. Update stream3.");
  const format = version.supportedImageFormats.includes(operation.format)
    ? operation.format
    : operation.format === "jpg" &&
        version.supportedImageFormats.includes("jpeg")
      ? "jpeg"
      : undefined;
  if (!format)
    fail(
      "The production engine does not support the selected screenshot format.",
    );
  let sourceUuid: string;
  if (operation.target.type === "scene") {
    const response = Schema.decodeUnknownSync(scenesSchema)(
      await client.call("GetSceneList"),
    );
    check();
    const scene = response.scenes.find(
      (entry) => entry.sceneName === operation.target.scene,
    );
    if (!scene)
      fail("The screenshot scene is unavailable. Select a current scene.");
    sourceUuid = scene.sceneUuid;
  } else {
    const item = Schema.decodeUnknownSync(itemSchema)(
      await client.call("GetSceneItemId", {
        sceneName: operation.target.scene,
        sourceName: operation.target.name,
      }),
    );
    check();
    const source = Schema.decodeUnknownSync(sourceSchema)(
      await client.call("GetSceneItemSource", {
        sceneName: operation.target.scene,
        sceneItemId: item.sceneItemId,
      }),
    );
    check();
    if (source.sourceName !== operation.target.name)
      fail(
        "The screenshot source changed during preparation. Select the source again.",
      );
    sourceUuid = source.sourceUuid;
  }
  const result = { acknowledged: true, screenshot_file: path };
  await acknowledgedObsCommand(
    (attempt) =>
      client.call(
        "SaveSourceScreenshot",
        {
          sourceUuid,
          imageFormat: format,
          imageFilePath: path,
          ...(operation.size === "original"
            ? {}
            : operation.size === "fit-width"
              ? { imageWidth: operation.width }
              : operation.size === "fit-height"
                ? { imageHeight: operation.height }
                : {
                    imageWidth: operation.width,
                    imageHeight: operation.height,
                  }),
          imageCompressionQuality: operation.quality,
        },
        attempt,
      ),
    check,
    "The production engine rejected the screenshot save. Check the source, existing destination directory and stream3 file permissions.",
    onAttempt,
    () => complete(result),
    onRejected,
  );
  return result;
}
