import type { AutomationPlacement } from "./automation-placement";
import * as Schema from "effect/Schema";
import { bindCatalog, defineCatalog } from "./automation-catalog-core";
import {
  AutomationValueSchema,
  type AutomationRuntimeFields,
} from "./automation-value";
export const CameraHubConfigurationSchema = Schema.Struct({
  enabled: Schema.Boolean,
  port: Schema.Int.check(Schema.isBetween({ minimum: 1024, maximum: 65535 })),
});
export type CameraHubConfiguration = typeof CameraHubConfigurationSchema.Type;
export const cameraHubWebcamNumbers = [
  "brightness",
  "contrast",
  "saturation",
  "sharpness",
  "focus",
  "pan",
  "tilt",
  "white-balance",
  "white-balance-tint",
  "zoom",
] as const;
export const cameraHubWebcamChoices = [
  "ar-lens",
  "bitrate",
  "camera",
  "anti-flicker",
  "noise-reduction",
] as const;
export const cameraHubWebcamStates = [
  "auto-white-balance",
  "flash",
  "noise-reduction",
] as const;
export const cameraHubPrompterNumbers = [
  "brightness",
  "font-size",
  "horizontal-margin",
  "vertical-margin",
  "line-spacing",
  "opacity",
] as const;
export const cameraHubPrompterChoices = [
  "mode",
  "font",
  "crosshair-image",
] as const;
export const cameraHubPrompterStates = ["auto-scroll", "crosshair"] as const;
export const cameraHubReads = [
  "devices",
  "selected-device",
  "webcam-properties",
  "prompter",
  "prompter-properties",
  "scripts",
  "selected-script",
  "channels",
  "selected-channel",
  "chapter",
] as const;
const numeric = Schema.Number.check(Schema.isFinite());
const choice = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const state = Schema.Literals(["on", "off", "toggle"]);
export const cameraHubOperationSchemas = defineCatalog({
  "camera-hub-configure": Schema.Struct({
    type: Schema.Literal("camera-hub-configure"),
    configuration: CameraHubConfigurationSchema,
    expectedRevision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  "camera-hub-status": Schema.Struct({
    type: Schema.Literal("camera-hub-status"),
  }),
  "camera-hub-read": Schema.Struct({
    type: Schema.Literal("camera-hub-read"),
    resource: Schema.Literals(cameraHubReads),
  }),
  "camera-hub-webcam-number": Schema.Struct({
    type: Schema.Literal("camera-hub-webcam-number"),
    property: Schema.Literals(cameraHubWebcamNumbers),
    value: numeric,
    adjustment: Schema.Boolean,
  }),
  "camera-hub-webcam-choice": Schema.Struct({
    type: Schema.Literal("camera-hub-webcam-choice"),
    property: Schema.Literals(cameraHubWebcamChoices),
    value: choice,
  }),
  "camera-hub-webcam-state": Schema.Struct({
    type: Schema.Literal("camera-hub-webcam-state"),
    property: Schema.Literals(cameraHubWebcamStates),
    state,
  }),
  "camera-hub-prompter-number": Schema.Struct({
    type: Schema.Literal("camera-hub-prompter-number"),
    property: Schema.Literals(cameraHubPrompterNumbers),
    value: numeric,
    adjustment: Schema.Boolean,
  }),
  "camera-hub-prompter-choice": Schema.Struct({
    type: Schema.Literal("camera-hub-prompter-choice"),
    property: Schema.Literals(cameraHubPrompterChoices),
    value: choice,
  }),
  "camera-hub-prompter-state": Schema.Struct({
    type: Schema.Literal("camera-hub-prompter-state"),
    property: Schema.Literals(cameraHubPrompterStates),
    state,
  }),
  "camera-hub-prompter-script": Schema.Struct({
    type: Schema.Literal("camera-hub-prompter-script"),
    uniqueId: Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(512),
    ),
  }),
  "camera-hub-prompter-chapter": Schema.Struct({
    type: Schema.Literal("camera-hub-prompter-chapter"),
    value: choice,
  }),
  "camera-hub-prompter-chapter-skip": Schema.Struct({
    type: Schema.Literal("camera-hub-prompter-chapter-skip"),
    direction: Schema.Literals(["forward", "backward"]),
  }),
});
export type CameraHubOperation =
  (typeof cameraHubOperationSchemas)[keyof typeof cameraHubOperationSchemas]["Type"];
export function isCameraHubOperation(operation: {
  type: string;
}): operation is CameraHubOperation {
  return Object.hasOwn(cameraHubOperationSchemas, operation.type);
}
export function newCameraHubOperation(
  type: CameraHubOperation["type"],
): CameraHubOperation {
  switch (type) {
    case "camera-hub-configure":
      return {
        type,
        configuration: { enabled: true, port: 1834 },
        expectedRevision: 0,
      };
    case "camera-hub-status":
      return { type };
    case "camera-hub-read":
      return { type, resource: "webcam-properties" };
    case "camera-hub-webcam-number":
      return { type, property: "zoom", value: 100, adjustment: false };
    case "camera-hub-webcam-choice":
      return { type, property: "camera", value: 0 };
    case "camera-hub-webcam-state":
      return { type, property: "auto-white-balance", state: "on" };
    case "camera-hub-prompter-number":
      return { type, property: "brightness", value: 50, adjustment: false };
    case "camera-hub-prompter-choice":
      return { type, property: "mode", value: 1 };
    case "camera-hub-prompter-state":
      return { type, property: "auto-scroll", state: "on" };
    case "camera-hub-prompter-script":
      return { type, uniqueId: "script" };
    case "camera-hub-prompter-chapter":
      return { type, value: 0 };
    case "camera-hub-prompter-chapter-skip":
      return { type, direction: "forward" };
  }
}
const read = { effect: "read", retry: "safe" } as const;
const write = { effect: "write", retry: "never" } as const;
const acknowledged = Schema.Struct({ acknowledged: Schema.Boolean });
export const cameraHubActionCatalog = bindCatalog(cameraHubOperationSchemas, {
  "camera-hub-configure": {
    placement: {
      root: "elgato-camera-hub",
      group: "camera",
    } satisfies AutomationPlacement,
    label: "Configure Camera Hub",
    output: Schema.Struct({ revision: Schema.Int }),
    policy: write,
    create: () => newCameraHubOperation("camera-hub-configure"),
  },
  "camera-hub-status": {
    placement: {
      root: "elgato-camera-hub",
      group: "camera",
    } satisfies AutomationPlacement,
    label: "Camera Hub status",
    output: Schema.Struct({
      revision: Schema.Int,
      status: Schema.String,
      error: Schema.String,
      pending: Schema.Int,
    }),
    policy: read,
    create: () => newCameraHubOperation("camera-hub-status"),
  },
  "camera-hub-read": {
    placement: {
      root: "elgato-camera-hub",
      group: "camera",
    } satisfies AutomationPlacement,
    label: "Read Camera Hub",
    output: Schema.Struct({ result: AutomationValueSchema }),
    policy: read,
    create: () => newCameraHubOperation("camera-hub-read"),
  },
  "camera-hub-webcam-number": {
    placement: {
      root: "elgato-camera-hub",
      group: "camera",
    } satisfies AutomationPlacement,
    label: "Set Camera Hub webcam value",
    output: acknowledged,
    policy: write,
    create: () => newCameraHubOperation("camera-hub-webcam-number"),
  },
  "camera-hub-webcam-choice": {
    placement: {
      root: "elgato-camera-hub",
      group: "camera",
    } satisfies AutomationPlacement,
    label: "Select Camera Hub webcam option",
    output: acknowledged,
    policy: write,
    create: () => newCameraHubOperation("camera-hub-webcam-choice"),
  },
  "camera-hub-webcam-state": {
    placement: {
      root: "elgato-camera-hub",
      group: "camera",
    } satisfies AutomationPlacement,
    label: "Set Camera Hub webcam state",
    output: acknowledged,
    policy: write,
    create: () => newCameraHubOperation("camera-hub-webcam-state"),
  },
  "camera-hub-prompter-number": {
    placement: {
      root: "elgato-camera-hub",
      group: "camera",
    } satisfies AutomationPlacement,
    label: "Set Prompter value",
    output: acknowledged,
    policy: write,
    create: () => newCameraHubOperation("camera-hub-prompter-number"),
  },
  "camera-hub-prompter-choice": {
    placement: {
      root: "elgato-camera-hub",
      group: "camera",
    } satisfies AutomationPlacement,
    label: "Select Prompter option",
    output: acknowledged,
    policy: write,
    create: () => newCameraHubOperation("camera-hub-prompter-choice"),
  },
  "camera-hub-prompter-state": {
    placement: {
      root: "elgato-camera-hub",
      group: "camera",
    } satisfies AutomationPlacement,
    label: "Set Prompter state",
    output: acknowledged,
    policy: write,
    create: () => newCameraHubOperation("camera-hub-prompter-state"),
  },
  "camera-hub-prompter-script": {
    placement: {
      root: "elgato-camera-hub",
      group: "camera",
    } satisfies AutomationPlacement,
    label: "Select Prompter script",
    output: acknowledged,
    policy: write,
    create: () => newCameraHubOperation("camera-hub-prompter-script"),
  },
  "camera-hub-prompter-chapter": {
    placement: {
      root: "elgato-camera-hub",
      group: "camera",
    } satisfies AutomationPlacement,
    label: "Select Prompter chapter",
    output: acknowledged,
    policy: write,
    create: () => newCameraHubOperation("camera-hub-prompter-chapter"),
  },
  "camera-hub-prompter-chapter-skip": {
    placement: {
      root: "elgato-camera-hub",
      group: "camera",
    } satisfies AutomationPlacement,
    label: "Skip Prompter chapter",
    output: acknowledged,
    policy: write,
    create: () => newCameraHubOperation("camera-hub-prompter-chapter-skip"),
  },
});
export function cameraHubExecutionOutput(
  operation: CameraHubOperation,
  mode: "preview" | "capacity",
): AutomationRuntimeFields | undefined {
  switch (operation.type) {
    case "camera-hub-configure":
      return {
        revision:
          mode === "capacity"
            ? Number.MAX_SAFE_INTEGER
            : operation.expectedRevision + 1,
      };
    case "camera-hub-status":
      return {
        revision: mode === "capacity" ? Number.MAX_SAFE_INTEGER : 0,
        status: mode === "capacity" ? "disconnected" : "preview",
        error: mode === "capacity" ? "x".repeat(1000) : "",
        pending: mode === "capacity" ? 129 : 0,
      };
    case "camera-hub-read":
      return undefined;
    default:
      return { acknowledged: true };
  }
}
