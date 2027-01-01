import type { AutomationPlacement } from "./automation-placement";
import type { AutomationRuntimeFields } from "./automation-value";
import {
  CoreVoiceConfigurationSchema,
  coreVoiceOperationSchemas,
  coreVoiceActionCatalog,
} from "./automation-core-voice";
import {
  coreWebsocketOperationSchemas,
  coreWebsocketActionCatalog,
  newCoreWebsocketOperation,
} from "./automation-core-websocket";
import {
  CoreKeyboardPressSchema,
  coreInputConfigurationFields,
} from "./automation-core-input";
import { CoreProcessWatchSchema } from "./core-processes";
import * as Schema from "effect/Schema";
import {
  bindCatalog,
  catalogSchema,
  checkCatalog,
} from "./automation-catalog-core";

const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const path = text(4096);
const count = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 }));
/** Native host operations are explicit; programs receive argument vectors, never an implicit shell. */
export const CoreDesktopWatchSchema = Schema.Struct({
  id: text(100),
  path,
  kind: Schema.Literals(["folder", "tail"]),
  enabled: Schema.Boolean,
});
export type CoreDesktopWatch = typeof CoreDesktopWatchSchema.Type;
export const CoreDesktopNativeOperationSchemas = {
  "keyboard-press": CoreKeyboardPressSchema,
  notification: Schema.Struct({
    type: Schema.Literal("notification"),
    title: text(200),
    body: text(4096),
  }),
  prompt: Schema.Struct({
    type: Schema.Literal("prompt"),
    title: text(200),
    message: text(4096),
    defaultValue: text(4096),
    timeoutMs: Schema.Int.check(
      Schema.isBetween({ minimum: 1000, maximum: 300000 }),
    ),
  }),
};
export const CoreDesktopNativeOperationSchema = catalogSchema(
  CoreDesktopNativeOperationSchemas,
);
export type CoreDesktopNativeOperation =
  typeof CoreDesktopNativeOperationSchema.Type;
export const CoreDesktopInputsSchema = Schema.Struct({
  voice: Schema.optional(CoreVoiceConfigurationSchema),
  ...coreInputConfigurationFields,
  clipboard: Schema.Boolean,
  gamepad: Schema.Boolean,
});
export type CoreDesktopInputs = typeof CoreDesktopInputsSchema.Type;
const coreDesktopOperationDraftSchemas = {
  "watch-status": Schema.Struct({
    type: Schema.Literal("watch-status"),
    id: text(100),
  }),
  "watch-remove": Schema.Struct({
    type: Schema.Literal("watch-remove"),
    id: text(100),
  }),
  ...coreVoiceOperationSchemas,
  ...coreWebsocketOperationSchemas,
  "process-watch": Schema.Struct({
    type: Schema.Literal("process-watch"),
    configuration: CoreProcessWatchSchema,
  }),
  "process-watch-status": Schema.Struct({
    type: Schema.Literal("process-watch-status"),
    id: text(100),
  }),
  "process-watch-remove": Schema.Struct({
    type: Schema.Literal("process-watch-remove"),
    id: text(100),
  }),
  "native-inputs": Schema.Struct({
    type: Schema.Literal("native-inputs"),
    configuration: CoreDesktopInputsSchema,
  }),
  ...CoreDesktopNativeOperationSchemas,
  watch: Schema.Struct({
    type: Schema.Literal("watch"),
    configuration: CoreDesktopWatchSchema,
  }),
  "file-exists": Schema.Struct({ type: Schema.Literal("file-exists"), path }),
  "folder-exists": Schema.Struct({
    type: Schema.Literal("folder-exists"),
    path,
  }),
  "file-read": Schema.Struct({ type: Schema.Literal("file-read"), path }),
  "file-random": Schema.Struct({
    type: Schema.Literal("file-random"),
    path,
    count,
  }),
  "file-line": Schema.Struct({
    type: Schema.Literal("file-line"),
    path,
    line: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1000000 })),
  }),
  "file-write": Schema.Struct({
    type: Schema.Literal("file-write"),
    path,
    text: text(65536),
    append: Schema.Boolean,
  }),
  udp: Schema.Struct({
    type: Schema.Literal("udp"),
    host: text(253),
    port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 })),
    payload: text(16384),
    broadcast: Schema.Boolean,
  }),
  program: Schema.Struct({
    type: Schema.Literal("program"),
    executable: path,
    args: Schema.Array(text(4096)).check(Schema.isMaxLength(64)),
    directory: text(4096),
    timeoutMs: Schema.Int.check(
      Schema.isBetween({ minimum: 1, maximum: 300000 }),
    ),
  }),
};
type CoreDesktopDraftOperation =
  (typeof coreDesktopOperationDraftSchemas)[keyof typeof coreDesktopOperationDraftSchemas]["Type"];
const required = (value: string, label: string) =>
  value.trim().length > 0 || `Enter ${label}`;
function validateCoreDesktopOperation(
  operation: CoreDesktopDraftOperation,
): boolean | string {
  if ("path" in operation) return required(operation.path, "an absolute path");
  if ("id" in operation && !operation.id.trim()) return "Enter an ID";
  switch (operation.type) {
    case "udp":
      return required(operation.host, "a host");
    case "program":
      return required(operation.executable, "a program executable");
    case "keyboard-press":
      return required(operation.key, "a keyboard key");
    case "notification":
      return required(operation.title, "a notification title");
    case "watch":
      return required(operation.configuration.id, "a watcher name") !== true
        ? "Enter a watcher name"
        : required(operation.configuration.path, "an absolute watcher path");
    case "process-watch":
      return required(operation.configuration.id, "a watcher name");
    case "voice-command":
      return required(operation.configuration.id, "a command name") !== true
        ? "Enter a command name"
        : required(operation.configuration.phrase, "a command phrase");
    case "native-inputs":
      return operation.configuration.voice?.enabled
        ? required(
            operation.configuration.voice.executable,
            "the whisper-cli path",
          ) !== true
          ? "Enter the whisper-cli path"
          : required(operation.configuration.voice.model, "a GGML model path")
        : true;
    case "websocket-configure": {
      const configuration = operation.configuration;
      if (!configuration.id.trim()) return "Enter a connection ID";
      if (!configuration.enabled) return true;
      if (configuration.kind === "server")
        return (
          configuration.token.length >= 16 ||
          "Local WebSocket servers require a token of at least 16 characters"
        );
      try {
        const url = new URL(configuration.url);
        return (
          (["ws:", "wss:"].includes(url.protocol) &&
            !url.username &&
            !url.password) ||
          "Use WS or WSS without URL credentials"
        );
      } catch {
        return "Enter an absolute WebSocket URL";
      }
    }
    default:
      return true;
  }
}
export const coreDesktopOperationSchemas = checkCatalog(
  coreDesktopOperationDraftSchemas,
  validateCoreDesktopOperation,
);
export const AutomationCoreDesktopOperationSchema = catalogSchema(
  coreDesktopOperationSchemas,
);
export const AutomationCoreDesktopOperationDraftSchema = catalogSchema(
  coreDesktopOperationDraftSchemas,
);
export type AutomationCoreDesktopOperation =
  typeof AutomationCoreDesktopOperationSchema.Type;
export const coreDesktopOperationChoices = [
  {
    placement: { root: "system", group: "files" } satisfies AutomationPlacement,
    value: "watch-status",
    label: "File watcher status",
  },
  {
    placement: { root: "system", group: "files" } satisfies AutomationPlacement,
    value: "watch-remove",
    label: "Remove file watcher",
  },
  {
    placement: {
      root: "system",
      group: "desktop",
    } satisfies AutomationPlacement,
    value: "voice-command",
    label: "Set voice command",
  },
  {
    placement: {
      root: "system",
      group: "desktop",
    } satisfies AutomationPlacement,
    value: "voice-command-state",
    label: "Set voice command state",
  },
  {
    placement: {
      root: "system",
      group: "websocket",
    } satisfies AutomationPlacement,
    value: "websocket-configure",
    label: "Configure WebSocket",
  },
  {
    placement: {
      root: "system",
      group: "websocket",
    } satisfies AutomationPlacement,
    value: "websocket-send",
    label: "Send WebSocket message",
  },
  {
    placement: {
      root: "system",
      group: "websocket",
    } satisfies AutomationPlacement,
    value: "websocket-status",
    label: "WebSocket status",
  },
  {
    placement: {
      root: "system",
      group: "desktop",
    } satisfies AutomationPlacement,
    value: "keyboard-press",
    label: "Press keyboard key",
  },
  {
    placement: { root: "system", group: "files" } satisfies AutomationPlacement,
    value: "process-watch",
    label: "Configure process watcher",
  },
  {
    placement: { root: "system", group: "files" } satisfies AutomationPlacement,
    value: "process-watch-status",
    label: "Process watcher status",
  },
  {
    placement: { root: "system", group: "files" } satisfies AutomationPlacement,
    value: "process-watch-remove",
    label: "Remove process watcher",
  },
  {
    placement: {
      root: "system",
      group: "desktop",
    } satisfies AutomationPlacement,
    value: "native-inputs",
    label: "Configure native inputs",
  },
  {
    placement: {
      root: "system",
      group: "desktop",
    } satisfies AutomationPlacement,
    value: "notification",
    label: "Show notification",
  },
  {
    placement: {
      root: "system",
      group: "desktop",
    } satisfies AutomationPlacement,
    value: "prompt",
    label: "Ask for input",
  },
  {
    placement: { root: "system", group: "files" } satisfies AutomationPlacement,
    value: "watch",
    label: "Configure file watcher",
  },
  {
    placement: { root: "system", group: "files" } satisfies AutomationPlacement,
    value: "file-exists",
    label: "File exists",
  },
  {
    placement: { root: "system", group: "files" } satisfies AutomationPlacement,
    value: "folder-exists",
    label: "Folder exists",
  },
  {
    placement: { root: "system", group: "files" } satisfies AutomationPlacement,
    value: "file-read",
    label: "Read file lines",
  },
  {
    placement: { root: "system", group: "files" } satisfies AutomationPlacement,
    value: "file-random",
    label: "Read random lines",
  },
  {
    placement: { root: "system", group: "files" } satisfies AutomationPlacement,
    value: "file-line",
    label: "Read specific line",
  },
  {
    placement: { root: "system", group: "files" } satisfies AutomationPlacement,
    value: "file-write",
    label: "Write file",
  },
  {
    placement: {
      root: "system",
      group: "desktop",
    } satisfies AutomationPlacement,
    value: "udp",
    label: "Send UDP",
  },
  {
    placement: { root: "system", group: "files" } satisfies AutomationPlacement,
    value: "program",
    label: "Run program",
  },
] as const;
export function newCoreDesktopOperation(
  type: AutomationCoreDesktopOperation["type"],
): AutomationCoreDesktopOperation {
  switch (type) {
    case "watch-status":
    case "watch-remove":
      return { type, id: "watcher" };
    case "voice-command":
      return coreVoiceActionCatalog[type].create();
    case "voice-command-state":
      return coreVoiceActionCatalog[type].create();
    case "websocket-configure":
    case "websocket-send":
    case "websocket-status":
      return newCoreWebsocketOperation(type);
    case "keyboard-press":
      return { type, key: "A", modifiers: [] };
    case "process-watch":
      return {
        type,
        configuration: {
          id: "process",
          enabled: true,
          name: "",
          intervalSeconds: 5,
        },
      };
    case "process-watch-status":
    case "process-watch-remove":
      return { type, id: "process" };
    case "native-inputs":
      return { type, configuration: { clipboard: false, gamepad: false } };
    case "notification":
      return { type, title: "stream3", body: "" };
    case "prompt":
      return {
        type,
        title: "Input",
        message: "",
        defaultValue: "",
        timeoutMs: 60000,
      };
    case "watch":
      return {
        type,
        configuration: {
          id: "watcher",
          path: "",
          kind: "folder",
          enabled: true,
        },
      };
    case "file-exists":
    case "folder-exists":
    case "file-read":
      return { type, path: "" };
    case "file-random":
      return { type, path: "", count: 1 };
    case "file-line":
      return { type, path: "", line: 0 };
    case "file-write":
      return { type, path: "", text: "", append: false };
    case "udp":
      return {
        type,
        host: "127.0.0.1",
        port: 5000,
        payload: "",
        broadcast: false,
      };
    case "program":
      return {
        type,
        executable: "",
        args: [],
        directory: "",
        timeoutMs: 30000,
      };
  }
}

const found = Schema.Struct({
  fileFound: Schema.Boolean,
  lineCount: Schema.Int,
  lines: Schema.Array(Schema.String),
});
const processStatus = Schema.Struct({
  watch_id: Schema.String,
  enabled: Schema.Boolean,
  process_name: Schema.String,
  interval_seconds: Schema.Number,
  initialized: Schema.Boolean,
  matching_processes: Schema.Int,
  error: Schema.String,
});
const readPolicy = { effect: "read", retry: "safe" } as const;
const writePolicy = { effect: "write", retry: "never" } as const;
export const coreDesktopActionCatalog = bindCatalog(
  coreDesktopOperationSchemas,
  {
    "watch-status": {
      label: "File watcher status",
      output: Schema.Struct({
        id: Schema.String,
        enabled: Schema.Boolean,
        kind: Schema.String,
        path: Schema.String,
        state: Schema.String,
      }),
      policy: readPolicy,
      create: () => newCoreDesktopOperation("watch-status"),
    },
    "watch-remove": {
      label: "Remove file watcher",
      output: Schema.Struct({ removed: Schema.Boolean }),
      policy: writePolicy,
      create: () => newCoreDesktopOperation("watch-remove"),
    },
    ...coreVoiceActionCatalog,
    ...coreWebsocketActionCatalog,
    "keyboard-press": {
      label: "Press keyboard key",
      output: Schema.Struct({ dispatched: Schema.Boolean }),
      policy: writePolicy,
      create: () => newCoreDesktopOperation("keyboard-press"),
    },
    "process-watch": {
      label: "Configure process watcher",
      output: processStatus,
      policy: writePolicy,
      create: () => newCoreDesktopOperation("process-watch"),
    },
    "process-watch-status": {
      label: "Process watcher status",
      output: processStatus,
      policy: readPolicy,
      create: () => newCoreDesktopOperation("process-watch-status"),
    },
    "process-watch-remove": {
      label: "Remove process watcher",
      output: Schema.Struct({ removed: Schema.Boolean }),
      policy: writePolicy,
      create: () => newCoreDesktopOperation("process-watch-remove"),
    },
    "native-inputs": {
      label: "Configure native inputs",
      output: Schema.Struct({ configured: Schema.Boolean }),
      policy: writePolicy,
      create: () => newCoreDesktopOperation("native-inputs"),
    },
    notification: {
      label: "Show notification",
      output: Schema.Struct({ shown: Schema.Boolean }),
      policy: writePolicy,
      create: () => newCoreDesktopOperation("notification"),
    },
    prompt: {
      label: "Ask for input",
      output: Schema.Struct({
        cancelled: Schema.Boolean,
        value: Schema.NullOr(Schema.String),
      }),
      policy: writePolicy,
      create: () => newCoreDesktopOperation("prompt"),
    },
    watch: {
      label: "Configure file watcher",
      output: Schema.Struct({ configured: Schema.Boolean }),
      policy: writePolicy,
      create: () => newCoreDesktopOperation("watch"),
    },
    "file-exists": {
      label: "File exists",
      output: Schema.Struct({ exists: Schema.Boolean }),
      policy: readPolicy,
      create: () => newCoreDesktopOperation("file-exists"),
    },
    "folder-exists": {
      label: "Folder exists",
      output: Schema.Struct({ exists: Schema.Boolean }),
      policy: readPolicy,
      create: () => newCoreDesktopOperation("folder-exists"),
    },
    "file-read": {
      label: "Read file lines",
      output: found,
      policy: readPolicy,
      create: () => newCoreDesktopOperation("file-read"),
    },
    "file-random": {
      label: "Read random lines",
      output: Schema.Struct({
        ...found.fields,
        indices: Schema.Array(Schema.Int),
      }),
      policy: readPolicy,
      create: () => newCoreDesktopOperation("file-random"),
    },
    "file-line": {
      label: "Read specific line",
      output: Schema.Struct({
        fileFound: Schema.Boolean,
        lineCount: Schema.Int,
        line: Schema.NullOr(Schema.String),
      }),
      policy: readPolicy,
      create: () => newCoreDesktopOperation("file-line"),
    },
    "file-write": {
      label: "Write file",
      output: Schema.Struct({ written: Schema.Boolean, bytes: Schema.Int }),
      policy: writePolicy,
      create: () => newCoreDesktopOperation("file-write"),
    },
    udp: {
      label: "Send UDP",
      output: Schema.Struct({ sent: Schema.Boolean, bytes: Schema.Int }),
      policy: writePolicy,
      create: () => newCoreDesktopOperation("udp"),
    },
    program: {
      label: "Run program",
      output: Schema.Struct({
        exitCode: Schema.NullOr(Schema.Int),
        signal: Schema.NullOr(Schema.String),
        stdout: Schema.String,
        stderr: Schema.String,
      }),
      policy: writePolicy,
      create: () => newCoreDesktopOperation("program"),
    },
  },
);

/** Reserve acknowledged mutation results before native work can take effect. */
export function coreDesktopExecutionOutput(
  operation: AutomationCoreDesktopOperation,
  mode: "capacity" | "preview",
): AutomationRuntimeFields | undefined {
  const text = (length: number) =>
    mode === "capacity" ? "\u0000".repeat(length) : "";
  switch (operation.type) {
    case "program":
      return {
        exitCode: mode === "capacity" ? -2147483648 : 0,
        signal: text(20),
        stdout: text(10000),
        stderr: text(10000),
      };
    case "prompt":
      return { cancelled: false, value: text(4096) };
    case "notification":
      return { shown: true };
    case "keyboard-press":
      return { dispatched: true };
    case "file-write":
      return { written: true, bytes: 65536 };
    case "udp":
      return { sent: true, bytes: 65507 };
    case "watch":
    case "native-inputs":
    case "voice-command":
    case "voice-command-state":
    case "websocket-configure":
      return { configured: true };
    case "watch-remove":
      return { removed: true };
    case "process-watch-remove":
      return { watch_id: operation.id, removed: true };
    case "process-watch":
      return {
        watch_id: operation.configuration.id,
        enabled: operation.configuration.enabled,
        process_name: operation.configuration.name,
        interval_seconds: operation.configuration.intervalSeconds,
        initialized: true,
        matching_processes: 100000,
        error: text(4096),
      };
    case "websocket-send":
      return { sent: 32 };
    default:
      return undefined;
  }
}
