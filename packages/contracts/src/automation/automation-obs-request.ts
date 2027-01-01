import * as Schema from "effect/Schema";
import {
  ObsCustomRequestSchema,
  ObsCustomRequestDraftSchema,
  type ObsCustomRequestDraft,
} from "../obs/obs-custom-request";
import {
  AutomationRuntimeFieldsSchema,
  type AutomationRuntimeFields,
} from "./automation-value";

export const obsReviewedRequestNames = [
  "GetStudioModeEnabled",
  "GetSceneList",
  "GetSceneItemList",
  "SetInputMute",
  "SetSceneItemEnabled",
  "SetCurrentSceneTransitionDuration",
] as const;
export type ObsReviewedRequestName = (typeof obsReviewedRequestNames)[number];
export const obsReviewedRequests = {
  GetStudioModeEnabled: {
    kind: "read",
    label: "Read studio mode",
    example: {},
  },
  GetSceneList: { kind: "read", label: "Read scenes", example: {} },
  GetSceneItemList: {
    kind: "read",
    label: "Read scene items",
    example: { sceneName: "Main" },
  },
  SetInputMute: {
    kind: "write",
    label: "Set input mute",
    example: { inputName: "Microphone", inputMuted: true },
  },
  SetSceneItemEnabled: {
    kind: "write",
    label: "Set scene item visibility",
    example: { sceneName: "Main", sceneItemId: 1, sceneItemEnabled: true },
  },
  SetCurrentSceneTransitionDuration: {
    kind: "write",
    label: "Set transition duration",
    example: { transitionDuration: 300 },
  },
} as const;
const reference = (value: unknown) =>
  typeof value === "string" && /^\{\{\s*[\w.]+\s*\}\}$/.test(value);
const name = (value: unknown) =>
  typeof value === "string" && value.length > 0 && value.length <= 2000;
function validData(
  requestType: ObsReviewedRequestName,
  data: AutomationRuntimeFields,
  templates: boolean,
): boolean {
  if (new TextEncoder().encode(JSON.stringify(data)).byteLength > 32768)
    return false;
  const keys = (...allowed: string[]) =>
    Object.keys(data).every((key) => allowed.includes(key));
  const bool = (value: unknown) =>
    typeof value === "boolean" || (templates && reference(value));
  const integer = (value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) =>
    (typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= min &&
      value <= max) ||
    (templates && reference(value));
  const selector = (named: string, uuid: string) =>
    (name(data[named]) && !(uuid in data)) ||
    (name(data[uuid]) &&
      !(named in data) &&
      typeof data[uuid] === "string" &&
      data[uuid].length <= 200);
  switch (requestType) {
    case "GetStudioModeEnabled":
    case "GetSceneList":
      return keys();
    case "GetSceneItemList":
      return (
        keys("sceneName", "sceneUuid") && selector("sceneName", "sceneUuid")
      );
    case "SetInputMute":
      return (
        keys("inputName", "inputUuid", "inputMuted") &&
        selector("inputName", "inputUuid") &&
        bool(data.inputMuted)
      );
    case "SetSceneItemEnabled":
      return (
        keys("sceneName", "sceneUuid", "sceneItemId", "sceneItemEnabled") &&
        selector("sceneName", "sceneUuid") &&
        integer(data.sceneItemId) &&
        bool(data.sceneItemEnabled)
      );
    case "SetCurrentSceneTransitionDuration":
      return (
        keys("transitionDuration") &&
        integer(data.transitionDuration, 50, 20000)
      );
  }
}
const schema = (templates: boolean) =>
  Schema.Struct({
    mode: Schema.optional(Schema.Literal("reviewed")),
    requestType: Schema.Literals(obsReviewedRequestNames),
    data: AutomationRuntimeFieldsSchema,
  }).check(
    Schema.makeFilter(
      (value) =>
        validData(value.requestType, value.data, templates) ||
        "Use only the selected production request fields with valid names, selectors and typed values",
    ),
  );
/** Static request names and keys; booleans/numbers may use whole-value references before resolution. */
export const AutomationObsRequestSchema = Schema.Union([
  schema(true),
  ObsCustomRequestSchema,
]);
export const ResolvedAutomationObsRequestSchema = Schema.Union([
  schema(false),
  ObsCustomRequestSchema,
]);
/** Unfinished JSON belongs only to local draft recovery; strict save/deploy rejects strings. */
export const AutomationObsRequestDraftSchema = Schema.Union([
  Schema.Struct({
    mode: Schema.optional(Schema.Literal("reviewed")),
    requestType: Schema.Literals(obsReviewedRequestNames),
    data: Schema.Union([
      AutomationRuntimeFieldsSchema,
      Schema.String.check(Schema.isMaxLength(32768)),
    ]),
  }),
  ObsCustomRequestDraftSchema,
]);
export type AutomationObsRequest = Schema.Schema.Type<
  typeof AutomationObsRequestDraftSchema
>;
export function isCustomObsRequest(
  request: AutomationObsRequest,
): request is ObsCustomRequestDraft {
  return "mode" in request && request.mode === "custom";
}
export function obsRequestIsRead(request: AutomationObsRequest): boolean {
  return (
    !isCustomObsRequest(request) &&
    obsReviewedRequests[request.requestType].kind === "read"
  );
}
export function newAutomationObsRequest(
  requestType: ObsReviewedRequestName,
): AutomationObsRequest {
  return { requestType, data: { ...obsReviewedRequests[requestType].example } };
}
export function automationObsRequestFields(
  request: AutomationObsRequest,
): readonly string[] {
  if (isCustomObsRequest(request))
    return ["acknowledged", "details_available", "data"];
  return obsReviewedRequests[request.requestType].kind === "write"
    ? ["acknowledged"]
    : ["data"];
}

export function automationObsRequestExample(
  request: AutomationObsRequest,
): AutomationRuntimeFields {
  if (isCustomObsRequest(request))
    return {
      acknowledged: true,
      details_available: true,
      data: Object.fromEntries(
        Object.keys(
          typeof request.select === "string" ? {} : request.select,
        ).map((name) => [name, null]),
      ),
    };
  switch (request.requestType) {
    case "GetStudioModeEnabled":
      return { data: { studioModeEnabled: true } };
    case "GetSceneList":
      return {
        data: {
          currentProgramSceneName: "Main",
          currentPreviewSceneName: null,
          scenes: [
            { sceneIndex: 0, sceneName: "Main" },
            { sceneIndex: 1, sceneName: "Break" },
          ],
        },
      };
    case "GetSceneItemList":
      return {
        data: {
          sceneItems: [
            {
              sceneItemId: 1,
              sceneItemIndex: 0,
              sourceName: "Camera",
              sceneItemEnabled: true,
              sceneItemLocked: false,
            },
          ],
        },
      };
    default:
      return { acknowledged: true };
  }
}
