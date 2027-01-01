import {
  resourceFields,
  resourceSnapshotSchema,
  resourcePageFields,
} from "../integrations/resources";
import type { AutomationPlacement } from "./automation-placement";
import * as Schema from "effect/Schema";
import {
  bindCatalog,
  catalogSchema,
  defineCatalog,
} from "./automation-catalog-core";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(100).check(Schema.isMinLength(1));
const state = Schema.Literals([0, 1]);
const StreamDeckResourceSchema = Schema.Union([
  Schema.Struct({ ...resourceFields("device"), deviceType: Schema.Int }),
  Schema.Struct({ ...resourceFields("profile"), deviceType: Schema.Int }),
  Schema.Struct({ ...resourceFields("key") }),
  Schema.Struct({ ...resourceFields("dial") }),
]);
export type StreamDeckResource = typeof StreamDeckResourceSchema.Type;
export const streamDeckPageSize = 32;
export const StreamDeckResourcePageSchema = Schema.Struct({
  ...resourceSnapshotSchema(StreamDeckResourceSchema).fields,
  nextOffset: Schema.NullOr(Schema.Int),
});
const color = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/));
function schemas(draft: boolean) {
  const target = {
    controlId: draft ? text(100) : id,
    buttonId: draft ? text(100) : id,
  };
  const device = {
    controlId: target.controlId,
    deviceId: draft ? text(100) : id,
  };
  return defineCatalog({
    "stream-deck-resources": Schema.Struct({
      type: Schema.Literal("stream-deck-resources"),
      controlId: target.controlId,
      ...resourcePageFields,
    }),
    "stream-deck-profile": Schema.Struct({
      type: Schema.Literal("stream-deck-profile"),
      ...device,
      profile: draft ? text(100) : id,
      page: Schema.optional(
        Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 255 })),
      ),
    }),
    "stream-deck-restore-profile": Schema.Struct({
      type: Schema.Literal("stream-deck-restore-profile"),
      ...device,
    }),
    "stream-deck-assign": Schema.Struct({
      type: Schema.Literal("stream-deck-assign"),
      ...target,
      title: text(200),
      image: text(10000),
      color,
      state,
    }),
    "stream-deck-title": Schema.Struct({
      type: Schema.Literal("stream-deck-title"),
      ...target,
      title: text(200),
      state,
    }),
    "stream-deck-background": Schema.Struct({
      type: Schema.Literal("stream-deck-background"),
      ...target,
      image: text(10000),
      color,
      state,
    }),
    "stream-deck-state": Schema.Struct({
      type: Schema.Literal("stream-deck-state"),
      ...target,
      state,
    }),
    "stream-deck-toggle": Schema.Struct({
      type: Schema.Literal("stream-deck-toggle"),
      ...target,
    }),
    "stream-deck-value": Schema.Struct({
      type: Schema.Literal("stream-deck-value"),
      ...target,
      value: text(200),
    }),
    "stream-deck-alert": Schema.Struct({
      type: Schema.Literal("stream-deck-alert"),
      ...target,
    }),
    "stream-deck-ok": Schema.Struct({
      type: Schema.Literal("stream-deck-ok"),
      ...target,
    }),
  });
}
export const streamDeckOperationSchemas = schemas(false);
export const streamDeckDraftOperationSchemas = schemas(true);
export const StreamDeckOperationSchema = catalogSchema(
  streamDeckOperationSchemas,
);
export type StreamDeckOperation = Schema.Schema.Type<
  typeof StreamDeckOperationSchema
>;
export function isStreamDeckOperation(operation: {
  type: string;
}): operation is StreamDeckOperation {
  return Object.hasOwn(streamDeckOperationSchemas, operation.type);
}
export const streamDeckOperationLabels = {
  "stream-deck-resources": "List Stream Deck controls, devices and profiles",
  "stream-deck-profile": "Switch to bundled profile",
  "stream-deck-restore-profile": "Restore previous profile",
  "stream-deck-assign": "Assign button",
  "stream-deck-title": "Set title",
  "stream-deck-background": "Set background",
  "stream-deck-state": "Set state",
  "stream-deck-toggle": "Toggle state",
  "stream-deck-value": "Set value",
  "stream-deck-alert": "Show alert",
  "stream-deck-ok": "Show OK",
} satisfies Record<StreamDeckOperation["type"], string>;
export function newStreamDeckOperation(
  type: StreamDeckOperation["type"],
): StreamDeckOperation {
  const target = { controlId: "", buttonId: "" };
  switch (type) {
    case "stream-deck-resources":
      return { type, controlId: "" };
    case "stream-deck-profile":
      return { type, controlId: "", deviceId: "", profile: "" };
    case "stream-deck-restore-profile":
      return { type, controlId: "", deviceId: "" };
    case "stream-deck-assign":
      return {
        type,
        ...target,
        title: "",
        image: "",
        color: "#202020",
        state: 0,
      };
    case "stream-deck-title":
      return { type, ...target, title: "", state: 0 };
    case "stream-deck-background":
      return { type, ...target, image: "", color: "#202020", state: 0 };
    case "stream-deck-state":
      return { type, ...target, state: 0 };
    case "stream-deck-value":
      return { type, ...target, value: "" };
    case "stream-deck-toggle":
    case "stream-deck-alert":
    case "stream-deck-ok":
      return { type, ...target };
  }
}
export const StreamDeckSendResultSchema = Schema.Struct({
  sent: Schema.Boolean,
  matched: Schema.Int,
});
const write = {
  output: StreamDeckSendResultSchema,
  policy: { effect: "write", retry: "never" } as const,
};
const placement = {
  root: "elgato-stream-deck",
  group: "deck",
} as const satisfies AutomationPlacement;
export const streamDeckActionCatalog = bindCatalog(streamDeckOperationSchemas, {
  "stream-deck-resources": {
    placement,
    output: StreamDeckResourcePageSchema,
    policy: { effect: "read", retry: "safe" } as const,
    label: streamDeckOperationLabels["stream-deck-resources"],
    create: () => newStreamDeckOperation("stream-deck-resources"),
  },
  "stream-deck-profile": {
    placement,
    ...write,
    label: streamDeckOperationLabels["stream-deck-profile"],
    create: () => newStreamDeckOperation("stream-deck-profile"),
  },
  "stream-deck-restore-profile": {
    placement,
    ...write,
    label: streamDeckOperationLabels["stream-deck-restore-profile"],
    create: () => newStreamDeckOperation("stream-deck-restore-profile"),
  },
  "stream-deck-assign": {
    placement,
    ...write,
    output: Schema.Struct({
      ...StreamDeckSendResultSchema.fields,
      assignmentId: text(100),
    }),
    label: streamDeckOperationLabels["stream-deck-assign"],
    create: () => newStreamDeckOperation("stream-deck-assign"),
  },
  "stream-deck-title": {
    placement,
    ...write,
    label: streamDeckOperationLabels["stream-deck-title"],
    create: () => newStreamDeckOperation("stream-deck-title"),
  },
  "stream-deck-background": {
    placement,
    ...write,
    label: streamDeckOperationLabels["stream-deck-background"],
    create: () => newStreamDeckOperation("stream-deck-background"),
  },
  "stream-deck-state": {
    placement,
    ...write,
    label: streamDeckOperationLabels["stream-deck-state"],
    create: () => newStreamDeckOperation("stream-deck-state"),
  },
  "stream-deck-toggle": {
    placement,
    ...write,
    label: streamDeckOperationLabels["stream-deck-toggle"],
    create: () => newStreamDeckOperation("stream-deck-toggle"),
  },
  "stream-deck-value": {
    placement,
    ...write,
    label: streamDeckOperationLabels["stream-deck-value"],
    create: () => newStreamDeckOperation("stream-deck-value"),
  },
  "stream-deck-alert": {
    placement,
    ...write,
    label: streamDeckOperationLabels["stream-deck-alert"],
    create: () => newStreamDeckOperation("stream-deck-alert"),
  },
  "stream-deck-ok": {
    placement,
    ...write,
    label: streamDeckOperationLabels["stream-deck-ok"],
    create: () => newStreamDeckOperation("stream-deck-ok"),
  },
});
export const StreamDeckDeviceSchema = Schema.Struct({
  id,
  name: text(100),
  type: Schema.Int,
  columns: Schema.Int,
  rows: Schema.Int,
});
export const StreamDeckProfileSchema = Schema.Struct({
  name: id,
  deviceType: Schema.Int,
});
export type StreamDeckProfile = typeof StreamDeckProfileSchema.Type;
export const StreamDeckInfoSchema = Schema.Struct({
  applicationVersion: text(100),
  platform: text(30),
  profiles: Schema.optional(
    Schema.Array(StreamDeckProfileSchema).check(Schema.isMaxLength(32)),
  ),
  devices: Schema.Array(StreamDeckDeviceSchema).check(Schema.isMaxLength(32)),
  buttons: Schema.Array(
    Schema.Struct({
      buttonId: id,
      actionId: text(100),
      kind: Schema.Literals(["key", "dial"]),
    }),
  ).check(Schema.isMaxLength(128)),
});
export type StreamDeckInfo = Schema.Schema.Type<typeof StreamDeckInfoSchema>;
export const StreamDeckRotationSchema = Schema.Struct({
  buttonId: id,
  assignmentId: text(100),
  ticks: Schema.Int.check(
    Schema.isBetween({ minimum: -32768, maximum: 32767 }),
    Schema.makeFilter((n) => n !== 0 || "Rotation cannot be zero"),
  ),
  pressed: Schema.Boolean,
});
export type StreamDeckRotation = typeof StreamDeckRotationSchema.Type;
export const StreamDeckPollInputSchema = Schema.Struct({
  sessionId: id,
  info: StreamDeckInfoSchema,
  rotations: Schema.optional(
    Schema.Array(StreamDeckRotationSchema).check(Schema.isMaxLength(32)),
  ),
  completion: Schema.NullOr(
    Schema.Struct({
      id,
      error: Schema.NullOr(text(500)),
      matched: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 128 })),
    }),
  ),
});
export type StreamDeckPollInput = Schema.Schema.Type<
  typeof StreamDeckPollInputSchema
>;
const {
  "stream-deck-resources": _read,
  "stream-deck-assign": assign,
  ...commands
} = streamDeckOperationSchemas;
// Only Live can mint an assignment. A discovery read never leaves the host.
const StreamDeckCommandSchema = catalogSchema({
  ...commands,
  "stream-deck-assign": Schema.Struct({ ...assign.fields, assignmentId: id }),
});
export type StreamDeckCommand = typeof StreamDeckCommandSchema.Type;
export const StreamDeckPollOutputSchema = Schema.Struct({
  command: Schema.NullOr(
    Schema.Struct({
      id,
      actionIds: Schema.Array(id).check(Schema.isMaxLength(100)),
      operation: StreamDeckCommandSchema,
    }),
  ),
});
export type StreamDeckPollOutput = Schema.Schema.Type<
  typeof StreamDeckPollOutputSchema
>;
export const StreamDeckCloseInputSchema = Schema.Struct({ sessionId: id });
