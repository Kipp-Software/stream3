import type { AutomationPlacement } from "./automation-placement";
import * as Schema from "effect/Schema";
import { bindCatalog, defineCatalog } from "./automation-catalog-core";
import {
  AutomationValueSchema,
  type AutomationRuntimeFields,
} from "./automation-value";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const mixer = Schema.Literals([
  "com.elgato.mix.local",
  "com.elgato.mix.stream",
]);
const state = Schema.Literals(["on", "off", "toggle"]);
const volume = Schema.Number.check(
  Schema.isBetween({ minimum: -100, maximum: 100 }),
);
export const WaveLinkConfigurationSchema = Schema.Struct({
  enabled: Schema.Boolean,
  port: Schema.Int.check(Schema.isBetween({ minimum: 1024, maximum: 65535 })),
  meters: Schema.Boolean,
});
export type WaveLinkConfiguration = typeof WaveLinkConfigurationSchema.Type;
export const waveLinkOperationSchemas = defineCatalog({
  "wave-link-configure": Schema.Struct({
    type: Schema.Literal("wave-link-configure"),
    configuration: WaveLinkConfigurationSchema,
    expectedRevision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
  "wave-link-status": Schema.Struct({
    type: Schema.Literal("wave-link-status"),
  }),
  "wave-link-input-info": Schema.Struct({
    type: Schema.Literal("wave-link-input-info"),
    identifier: Schema.String.check(Schema.isMaxLength(512)),
  }),
  "wave-link-microphone-info": Schema.Struct({
    type: Schema.Literal("wave-link-microphone-info"),
    identifier: Schema.String.check(Schema.isMaxLength(512)),
  }),
  "wave-link-microphone-mute": Schema.Struct({
    type: Schema.Literal("wave-link-microphone-mute"),
    identifier: id,
    state,
  }),
  "wave-link-microphone-gain": Schema.Struct({
    type: Schema.Literal("wave-link-microphone-gain"),
    identifier: id,
    value: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
  }),
  "wave-link-microphone-balance": Schema.Struct({
    type: Schema.Literal("wave-link-microphone-balance"),
    identifier: id,
    value: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  }),
  "wave-link-microphone-output-volume": Schema.Struct({
    type: Schema.Literal("wave-link-microphone-output-volume"),
    identifier: id,
    value: Schema.Number.check(Schema.isBetween({ minimum: -1, maximum: 1 })),
    adjustment: Schema.Boolean,
  }),
  "wave-link-output-volumes": Schema.Struct({
    type: Schema.Literal("wave-link-output-volumes"),
  }),
  "wave-link-selected-output": Schema.Struct({
    type: Schema.Literal("wave-link-selected-output"),
  }),
  "wave-link-filter-state": Schema.Struct({
    type: Schema.Literal("wave-link-filter-state"),
    identifier: id,
    filterId: id,
  }),
  "wave-link-input-mute": Schema.Struct({
    type: Schema.Literal("wave-link-input-mute"),
    identifier: id,
    mixer,
    state,
  }),
  "wave-link-output-mute": Schema.Struct({
    type: Schema.Literal("wave-link-output-mute"),
    mixer,
    state,
  }),
  "wave-link-filter-bypass": Schema.Struct({
    type: Schema.Literal("wave-link-filter-bypass"),
    identifier: id,
    mixer,
    state,
  }),
  "wave-link-filter-set": Schema.Struct({
    type: Schema.Literal("wave-link-filter-set"),
    identifier: id,
    filterId: id,
    state,
  }),
  "wave-link-input-volume": Schema.Struct({
    type: Schema.Literal("wave-link-input-volume"),
    identifier: id,
    mixer,
    volume,
    adjustment: Schema.Boolean,
  }),
  "wave-link-output-volume": Schema.Struct({
    type: Schema.Literal("wave-link-output-volume"),
    mixer,
    volume,
    adjustment: Schema.Boolean,
  }),
  "wave-link-monitor-device": Schema.Struct({
    type: Schema.Literal("wave-link-monitor-device"),
    identifier: id,
  }),
});
export type WaveLinkOperation =
  (typeof waveLinkOperationSchemas)[keyof typeof waveLinkOperationSchemas]["Type"];
export function isWaveLinkOperation(operation: {
  type: string;
}): operation is WaveLinkOperation {
  return Object.hasOwn(waveLinkOperationSchemas, operation.type);
}
export function newWaveLinkOperation(
  type: WaveLinkOperation["type"],
): WaveLinkOperation {
  const mixer = "com.elgato.mix.local";
  switch (type) {
    case "wave-link-configure":
      return {
        type,
        configuration: { enabled: true, port: 1824, meters: false },
        expectedRevision: 0,
      };
    case "wave-link-status":
    case "wave-link-output-volumes":
    case "wave-link-selected-output":
      return { type };
    case "wave-link-input-info":
    case "wave-link-microphone-info":
      return { type, identifier: "" };
    case "wave-link-microphone-mute":
      return { type, identifier: "microphone", state: "on" };
    case "wave-link-microphone-gain":
      return { type, identifier: "microphone", value: 0.5 };
    case "wave-link-microphone-balance":
      return { type, identifier: "microphone", value: 50 };
    case "wave-link-microphone-output-volume":
      return { type, identifier: "microphone", value: 0.5, adjustment: false };
    case "wave-link-filter-state":
      return { type, identifier: "input", filterId: "filter" };
    case "wave-link-input-mute":
    case "wave-link-filter-bypass":
      return { type, identifier: "input", mixer, state: "on" };
    case "wave-link-output-mute":
      return { type, mixer, state: "on" };
    case "wave-link-filter-set":
      return { type, identifier: "input", filterId: "filter", state: "on" };
    case "wave-link-input-volume":
      return {
        type,
        identifier: "input",
        mixer,
        volume: 50,
        adjustment: false,
      };
    case "wave-link-output-volume":
      return { type, mixer, volume: 50, adjustment: false };
    case "wave-link-monitor-device":
      return { type, identifier: "output" };
  }
}
const read = { effect: "read", retry: "safe" } as const;
const write = { effect: "write", retry: "never" } as const;
const result = Schema.Struct({ result: AutomationValueSchema });
const acknowledged = Schema.Struct({ acknowledged: Schema.Boolean });
export const waveLinkActionCatalog = bindCatalog(waveLinkOperationSchemas, {
  "wave-link-configure": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Configure Wave Link",
    output: Schema.Struct({ revision: Schema.Int }),
    policy: write,
    create: () => newWaveLinkOperation("wave-link-configure"),
  },
  "wave-link-status": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Wave Link status",
    output: Schema.Struct({
      revision: Schema.Int,
      status: Schema.String,
      error: Schema.String,
      pending: Schema.Int,
    }),
    policy: read,
    create: () => newWaveLinkOperation("wave-link-status"),
  },
  "wave-link-input-info": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Wave Link input information",
    output: result,
    policy: read,
    create: () => newWaveLinkOperation("wave-link-input-info"),
  },
  "wave-link-microphone-info": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Wave Link microphone information",
    output: result,
    policy: read,
    create: () => newWaveLinkOperation("wave-link-microphone-info"),
  },
  "wave-link-microphone-mute": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Mute Wave Link microphone",
    output: acknowledged,
    policy: write,
    create: () => newWaveLinkOperation("wave-link-microphone-mute"),
  },
  "wave-link-microphone-gain": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Set Wave Link microphone gain",
    output: acknowledged,
    policy: write,
    create: () => newWaveLinkOperation("wave-link-microphone-gain"),
  },
  "wave-link-microphone-balance": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Set Wave Link microphone balance",
    output: acknowledged,
    policy: write,
    create: () => newWaveLinkOperation("wave-link-microphone-balance"),
  },
  "wave-link-microphone-output-volume": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Set Wave Link microphone output volume",
    output: acknowledged,
    policy: write,
    create: () => newWaveLinkOperation("wave-link-microphone-output-volume"),
  },
  "wave-link-output-volumes": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Wave Link output volumes",
    output: result,
    policy: read,
    create: () => newWaveLinkOperation("wave-link-output-volumes"),
  },
  "wave-link-selected-output": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Wave Link selected output",
    output: result,
    policy: read,
    create: () => newWaveLinkOperation("wave-link-selected-output"),
  },
  "wave-link-filter-state": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Wave Link filter state",
    output: result,
    policy: read,
    create: () => newWaveLinkOperation("wave-link-filter-state"),
  },
  "wave-link-input-mute": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Mute Wave Link input",
    output: acknowledged,
    policy: write,
    create: () => newWaveLinkOperation("wave-link-input-mute"),
  },
  "wave-link-output-mute": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Mute Wave Link output",
    output: acknowledged,
    policy: write,
    create: () => newWaveLinkOperation("wave-link-output-mute"),
  },
  "wave-link-filter-bypass": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Bypass Wave Link input filters",
    output: acknowledged,
    policy: write,
    create: () => newWaveLinkOperation("wave-link-filter-bypass"),
  },
  "wave-link-filter-set": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Set Wave Link filter state",
    output: acknowledged,
    policy: write,
    create: () => newWaveLinkOperation("wave-link-filter-set"),
  },
  "wave-link-input-volume": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Set Wave Link input volume",
    output: acknowledged,
    policy: write,
    create: () => newWaveLinkOperation("wave-link-input-volume"),
  },
  "wave-link-output-volume": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Set Wave Link output volume",
    output: acknowledged,
    policy: write,
    create: () => newWaveLinkOperation("wave-link-output-volume"),
  },
  "wave-link-monitor-device": {
    placement: {
      root: "elgato-wave-link",
      group: "wave",
    } satisfies AutomationPlacement,
    label: "Set Wave Link monitor device",
    output: acknowledged,
    policy: write,
    create: () => newWaveLinkOperation("wave-link-monitor-device"),
  },
});
export function waveLinkExecutionOutput(
  operation: WaveLinkOperation,
  mode: "preview" | "capacity",
): AutomationRuntimeFields | undefined {
  switch (operation.type) {
    case "wave-link-configure":
      return {
        revision:
          mode === "capacity"
            ? Number.MAX_SAFE_INTEGER
            : operation.expectedRevision + 1,
      };
    case "wave-link-status":
      return {
        revision: mode === "capacity" ? Number.MAX_SAFE_INTEGER : 0,
        status: mode === "capacity" ? "disconnected" : "preview",
        error: mode === "capacity" ? "x".repeat(1000) : "",
        pending: mode === "capacity" ? 129 : 0,
      };
    case "wave-link-input-info":
    case "wave-link-microphone-info":
    case "wave-link-output-volumes":
    case "wave-link-selected-output":
    case "wave-link-filter-state":
      return undefined;
    default:
      return { acknowledged: true };
  }
}
