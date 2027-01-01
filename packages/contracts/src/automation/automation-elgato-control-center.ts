import type { AutomationPlacement } from "./automation-placement";
import type { AutomationRuntimeFields } from "./automation-value";
import * as Schema from "effect/Schema";
import { bindCatalog, defineCatalog } from "./automation-catalog-core";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100));
const revision = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const ControlCenterDeviceSchema = Schema.Struct({
  id,
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  host: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(253),
    Schema.isPattern(/^[a-zA-Z0-9.-]+$/),
  ),
  port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 })),
  enabled: Schema.Boolean,
  pollIntervalMs: Schema.Int.check(
    Schema.isBetween({ minimum: 1000, maximum: 60000 }),
  ),
});
export type ControlCenterDevice = typeof ControlCenterDeviceSchema.Type;
export const controlCenterOperationSchemas = defineCatalog({
  "control-center-configure": Schema.Struct({
    type: Schema.Literal("control-center-configure"),
    device: ControlCenterDeviceSchema,
    expectedRevision: revision,
  }),
  "control-center-remove": Schema.Struct({
    type: Schema.Literal("control-center-remove"),
    deviceId: id,
    expectedRevision: revision,
  }),
  "control-center-status": Schema.Struct({
    type: Schema.Literal("control-center-status"),
    deviceId: id,
  }),
  "control-center-power": Schema.Struct({
    type: Schema.Literal("control-center-power"),
    deviceId: id,
    state: Schema.Literals(["on", "off", "toggle"]),
  }),
  "control-center-brightness": Schema.Struct({
    type: Schema.Literal("control-center-brightness"),
    deviceId: id,
    brightness: Schema.Int.check(
      Schema.isBetween({ minimum: 0, maximum: 100 }),
    ),
  }),
  "control-center-temperature": Schema.Struct({
    type: Schema.Literal("control-center-temperature"),
    deviceId: id,
    temperature: Schema.Int.check(
      Schema.isBetween({ minimum: 143, maximum: 344 }),
    ),
  }),
});
export type ControlCenterOperation =
  (typeof controlCenterOperationSchemas)[keyof typeof controlCenterOperationSchemas]["Type"];
export function newControlCenterOperation(
  type: ControlCenterOperation["type"],
): ControlCenterOperation {
  switch (type) {
    case "control-center-configure":
      return {
        type,
        device: {
          id: "key-light",
          name: "Key Light",
          host: "keylight.local",
          port: 9123,
          enabled: true,
          pollIntervalMs: 5000,
        },
        expectedRevision: 0,
      };
    case "control-center-remove":
      return { type, deviceId: "key-light", expectedRevision: 1 };
    case "control-center-status":
      return { type, deviceId: "key-light" };
    case "control-center-power":
      return { type, deviceId: "key-light", state: "on" };
    case "control-center-brightness":
      return { type, deviceId: "key-light", brightness: 50 };
    case "control-center-temperature":
      return { type, deviceId: "key-light", temperature: 250 };
  }
}
const write = { effect: "write", retry: "never" } as const;
const result = Schema.Struct({
  acknowledged: Schema.Boolean,
  deviceId: Schema.String,
});
export const controlCenterActionCatalog = bindCatalog(
  controlCenterOperationSchemas,
  {
    "control-center-configure": {
      placement: {
        root: "elgato-control-center",
        group: "lights",
      } satisfies AutomationPlacement,
      label: "Configure Control Center light",
      output: Schema.Struct({ deviceId: Schema.String, revision: Schema.Int }),
      policy: write,
      create: () => newControlCenterOperation("control-center-configure"),
    },
    "control-center-remove": {
      placement: {
        root: "elgato-control-center",
        group: "lights",
      } satisfies AutomationPlacement,
      label: "Remove Control Center light",
      output: Schema.Struct({ removed: Schema.Boolean }),
      policy: write,
      create: () => newControlCenterOperation("control-center-remove"),
    },
    "control-center-status": {
      placement: {
        root: "elgato-control-center",
        group: "lights",
      } satisfies AutomationPlacement,
      label: "Control Center light status",
      output: Schema.Struct({
        deviceId: Schema.String,
        revision: Schema.Int,
        status: Schema.String,
        error: Schema.String,
      }),
      policy: { effect: "read", retry: "safe" } as const,
      create: () => newControlCenterOperation("control-center-status"),
    },
    "control-center-power": {
      placement: {
        root: "elgato-control-center",
        group: "lights",
      } satisfies AutomationPlacement,
      label: "Set Control Center power",
      output: result,
      policy: write,
      create: () => newControlCenterOperation("control-center-power"),
    },
    "control-center-brightness": {
      placement: {
        root: "elgato-control-center",
        group: "lights",
      } satisfies AutomationPlacement,
      label: "Set Control Center brightness",
      output: result,
      policy: write,
      create: () => newControlCenterOperation("control-center-brightness"),
    },
    "control-center-temperature": {
      placement: {
        root: "elgato-control-center",
        group: "lights",
      } satisfies AutomationPlacement,
      label: "Set Control Center temperature",
      output: result,
      policy: write,
      create: () => newControlCenterOperation("control-center-temperature"),
    },
  },
);
export function isControlCenterOperation(operation: {
  type: string;
}): operation is ControlCenterOperation {
  return Object.hasOwn(controlCenterOperationSchemas, operation.type);
}
export function controlCenterExecutionOutput(
  operation: ControlCenterOperation,
  mode: "preview" | "capacity",
): AutomationRuntimeFields {
  const deviceId =
    mode === "capacity"
      ? "x".repeat(100)
      : operation.type === "control-center-configure"
        ? operation.device.id
        : operation.deviceId;
  switch (operation.type) {
    case "control-center-configure":
      return {
        deviceId,
        revision:
          mode === "capacity"
            ? Number.MAX_SAFE_INTEGER
            : operation.expectedRevision + 1,
      };
    case "control-center-remove":
      return { removed: true };
    case "control-center-status":
      return {
        deviceId,
        revision: mode === "capacity" ? Number.MAX_SAFE_INTEGER : 0,
        status: mode === "capacity" ? "connecting" : "preview",
        error: mode === "capacity" ? "x".repeat(1000) : "",
      };
    default:
      return { acknowledged: true, deviceId };
  }
}
