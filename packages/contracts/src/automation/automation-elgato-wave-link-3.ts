import type { AutomationPlacement } from "./automation-placement";
import * as Schema from "effect/Schema";
import { bindCatalog, defineCatalog } from "./automation-catalog-core";
import {
  AutomationValueSchema,
  type AutomationRuntimeFields,
} from "./automation-value";
const id = Schema.String.check(Schema.isMaxLength(512));
const revision = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const percent = Schema.Number.check(
  Schema.isFinite(),
  Schema.isBetween({ minimum: -100, maximum: 100 }),
);
const state = Schema.Literals(["on", "off", "toggle"]);
export const WaveLink3ConfigurationSchema = Schema.Struct({
  enabled: Schema.Boolean,
  port: Schema.Int.check(Schema.isBetween({ minimum: 1024, maximum: 65535 })),
  meters: Schema.Boolean,
  focusedApp: Schema.Boolean,
});
export type WaveLink3Configuration = typeof WaveLink3ConfigurationSchema.Type;
/** Wire mapping is based on the original WaveLink.Client and wavelink-ts implementations; it is vendor-undocumented. */
export const waveLink3OperationSchemas = defineCatalog({
  "wave-link-3-configure": Schema.Struct({
    type: Schema.Literal("wave-link-3-configure"),
    configuration: WaveLink3ConfigurationSchema,
    expectedRevision: revision,
  }),
  "wave-link-3-status": Schema.Struct({
    type: Schema.Literal("wave-link-3-status"),
  }),
  "wave-link-3-remove": Schema.Struct({
    type: Schema.Literal("wave-link-3-remove"),
    expectedRevision: revision,
  }),
  "wave-link-3-channel-read": Schema.Struct({
    type: Schema.Literal("wave-link-3-channel-read"),
    channelId: id,
  }),
  "wave-link-3-channel-app": Schema.Struct({
    type: Schema.Literal("wave-link-3-channel-app"),
    channelId: id,
    appId: id,
  }),
  "wave-link-3-channel-volume": Schema.Struct({
    type: Schema.Literal("wave-link-3-channel-volume"),
    channelId: id,
    mixId: id,
    value: percent,
    adjustment: Schema.Boolean,
  }),
  "wave-link-3-channel-mute": Schema.Struct({
    type: Schema.Literal("wave-link-3-channel-mute"),
    channelId: id,
    state,
  }),
  "wave-link-3-channel-mix-mute": Schema.Struct({
    type: Schema.Literal("wave-link-3-channel-mix-mute"),
    channelId: id,
    mixId: id,
    state,
  }),
  "wave-link-3-channel-effect": Schema.Struct({
    type: Schema.Literal("wave-link-3-channel-effect"),
    channelId: id,
    effectId: id,
    state,
  }),
  "wave-link-3-input-read": Schema.Struct({
    type: Schema.Literal("wave-link-3-input-read"),
    deviceId: id,
    inputId: id,
  }),
  "wave-link-3-input-mute": Schema.Struct({
    type: Schema.Literal("wave-link-3-input-mute"),
    deviceId: id,
    inputId: id,
    state,
  }),
  "wave-link-3-input-gain": Schema.Struct({
    type: Schema.Literal("wave-link-3-input-gain"),
    deviceId: id,
    inputId: id,
    value: percent,
  }),
  "wave-link-3-input-balance": Schema.Struct({
    type: Schema.Literal("wave-link-3-input-balance"),
    deviceId: id,
    inputId: id,
    value: percent,
  }),
  "wave-link-3-input-gain-lock": Schema.Struct({
    type: Schema.Literal("wave-link-3-input-gain-lock"),
    deviceId: id,
    inputId: id,
    state,
  }),
  "wave-link-3-input-effect": Schema.Struct({
    type: Schema.Literal("wave-link-3-input-effect"),
    deviceId: id,
    inputId: id,
    effectId: id,
    dsp: Schema.Boolean,
    state,
  }),
  "wave-link-3-mix-read": Schema.Struct({
    type: Schema.Literal("wave-link-3-mix-read"),
    mixId: id,
  }),
  "wave-link-3-mix-volume": Schema.Struct({
    type: Schema.Literal("wave-link-3-mix-volume"),
    mixId: id,
    value: percent,
    adjustment: Schema.Boolean,
  }),
  "wave-link-3-output-read": Schema.Struct({
    type: Schema.Literal("wave-link-3-output-read"),
  }),
  "wave-link-3-output-mix": Schema.Struct({
    type: Schema.Literal("wave-link-3-output-mix"),
    deviceId: id,
    outputId: id,
    mixId: id,
  }),
  "wave-link-3-output-volume": Schema.Struct({
    type: Schema.Literal("wave-link-3-output-volume"),
    deviceId: id,
    outputId: id,
    value: percent,
  }),
});
export type WaveLink3Operation =
  (typeof waveLink3OperationSchemas)[keyof typeof waveLink3OperationSchemas]["Type"];
export function isWaveLink3Operation(operation: {
  type: string;
}): operation is WaveLink3Operation {
  return Object.hasOwn(waveLink3OperationSchemas, operation.type);
}
export function newWaveLink3Operation(
  type: WaveLink3Operation["type"],
): WaveLink3Operation {
  switch (type) {
    case "wave-link-3-configure":
      return {
        type,
        configuration: {
          enabled: true,
          port: 1884,
          meters: false,
          focusedApp: false,
        },
        expectedRevision: 0,
      };
    case "wave-link-3-status":
      return { type };
    case "wave-link-3-remove":
      return { type, expectedRevision: 0 };
    case "wave-link-3-channel-read":
      return { type, channelId: "" };
    case "wave-link-3-channel-app":
      return { type, channelId: "", appId: "" };
    case "wave-link-3-channel-volume":
      return { type, channelId: "", mixId: "", value: 100, adjustment: false };
    case "wave-link-3-channel-mute":
      return { type, channelId: "", state: "toggle" };
    case "wave-link-3-channel-mix-mute":
      return { type, channelId: "", mixId: "", state: "toggle" };
    case "wave-link-3-channel-effect":
      return { type, channelId: "", effectId: "", state: "toggle" };
    case "wave-link-3-input-read":
      return { type, deviceId: "", inputId: "" };
    case "wave-link-3-input-mute":
      return { type, deviceId: "", inputId: "", state: "toggle" };
    case "wave-link-3-input-gain":
      return { type, deviceId: "", inputId: "", value: 50 };
    case "wave-link-3-input-balance":
      return { type, deviceId: "", inputId: "", value: 50 };
    case "wave-link-3-input-gain-lock":
      return { type, deviceId: "", inputId: "", state: "toggle" };
    case "wave-link-3-input-effect":
      return {
        type,
        deviceId: "",
        inputId: "",
        effectId: "",
        dsp: true,
        state: "toggle",
      };
    case "wave-link-3-mix-read":
      return { type, mixId: "" };
    case "wave-link-3-mix-volume":
      return { type, mixId: "", value: 100, adjustment: false };
    case "wave-link-3-output-read":
      return { type };
    case "wave-link-3-output-mix":
      return { type, deviceId: "", outputId: "", mixId: "" };
    case "wave-link-3-output-volume":
      return { type, deviceId: "", outputId: "", value: 100 };
  }
}
export const waveLink3ActionCatalog = bindCatalog(waveLink3OperationSchemas, {
  "wave-link-3-configure": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Configure Wave Link 3",
    output: Schema.Struct({
      configured: Schema.Boolean,
      removed: Schema.Boolean,
      revision: Schema.Int,
    }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-configure"),
  },
  "wave-link-3-status": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Wave Link 3 status",
    output: Schema.Struct({
      revision: Schema.Int,
      enabled: Schema.Boolean,
      connected: Schema.Boolean,
      halted: Schema.Boolean,
      error: Schema.String,
      port: Schema.Int,
      channels: AutomationValueSchema,
      inputs: AutomationValueSchema,
      outputs: AutomationValueSchema,
      mixes: AutomationValueSchema,
    }),
    policy: { effect: "read", retry: "safe" } as const,
    create: () => newWaveLink3Operation("wave-link-3-status"),
  },
  "wave-link-3-remove": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Remove Wave Link 3 connection",
    output: Schema.Struct({
      configured: Schema.Boolean,
      removed: Schema.Boolean,
      revision: Schema.Int,
    }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-remove"),
  },
  "wave-link-3-channel-read": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Read Wave Link 3 channel",
    output: Schema.Struct({ channel: AutomationValueSchema }),
    policy: { effect: "read", retry: "safe" } as const,
    create: () => newWaveLink3Operation("wave-link-3-channel-read"),
  },
  "wave-link-3-channel-app": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Add application to Wave Link 3 channel",
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-channel-app"),
  },
  "wave-link-3-channel-volume": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Set Wave Link 3 channel volume",
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-channel-volume"),
  },
  "wave-link-3-channel-mute": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Mute Wave Link 3 channel",
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-channel-mute"),
  },
  "wave-link-3-channel-mix-mute": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Mute Wave Link 3 channel mix",
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-channel-mix-mute"),
  },
  "wave-link-3-channel-effect": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Set Wave Link 3 channel effect",
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-channel-effect"),
  },
  "wave-link-3-input-read": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Read Wave Link 3 input",
    output: Schema.Struct({
      deviceId: Schema.String,
      input: AutomationValueSchema,
    }),
    policy: { effect: "read", retry: "safe" } as const,
    create: () => newWaveLink3Operation("wave-link-3-input-read"),
  },
  "wave-link-3-input-mute": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Mute Wave Link 3 input",
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-input-mute"),
  },
  "wave-link-3-input-gain": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Set Wave Link 3 input gain",
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-input-gain"),
  },
  "wave-link-3-input-balance": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Set Wave Link 3 microphone / PC balance",
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-input-balance"),
  },
  "wave-link-3-input-gain-lock": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Set Wave Link 3 input gain lock",
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-input-gain-lock"),
  },
  "wave-link-3-input-effect": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Set Wave Link 3 input effect",
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-input-effect"),
  },
  "wave-link-3-mix-read": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Read Wave Link 3 mix",
    output: Schema.Struct({ mix: AutomationValueSchema }),
    policy: { effect: "read", retry: "safe" } as const,
    create: () => newWaveLink3Operation("wave-link-3-mix-read"),
  },
  "wave-link-3-mix-volume": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Set Wave Link 3 mix volume",
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-mix-volume"),
  },
  "wave-link-3-output-read": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Read Wave Link 3 selected output",
    output: Schema.Struct({
      deviceId: Schema.String,
      output: AutomationValueSchema,
    }),
    policy: { effect: "read", retry: "safe" } as const,
    create: () => newWaveLink3Operation("wave-link-3-output-read"),
  },
  "wave-link-3-output-mix": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Set Wave Link 3 output mix",
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-output-mix"),
  },
  "wave-link-3-output-volume": {
    placement: {
      root: "elgato-wave-link-3",
      group: "wave3",
    } satisfies AutomationPlacement,
    label: "Set Wave Link 3 output volume",
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" } as const,
    create: () => newWaveLink3Operation("wave-link-3-output-volume"),
  },
});

/** Mutations reserve their entire acknowledged output before dispatch. Reads have no provider side effect. */
export function waveLink3ExecutionOutput(
  operation: WaveLink3Operation,
  mode: "capacity" | "preview",
): AutomationRuntimeFields | undefined {
  switch (operation.type) {
    case "wave-link-3-configure":
    case "wave-link-3-remove":
      return {
        configured: operation.type === "wave-link-3-configure",
        removed: operation.type === "wave-link-3-remove",
        revision:
          mode === "capacity"
            ? Number.MAX_SAFE_INTEGER
            : operation.expectedRevision + 1,
      };
    case "wave-link-3-status":
    case "wave-link-3-channel-read":
    case "wave-link-3-input-read":
    case "wave-link-3-mix-read":
    case "wave-link-3-output-read":
      return undefined;
    default:
      return { acknowledged: true };
  }
}
