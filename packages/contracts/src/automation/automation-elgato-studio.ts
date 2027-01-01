import type { AutomationPlacement } from "./automation-placement";
import * as Schema from "effect/Schema";
import { bindCatalog, defineCatalog } from "./automation-catalog-core";
import {
  AutomationValueSchema,
  type AutomationRuntimeFields,
} from "./automation-value";
export const ElgatoStudioConfigurationSchema = Schema.Struct({
  enabled: Schema.Boolean,
  port: Schema.Int.check(Schema.isBetween({ minimum: 1024, maximum: 65535 })),
  meters: Schema.Boolean,
});
export type ElgatoStudioConfiguration =
  typeof ElgatoStudioConfigurationSchema.Type;
const state = Schema.Literals(["on", "off", "toggle"]);
export const elgatoStudioOperationSchemas = defineCatalog({
  "studio-configure": Schema.Struct({
    type: Schema.Literal("studio-configure"),
    configuration: ElgatoStudioConfigurationSchema,
    expectedRevision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  "studio-status": Schema.Struct({ type: Schema.Literal("studio-status") }),
  "studio-preview-info": Schema.Struct({
    type: Schema.Literal("studio-preview-info"),
  }),
  "studio-recording-info": Schema.Struct({
    type: Schema.Literal("studio-recording-info"),
  }),
  "studio-last-recording-info": Schema.Struct({
    type: Schema.Literal("studio-last-recording-info"),
  }),
  "studio-open-storage": Schema.Struct({
    type: Schema.Literal("studio-open-storage"),
  }),
  "studio-snapshot": Schema.Struct({ type: Schema.Literal("studio-snapshot") }),
  "studio-recording-state": Schema.Struct({
    type: Schema.Literal("studio-recording-state"),
    state,
  }),
  "studio-preview-fullscreen": Schema.Struct({
    type: Schema.Literal("studio-preview-fullscreen"),
    state,
  }),
  "studio-preview-mute": Schema.Struct({
    type: Schema.Literal("studio-preview-mute"),
    state,
  }),
  "studio-preview-volume": Schema.Struct({
    type: Schema.Literal("studio-preview-volume"),
    volume: Schema.Int.check(Schema.isBetween({ minimum: -100, maximum: 100 })),
    adjustment: Schema.Boolean,
  }),
});
export type ElgatoStudioOperation =
  (typeof elgatoStudioOperationSchemas)[keyof typeof elgatoStudioOperationSchemas]["Type"];
export function isElgatoStudioOperation(operation: {
  type: string;
}): operation is ElgatoStudioOperation {
  return Object.hasOwn(elgatoStudioOperationSchemas, operation.type);
}
export function newElgatoStudioOperation(
  type: ElgatoStudioOperation["type"],
): ElgatoStudioOperation {
  switch (type) {
    case "studio-configure":
      return {
        type,
        configuration: { enabled: true, port: 1864, meters: false },
        expectedRevision: 0,
      };
    case "studio-preview-volume":
      return { type, volume: 50, adjustment: false };
    case "studio-recording-state":
    case "studio-preview-fullscreen":
    case "studio-preview-mute":
      return { type, state: "on" };
    default:
      return { type };
  }
}
const read = { effect: "read", retry: "safe" } as const;
const write = { effect: "write", retry: "never" } as const;
const result = Schema.Struct({ result: AutomationValueSchema });
export const elgatoStudioActionCatalog = bindCatalog(
  elgatoStudioOperationSchemas,
  {
    "studio-configure": {
      placement: {
        root: "elgato-studio",
        group: "studio",
      } satisfies AutomationPlacement,
      label: "Configure Elgato Studio",
      output: Schema.Struct({ revision: Schema.Int }),
      policy: write,
      create: () => newElgatoStudioOperation("studio-configure"),
    },
    "studio-status": {
      placement: {
        root: "elgato-studio",
        group: "studio",
      } satisfies AutomationPlacement,
      label: "Elgato Studio status",
      output: Schema.Struct({
        revision: Schema.Int,
        status: Schema.String,
        error: Schema.String,
        pending: Schema.Int,
      }),
      policy: read,
      create: () => newElgatoStudioOperation("studio-status"),
    },
    "studio-preview-info": {
      placement: {
        root: "elgato-studio",
        group: "studio",
      } satisfies AutomationPlacement,
      label: "Elgato Studio preview information",
      output: result,
      policy: read,
      create: () => newElgatoStudioOperation("studio-preview-info"),
    },
    "studio-recording-info": {
      placement: {
        root: "elgato-studio",
        group: "studio",
      } satisfies AutomationPlacement,
      label: "Elgato Studio recording information",
      output: result,
      policy: read,
      create: () => newElgatoStudioOperation("studio-recording-info"),
    },
    "studio-last-recording-info": {
      placement: {
        root: "elgato-studio",
        group: "studio",
      } satisfies AutomationPlacement,
      label: "Elgato Studio last recording information",
      output: result,
      policy: read,
      create: () => newElgatoStudioOperation("studio-last-recording-info"),
    },
    "studio-open-storage": {
      placement: {
        root: "elgato-studio",
        group: "studio",
      } satisfies AutomationPlacement,
      label: "Open Elgato Studio storage",
      output: result,
      policy: write,
      create: () => newElgatoStudioOperation("studio-open-storage"),
    },
    "studio-snapshot": {
      placement: {
        root: "elgato-studio",
        group: "studio",
      } satisfies AutomationPlacement,
      label: "Take Elgato Studio snapshot",
      output: result,
      policy: write,
      create: () => newElgatoStudioOperation("studio-snapshot"),
    },
    "studio-recording-state": {
      placement: {
        root: "elgato-studio",
        group: "studio",
      } satisfies AutomationPlacement,
      label: "Set Elgato Studio recording state",
      output: result,
      policy: write,
      create: () => newElgatoStudioOperation("studio-recording-state"),
    },
    "studio-preview-fullscreen": {
      placement: {
        root: "elgato-studio",
        group: "studio",
      } satisfies AutomationPlacement,
      label: "Set Elgato Studio fullscreen",
      output: result,
      policy: write,
      create: () => newElgatoStudioOperation("studio-preview-fullscreen"),
    },
    "studio-preview-mute": {
      placement: {
        root: "elgato-studio",
        group: "studio",
      } satisfies AutomationPlacement,
      label: "Set Elgato Studio preview mute",
      output: result,
      policy: write,
      create: () => newElgatoStudioOperation("studio-preview-mute"),
    },
    "studio-preview-volume": {
      placement: {
        root: "elgato-studio",
        group: "studio",
      } satisfies AutomationPlacement,
      label: "Set Elgato Studio preview volume",
      output: result,
      policy: write,
      create: () => newElgatoStudioOperation("studio-preview-volume"),
    },
  },
);
export function elgatoStudioExecutionOutput(
  operation: ElgatoStudioOperation,
  mode: "preview" | "capacity",
): AutomationRuntimeFields | undefined {
  if (operation.type === "studio-configure")
    return {
      revision:
        mode === "capacity"
          ? Number.MAX_SAFE_INTEGER
          : operation.expectedRevision + 1,
    };
  if (operation.type === "studio-status")
    return {
      revision: mode === "capacity" ? Number.MAX_SAFE_INTEGER : 0,
      status: mode === "capacity" ? "disconnected" : "preview",
      error: mode === "capacity" ? "x".repeat(1000) : "",
      pending: mode === "capacity" ? 129 : 0,
    };
  return undefined;
}
