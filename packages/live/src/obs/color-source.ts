import * as Schema from "effect/Schema";
import type {
  AutomationObsOperation,
  AutomationObsColor,
} from "@stream3/contracts";
import type { ObsRequests } from "./client.ts";

export const obsColorKinds = [
  "color_source",
  "color_source_v2",
  "color_source_v3",
] as const;
/** OBS 33.0.3 RGBA bytes on supported little-endian targets, represented as unsigned JSON number. */
export function packedObsRgba(color: AutomationObsColor): number {
  if (color.mode !== "fixed" || !/^#[0-9a-fA-F]{8}$/.test(color.rgba))
    throw new Error("Resolve an eight-digit RGBA color before dispatch.");
  const channels = [1, 3, 5, 7].map((offset) =>
    Number.parseInt(color.rgba.slice(offset, offset + 2), 16),
  );
  return (
    channels[0] +
    channels[1] * 256 +
    channels[2] * 65536 +
    channels[3] * 16777216
  );
}
const selectedSource = Schema.Struct({
  sourceName: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(2000),
  ),
  sourceUuid: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(200),
  ),
});
const selectedKind = Schema.Struct({
  inputKind: Schema.Literals(obsColorKinds),
});

/** Membership is checked during preparation; the captured shared input UUID owns the setting. */
export async function prepareColorSettings(
  client: ObsRequests,
  operation: Extract<AutomationObsOperation, { type: "color-source" }>,
  sceneItemId: number,
  color: number,
  check: () => void,
) {
  const source = Schema.decodeUnknownSync(selectedSource)(
    await client.call("GetSceneItemSource", {
      sceneName: operation.scene,
      sceneItemId,
    }),
  );
  check();
  if (source.sourceName !== operation.name)
    throw new Error("Selected source changed during preparation.");
  // Decode only kind; raw settings never become a trace or result.
  Schema.decodeUnknownSync(selectedKind)(
    await client.call("GetInputSettings", { inputUuid: source.sourceUuid }),
  );
  check();
  return {
    inputUuid: source.sourceUuid,
    inputSettings: { color },
    overlay: true,
  };
}
