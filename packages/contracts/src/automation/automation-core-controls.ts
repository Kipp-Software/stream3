import { TriggerIdSchema } from "./trigger-id";
import type { AutomationRuntimeFields } from "./automation-value";
import { ProviderSchema } from "../broadcast/live";
import * as Schema from "effect/Schema";
import {
  bindCatalog,
  catalogSchema,
  defineCatalog,
} from "./automation-catalog-core";
const state = Schema.Literals(["enabled", "disabled", "toggle"]);
const integer = (min: number, max: number) =>
  Schema.Int.check(Schema.isBetween({ minimum: min, maximum: max }));
const pagination = { offset: integer(0, 10000), limit: integer(1, 25) };
const globalTarget = Schema.Struct({ type: Schema.Literal("global") });
const usersTarget = Schema.Struct({ type: Schema.Literal("users") });
function schemas(draft: boolean) {
  const name = draft
    ? Schema.String.check(Schema.isMaxLength(100))
    : Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100));
  const viewer = Schema.Struct({
    type: Schema.Literal("user"),
    provider: ProviderSchema,
    userId: Schema.String.check(
      Schema.isMinLength(draft ? 0 : 1),
      Schema.isMaxLength(512),
    ),
  });
  const target = Schema.Union([globalTarget, viewer, usersTarget]);
  const selected = {
    actionId: name,
    triggerId: draft
      ? Schema.String.check(Schema.isMaxLength(100))
      : TriggerIdSchema,
  };
  const revision = integer(1, Number.MAX_SAFE_INTEGER);
  const selection = draft
    ? Schema.String.check(Schema.isMaxLength(64))
    : Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/));
  const step = { actionId: name, stepId: draft ? name : TriggerIdSchema };
  const checked = {
    ...selected,
    expectedRevision: integer(1, Number.MAX_SAFE_INTEGER),
  };
  return defineCatalog({
    "group-clear": Schema.Struct({
      type: Schema.Literal("group-clear"),
      group: name,
    }),
    "queue-get": Schema.Struct({
      type: Schema.Literal("queue-get"),
      queue: name,
    }),
    "queue-pending": Schema.Struct({
      type: Schema.Literal("queue-pending"),
      queue: name,
      ...pagination,
    }),
    "queue-force-item": Schema.Struct({
      type: Schema.Literal("queue-force-item"),
      queue: name,
      itemId: name,
    }),
    "queue-clear": Schema.Struct({
      type: Schema.Literal("queue-clear"),
      queue: name,
    }),
    "queue-pause": Schema.Struct({
      type: Schema.Literal("queue-pause"),
      queue: name,
      state,
    }),
    "queue-blocking": Schema.Struct({
      type: Schema.Literal("queue-blocking"),
      queue: name,
      state,
    }),
    "queue-force": Schema.Struct({
      type: Schema.Literal("queue-force"),
      queue: name,
      selection: Schema.Literals(["next", "random"]),
    }),
    "queue-shuffle": Schema.Struct({
      type: Schema.Literal("queue-shuffle"),
      queue: name,
    }),
    "action-get": Schema.Struct({
      type: Schema.Literal("action-get"),
      actionId: name,
    }),
    "action-state": Schema.Struct({
      type: Schema.Literal("action-state"),
      expectedRevision: revision,
      actionId: name,
      state,
    }),
    "group-get": Schema.Struct({
      type: Schema.Literal("group-get"),
      group: name,
    }),
    "group-state": Schema.Struct({
      type: Schema.Literal("group-state"),
      expectedSelection: selection,
      group: name,
      state,
    }),
    "step-get": Schema.Struct({ type: Schema.Literal("step-get"), ...step }),
    "step-state": Schema.Struct({
      type: Schema.Literal("step-state"),
      ...step,
      expectedRevision: revision,
      state,
    }),
    "step-weight": Schema.Struct({
      type: Schema.Literal("step-weight"),
      ...step,
      expectedRevision: revision,
      weight: Schema.Int.check(
        Schema.isGreaterThanOrEqualTo(1),
        Schema.isLessThanOrEqualTo(1000),
      ),
    }),
    "commands-get": Schema.Struct({
      type: Schema.Literal("commands-get"),
      group: Schema.String.check(Schema.isMaxLength(100)),
      ...pagination,
    }),
    "command-counter": Schema.Struct({
      type: Schema.Literal("command-counter"),
      ...selected,
      target: Schema.Union([globalTarget, viewer]),
    }),
    "command-counter-reset": Schema.Struct({
      type: Schema.Literal("command-counter-reset"),
      ...checked,
      target,
    }),
    "viewer-counters-reset": Schema.Struct({
      type: Schema.Literal("viewer-counters-reset"),
      target: viewer,
    }),
    "command-cooldown": Schema.Struct({
      type: Schema.Literal("command-cooldown"),
      ...checked,
      target,
      adjustment: Schema.Union([
        Schema.Struct({
          type: Schema.Literal("add"),
          seconds: integer(1, 86400),
        }),
        Schema.Struct({ type: Schema.Literal("reset") }),
        Schema.Struct({ type: Schema.Literal("remove") }),
      ]),
    }),
    "command-duration": Schema.Struct({
      type: Schema.Literal("command-duration"),
      ...checked,
      scope: Schema.Literals(["global", "users"]),
      seconds: integer(0, 86400),
    }),
    "timer-get": Schema.Struct({
      type: Schema.Literal("timer-get"),
      ...selected,
    }),
    "timer-interval": Schema.Struct({
      type: Schema.Literal("timer-interval"),
      ...checked,
      seconds: integer(10, 86400),
    }),
    "command-get": Schema.Struct({
      type: Schema.Literal("command-get"),
      ...selected,
    }),
    "command-state": Schema.Struct({
      type: Schema.Literal("command-state"),
      ...checked,
      state,
    }),
    "command-group-get": Schema.Struct({
      type: Schema.Literal("command-group-get"),
      group: name,
    }),
    "command-group-state": Schema.Struct({
      type: Schema.Literal("command-group-state"),
      expectedSelection: selection,
      group: name,
      state,
    }),
    "timer-state": Schema.Struct({
      type: Schema.Literal("timer-state"),
      ...checked,
      state,
    }),
    "trigger-state": Schema.Struct({
      type: Schema.Literal("trigger-state"),
      ...checked,
      state,
    }),
  });
}
export const coreControlOperationSchemas = schemas(false);
export const CoreControlOperationDraftSchema = catalogSchema(schemas(true));
export const CoreControlOperationSchema = catalogSchema(
  coreControlOperationSchemas,
);
export type CoreControlOperation = typeof CoreControlOperationSchema.Type;
export const coreControlLabels: Record<CoreControlOperation["type"], string> = {
  "group-clear": "Clear user group",
  "queue-get": "Get queue state",
  "queue-pending": "List pending queue items",
  "queue-force-item": "Force selected queue item",
  "command-counter": "Get command count and cooldown",
  "command-counter-reset": "Reset command counter",
  "viewer-counters-reset": "Reset viewer counters across commands",
  "command-cooldown": "Adjust active command cooldown",
  "command-duration": "Set command cooldown duration",
  "timer-get": "Get timer state",
  "timer-interval": "Set timer interval",
  "queue-clear": "Clear queue",
  "queue-pause": "Set queue pause",
  "queue-blocking": "Set queue blocking",
  "queue-force": "Force queued action",
  "queue-shuffle": "Shuffle queue",
  "action-get": "Get action state",
  "action-state": "Set action state",
  "group-get": "Get action group state",
  "group-state": "Set action group state",
  "step-get": "Get step state",
  "step-state": "Set step state",
  "step-weight": "Set branch weight",
  "commands-get": "Get commands",
  "command-get": "Get command state",
  "command-state": "Set command state",
  "command-group-get": "Get command group state",
  "command-group-state": "Set command group state",
  "timer-state": "Set timer state",
  "trigger-state": "Set trigger state",
};
export function newCoreControlOperation(
  type: CoreControlOperation["type"],
): CoreControlOperation {
  switch (type) {
    case "queue-get":
    case "queue-clear":
    case "queue-shuffle":
      return { type, queue: "default" };
    case "queue-pause":
    case "queue-blocking":
      return { type, queue: "default", state: "enabled" };
    case "queue-pending":
      return { type, queue: "default", offset: 0, limit: 25 };
    case "queue-force-item":
      return { type, queue: "default", itemId: "" };
    case "command-counter":
      return { type, actionId: "", triggerId: "", target: { type: "global" } };
    case "command-counter-reset":
      return {
        type,
        actionId: "",
        triggerId: "",
        expectedRevision: 1,
        target: { type: "global" },
      };
    case "viewer-counters-reset":
      return { type, target: { type: "user", provider: "twitch", userId: "" } };
    case "command-cooldown":
      return {
        type,
        actionId: "",
        triggerId: "",
        expectedRevision: 1,
        target: { type: "global" },
        adjustment: { type: "add", seconds: 5 },
      };
    case "command-duration":
      return {
        type,
        actionId: "",
        triggerId: "",
        expectedRevision: 1,
        scope: "global",
        seconds: 60,
      };
    case "timer-interval":
      return {
        type,
        actionId: "",
        triggerId: "",
        seconds: 60,
        expectedRevision: 1,
      };
    case "queue-force":
      return { type, queue: "default", selection: "next" };
    case "action-get":
      return { type, actionId: "" };
    case "action-state":
      return { type, actionId: "", expectedRevision: 1, state: "enabled" };
    case "commands-get":
      return { type, group: "", offset: 0, limit: 25 };
    case "group-clear":
    case "group-get":
    case "command-group-get":
      return { type, group: "" };
    case "group-state":
    case "command-group-state":
      return {
        type,
        group: "",
        expectedSelection: "0".repeat(64),
        state: "enabled",
      };
    case "timer-get":
    case "command-get":
      return { type, actionId: "", triggerId: "" };
    case "step-get":
      return { type, actionId: "", stepId: "" };
    case "step-weight":
      return { type, actionId: "", stepId: "", expectedRevision: 1, weight: 1 };
    case "step-state":
      return {
        type,
        actionId: "",
        stepId: "",
        expectedRevision: 1,
        state: "enabled",
      };
    case "command-state":
    case "timer-state":
    case "trigger-state":
      return {
        type,
        actionId: "",
        triggerId: "",
        expectedRevision: 1,
        state: "enabled",
      };
  }
}

const versioned = Schema.Struct({ affected: Schema.Int, revision: Schema.Int });
const groupEdited = Schema.Struct({
  affected: Schema.Int,
  selection: Schema.String,
});
const changed = Schema.Struct({ affected: Schema.Int });

const queueState = Schema.Struct({
  paused: Schema.Boolean,
  blocking: Schema.Boolean,
  concurrency: Schema.Int,
});
const triggerRef = { triggerId: Schema.String, revision: Schema.Int };
const edited = Schema.Struct({ ...triggerRef, affected: Schema.Int });
const command = Schema.Struct({
  ...triggerRef,
  actionId: Schema.String,
  index: Schema.Int,
  commands: Schema.Array(Schema.String),
  provider: Schema.String,
  permission: Schema.Literals([
    "everyone",
    "subscriber",
    "moderator",
    "broadcaster",
  ]),
  permittedForCaller: Schema.Boolean,
  enabled: Schema.Boolean,
});
const pendingItem = Schema.Struct({
  itemId: Schema.String,
  kind: Schema.Literals(["run", "intent"]),
  actionId: Schema.String,
  revision: Schema.Int,
  name: Schema.String,
  queuedAt: Schema.Int,
});
const forceOutput = Schema.Struct({
  affected: Schema.Int,
  runId: Schema.optional(Schema.String),
});
const timerState = Schema.Struct({
  triggerId: Schema.String,
  kind: Schema.Literals(["timer", "cron"]),
  enabled: Schema.Boolean,
  triggerEnabled: Schema.Boolean,
  actionEnabled: Schema.Boolean,
  revision: Schema.Int,
  seconds: Schema.NullOr(Schema.Int),
  maxSeconds: Schema.NullOr(Schema.Int),
  finished: Schema.Boolean,
});
const read = { effect: "read", retry: "safe" } as const;
const write = { effect: "write", retry: "never" } as const;
export const coreControlActionCatalog = bindCatalog(
  coreControlOperationSchemas,
  {
    "group-clear": {
      output: Schema.Struct({
        group_id: Schema.String,
        group_name: Schema.String,
        affected: Schema.Int,
      }),
      policy: write,
    },
    "queue-get": {
      output: Schema.Struct({
        ...queueState.fields,
        name: Schema.String,
        pending: Schema.Int,
      }),
      policy: read,
    },
    "queue-clear": { output: changed, policy: write },
    "queue-pause": { output: queueState, policy: write },
    "queue-blocking": { output: queueState, policy: write },
    "queue-pending": {
      output: Schema.Struct({
        items: Schema.Array(pendingItem).check(Schema.isMaxLength(25)),
        total: Schema.Int,
        nextOffset: Schema.NullOr(Schema.Int),
      }),
      policy: read,
    },
    "queue-force": { output: forceOutput, policy: write },
    "queue-force-item": { output: forceOutput, policy: write },
    "command-counter": {
      output: Schema.Struct({
        ...triggerRef,
        count: Schema.Int,
        remainingSeconds: Schema.Int,
        durationSeconds: Schema.Int,
      }),
      policy: read,
    },
    "command-counter-reset": { output: edited, policy: write },
    "viewer-counters-reset": { output: changed, policy: write },
    "command-cooldown": { output: edited, policy: write },
    "command-duration": { output: edited, policy: write },
    "timer-get": { output: timerState, policy: read },
    "timer-interval": {
      output: Schema.Struct({ ...triggerRef, seconds: Schema.Int }),
      policy: write,
    },
    "queue-shuffle": { output: changed, policy: write },
    "action-get": {
      output: Schema.Struct({ enabled: Schema.Boolean, revision: Schema.Int }),
      policy: read,
    },
    "action-state": { output: versioned, policy: write },
    "group-get": {
      output: Schema.Struct({
        enabled: Schema.Boolean,
        selection: Schema.String,
        enabledCount: Schema.Int,
        count: Schema.Int,
      }),
      policy: read,
    },
    "group-state": { output: groupEdited, policy: write },
    "step-get": {
      output: Schema.Struct({
        stepId: Schema.String,
        revision: Schema.Int,
        enabled: Schema.Boolean,
        kind: Schema.String,
        weight: Schema.NullOr(Schema.Int),
      }),
      policy: read,
    },
    "step-state": { output: versioned, policy: write },
    "step-weight": { output: versioned, policy: write },
    "commands-get": {
      output: Schema.Struct({
        commands: Schema.Array(command).check(Schema.isMaxLength(25)),
        total: Schema.Int,
        nextOffset: Schema.NullOr(Schema.Int),
      }),
      policy: read,
    },
    "command-get": { output: command, policy: read },
    "command-state": { output: edited, policy: write },
    "command-group-get": {
      output: Schema.Struct({
        selection: Schema.String,
        enabled: Schema.Boolean,
        count: Schema.Int,
      }),
      policy: read,
    },
    "command-group-state": { output: groupEdited, policy: write },
    "timer-state": { output: edited, policy: write },
    "trigger-state": { output: edited, policy: write },
  },
);

/** Simulations must stay inert and useful as inputs to later steps. Reserve
 * maximum successful output separately before a real mutation. */
export function coreControlExecutionOutput(
  operation: CoreControlOperation,
  mode: "capacity" | "preview",
): AutomationRuntimeFields {
  const preview = mode === "preview";
  const maximum = Number.MAX_SAFE_INTEGER;
  const triggerId = preview
    ? "triggerId" in operation
      ? operation.triggerId
      : "welcome"
    : "x".repeat(100);
  const revision = preview ? 1 : maximum;
  const commandExample = () => ({
    triggerId,
    revision,
    actionId: preview
      ? operation.type === "command-get"
        ? operation.actionId
        : "welcome"
      : "x".repeat(100),
    index: preview ? 0 : 499,
    commands: preview
      ? ["!welcome"]
      : Array.from({ length: 10 }, () => "x".repeat(100)),
    provider: preview ? "twitch" : "youtube",
    permission: preview ? "everyone" : "broadcaster",
    permittedForCaller: preview,
    enabled: preview,
  });
  switch (operation.type) {
    case "commands-get":
      return {
        commands: Array.from(
          {
            length: preview ? Number(operation.offset === 0) : operation.limit,
          },
          commandExample,
        ),
        total: preview ? 1 : 10000,
        nextOffset: preview ? null : 10000,
      };
    case "command-get":
      return commandExample();
    case "queue-get":
      return {
        name: preview ? operation.queue : "x".repeat(100),
        paused: false,
        blocking: false,
        concurrency: 4,
        pending: preview ? 1 : 100000,
      };
    case "queue-pause":
    case "queue-blocking":
      return { paused: false, blocking: false, concurrency: 4 };
    case "queue-pending":
      return {
        items: Array.from(
          {
            length: preview ? Number(operation.offset === 0) : operation.limit,
          },
          () => ({
            itemId: preview ? "intent:1" : "run:" + "x".repeat(36),
            kind: "intent",
            actionId: preview ? "welcome" : "x".repeat(100),
            name: preview ? "Welcome" : "x".repeat(100),
            revision: preview ? 1 : maximum,
            queuedAt: preview ? 1700000000000 : maximum,
          }),
        ),
        total: preview ? 1 : 10000,
        nextOffset: preview ? null : 10000,
      };
    case "command-counter":
      return {
        triggerId,
        revision,
        count: preview ? 3 : maximum,
        durationSeconds: preview ? 30 : 86400,
        remainingSeconds: preview ? 10 : 86400,
      };
    case "timer-get":
      return {
        triggerId,
        kind: "timer",
        enabled: preview,
        triggerEnabled: preview,
        actionEnabled: preview,
        finished: false,
        revision: preview ? 1 : maximum,
        seconds: preview ? 60 : 86400,
        maxSeconds: preview ? null : 86400,
      };
    case "timer-interval":
      return {
        triggerId,
        revision: preview
          ? Math.min(operation.expectedRevision + 1, maximum)
          : maximum,
        seconds: operation.seconds,
      };
    case "queue-force-item":
    case "queue-force":
      return { affected: 1, runId: preview ? "preview" : "x".repeat(100) };
    case "group-clear":
      return {
        group_id: preview ? operation.group : "x".repeat(100),
        group_name: preview ? "Viewers" : "x".repeat(100),
        affected: preview ? 1 : 100000,
      };
    case "step-get":
      return {
        stepId: preview ? operation.stepId : "s".repeat(100),
        revision,
        enabled: preview,
        kind: preview ? "choice" : "k".repeat(100),
        weight: preview ? 1 : 1000,
      };
    case "action-state":
    case "step-state":
    case "step-weight":
      return {
        affected: 1,
        revision: preview
          ? Math.min(operation.expectedRevision + 1, maximum)
          : maximum,
      };
    case "group-state":
    case "command-group-state":
      return { affected: preview ? 1 : 10000, selection: "0".repeat(64) };
    case "action-get":
      return { enabled: preview, revision };
    case "group-get":
      return {
        enabled: preview,
        selection: "0".repeat(64),
        enabledCount: preview ? 1 : 10000,
        count: preview ? 1 : 10000,
      };
    case "command-group-get":
      return {
        selection: "0".repeat(64),
        enabled: preview,
        count: preview ? 1 : 10000,
      };
    case "command-counter-reset":
    case "command-cooldown":
      return {
        triggerId,
        revision: preview ? operation.expectedRevision : maximum,
        affected: preview ? 1 : 100000,
      };
    case "command-duration":
    case "command-state":
    case "timer-state":
    case "trigger-state":
      return {
        triggerId,
        revision: preview
          ? Math.min(operation.expectedRevision + 1, maximum)
          : maximum,
        affected: preview ? 1 : 100000,
      };
    default:
      return { affected: preview ? 1 : 100000 };
  }
}
