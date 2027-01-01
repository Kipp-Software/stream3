import * as Schema from "effect/Schema";
import {
  AutomationRuntimeFieldsSchema,
  automationValueLimits,
} from "../automation/automation-value";

/** Only scene, filter and mixer operations may use the generic request path.
 * Output, credential, native bridge, profile, dialog, file and capture controls
 * require their dedicated owners. New protocol methods are unavailable by default. */
export const obsAllowedRequestNames = [
  "GetVersion",
  "GetStats",
  "GetVideoSettings",
  "GetSceneList",
  "GetGroupList",
  "GetCurrentProgramScene",
  "GetCurrentPreviewScene",
  "GetSceneItemList",
  "GetGroupSceneItemList",
  "GetSceneItemId",
  "GetSceneItemSource",
  "GetSceneItemEnabled",
  "GetSceneItemLocked",
  "GetSceneItemTransform",
  "GetSceneItemIndex",
  "GetSceneItemBlendMode",
  "GetStudioModeEnabled",
  "GetSceneTransitionList",
  "GetCurrentSceneTransition",
  "GetCurrentSceneTransitionCursor",
  "GetInputList",
  "GetInputKindList",
  "GetInputMute",
  "GetInputVolume",
  "GetInputAudioBalance",
  "GetInputAudioSyncOffset",
  "GetInputAudioMonitorType",
  "GetInputAudioTracks",
  "GetSourceActive",
  "GetSourceFilterList",
  "GetSourceFilter",
  "GetSourceFilterKindList",
  "GetMediaInputStatus",
  "GetReplayBufferStatus",
  "GetStreamStatus",
  "GetRecordStatus",
  "SetInputMute",
  "SetInputVolume",
  "SetInputAudioBalance",
  "SetInputAudioSyncOffset",
  "SetInputAudioMonitorType",
  "SetInputAudioTracks",
  "SetSourceFilterEnabled",
  "SetSourceFilterIndex",
  "SetSourceFilterSettings",
  "SetSceneItemEnabled",
  "SetSceneItemLocked",
  "SetSceneItemTransform",
  "SetSceneItemIndex",
  "SetSceneItemBlendMode",
  "SetCurrentSceneTransitionDuration",
  "SetCurrentSceneTransition",
  "SetCurrentProgramScene",
  "SetCurrentPreviewScene",
  "SetMediaInputCursor",
  "OffsetMediaInputCursor",
  "TriggerMediaInputAction",
] as const;
const allowed = new Set<string>(obsAllowedRequestNames);
export const isAllowedObsRequest = (name: string) => allowed.has(name);
export const obsCustomRequestBytes = 32768;
export const ObsRequestSecretNameSchema = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9_-]{0,63}$/),
);
/** JSON Pointer preserves literal dots/slashes and never traverses prototypes. */
export function obsJsonPointer(pointer: string): string[] | undefined {
  if (pointer === "") return [];
  if (
    !pointer.startsWith("/") ||
    pointer.length > 8 * 201 ||
    /~(?![01])/.test(pointer)
  )
    return;
  const parts = pointer
    .slice(1)
    .split("/")
    .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"));
  return parts.length <= 8 && parts.every((part) => part.length <= 100)
    ? parts
    : undefined;
}
export function obsSelectedValue(
  value: unknown,
  parts: readonly string[],
): unknown {
  for (const part of parts) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, part))
      return;
    if (Array.isArray(value) && !/^(0|[1-9]\d*)$/.test(part)) return;
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}
const pointer = Schema.String.check(
  Schema.makeFilter((value) => obsJsonPointer(value) !== undefined),
);
const select = Schema.Record(
  Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,59}$/)),
  pointer,
).check(Schema.makeFilter((value) => Object.keys(value).length <= 32));
const secrets = Schema.Record(pointer, ObsRequestSecretNameSchema).check(
  Schema.makeFilter((value) => {
    const paths = Object.keys(value).map((path) => obsJsonPointer(path)!);
    return (
      paths.length <= 16 &&
      paths.every(
        (path, index) =>
          path.length > 0 &&
          path.length <= automationValueLimits.depth + 1 &&
          !paths.some(
            (other, otherIndex) =>
              index !== otherIndex &&
              other.length <= path.length &&
              other.every((part, i) => path[i] === part),
          ),
      )
    );
  }),
);
const fields = {
  mode: Schema.Literal("custom"),
  requestType: Schema.String.check(
    Schema.makeFilter(
      (name) =>
        isAllowedObsRequest(name) ||
        "Choose a supported scene, filter or mixer request.",
    ),
  ),
  data: AutomationRuntimeFieldsSchema,
  select,
  secrets,
};
export {
  select as ObsCustomSelectionSchema,
  secrets as ObsCustomSecretBindingsSchema,
};
export const ObsCustomRequestSchema = Schema.Struct(fields).check(
  Schema.makeFilter(
    (value) =>
      new TextEncoder().encode(JSON.stringify(value.data)).byteLength <=
      obsCustomRequestBytes,
  ),
);
const unfinished = Schema.String.check(
  Schema.isMaxLength(obsCustomRequestBytes),
);
export const ObsCustomRequestDraftSchema = Schema.Struct({
  ...fields,
  requestType: Schema.String.check(Schema.isMaxLength(200)),
  data: Schema.Union([AutomationRuntimeFieldsSchema, unfinished]),
  select: Schema.Union([select, unfinished]),
  secrets: Schema.Union([secrets, unfinished]),
});
export type ObsCustomRequest = Schema.Schema.Type<
  typeof ObsCustomRequestSchema
>;
export type ObsCustomRequestDraft = Schema.Schema.Type<
  typeof ObsCustomRequestDraftSchema
>;
export function newCustomObsRequest(): ObsCustomRequest {
  return {
    mode: "custom",
    requestType: "GetVersion",
    data: {},
    select: { version: "/obsVersion" },
    secrets: {},
  };
}
export const obsCustomRequestCapacity = {
  acknowledged: true,
  details_available: true,
  data: "\u0000".repeat(Math.ceil(obsCustomRequestBytes / 6)),
};
