import * as Schema from "effect/Schema";
const label = Schema.String.check(Schema.isMaxLength(200));
export const MidiBindingSchema = Schema.Struct({
  port: label,
  channel: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 16 })),
  kind: Schema.Literals(["note", "control", "program"]),
  number: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 127 })),
  automationId: label,
  enabled: Schema.optional(Schema.Boolean),
  anyChannel: Schema.optional(Schema.Boolean),
  anyNumber: Schema.optional(Schema.Boolean),
  mode: Schema.optional(
    Schema.Literals(["press", "release", "change", "fader"]),
  ),
  minimum: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 127 })),
  ),
  maximum: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 127 })),
  ),
});
export type MidiBinding = typeof MidiBindingSchema.Type;
export function faderConflict(bindings: readonly MidiBinding[]) {
  const addresses = new Set<string>();
  for (const binding of bindings) {
    if (binding.mode !== "fader") continue;
    if (
      binding.kind !== "control" ||
      !binding.port ||
      binding.anyChannel ||
      binding.anyNumber
    )
      return "Choose a single input, channel and control number for each fader.";
    if (binding.enabled === false) continue;
    const key = JSON.stringify([binding.port, binding.channel, binding.number]);
    if (addresses.has(key))
      return "Assign each fader to only one enabled action.";
    addresses.add(key);
  }
}
export const MidiConfigurationSchema = Schema.Struct({
  enabled: Schema.Boolean,
  bindings: Schema.Array(MidiBindingSchema).check(Schema.isMaxLength(256)),
});
export type MidiConfiguration = typeof MidiConfigurationSchema.Type;
const sessionId = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(100),
);
export const MidiLearningLeaseSchema = Schema.Struct({
  sessionId,
  remainingMs: Schema.Number.check(
    Schema.isBetween({ minimum: 0, maximum: 30000 }),
  ),
});
export type MidiLearningLease = typeof MidiLearningLeaseSchema.Type;
/** Local monotonic deadline; never serialize it or compare it with wall time. */
export type MidiLearningWindow = { sessionId: string; deadline: number };

/** Anchor at request start so transport/processing delays cannot extend a lease. */
export function localMidiLearning(
  lease: MidiLearningLease,
  requestedAt: number,
): MidiLearningWindow;
export function localMidiLearning(
  lease: MidiLearningLease | null,
  requestedAt: number,
): MidiLearningWindow | null;
export function localMidiLearning(
  lease: MidiLearningLease | null,
  requestedAt: number,
): MidiLearningWindow | null {
  return lease
    ? { sessionId: lease.sessionId, deadline: requestedAt + lease.remainingMs }
    : null;
}
export function midiLearningSession(
  lease: MidiLearningWindow | null,
  now: number,
): string | null {
  return lease && lease.deadline > now ? lease.sessionId : null;
}

/** Capture uses a lower expiry bound; action suppression uses an upper bound.
 * A delayed response may shorten capture, but must never enable live actions early. */
export type MidiInputLearning = {
  capture: MidiLearningWindow;
  suppressUntil: number;
};
export function localMidiInputLearning(
  previous: MidiInputLearning | null,
  lease: MidiLearningLease | null,
  requestedAt: number,
  receivedAt: number,
): MidiInputLearning | null {
  if (!lease) return null;
  const suppressUntil = receivedAt + lease.remainingMs;
  return {
    capture: localMidiLearning(lease, requestedAt),
    suppressUntil:
      previous?.capture.sessionId === lease.sessionId
        ? Math.min(previous.suppressUntil, suppressUntil)
        : suppressUntil,
  };
}
export type MidiInputAdmission =
  | { type: "learn"; sessionId: string }
  | { type: "suppress" }
  | { type: "invoke" };
export function midiInputAdmission(
  learning: MidiInputLearning | null,
  now: number,
): MidiInputAdmission {
  const sessionId = midiLearningSession(learning?.capture ?? null, now);
  if (sessionId) return { type: "learn", sessionId };
  return learning && now < learning.suppressUntil
    ? { type: "suppress" }
    : { type: "invoke" };
}
export const MidiStatusSchema = Schema.Struct({
  connected: Schema.Boolean,
  learningSessionId: Schema.NullOr(sessionId),
  ports: Schema.Array(
    Schema.Struct({
      id: label,
      name: label,
      state: Schema.optional(
        Schema.Literals(["opening", "open", "receiving", "failed"]),
      ),
      error: Schema.optional(Schema.NullOr(label)),
    }),
  ).check(Schema.isMaxLength(32)),
  outputs: Schema.optional(
    Schema.Array(Schema.Struct({ id: label, name: label })).check(
      Schema.isMaxLength(32),
    ),
  ),
  error: Schema.NullOr(label),
  last: Schema.NullOr(
    Schema.Struct({
      learningSessionId: Schema.NullOr(sessionId),
      port: label,
      channel: MidiBindingSchema.fields.channel,
      kind: MidiBindingSchema.fields.kind,
      number: MidiBindingSchema.fields.number,
      id: label,
      value: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 127 })),
    }),
  ),
});
export type MidiStatus = typeof MidiStatusSchema.Type;
export const emptyMidiStatus: MidiStatus = {
  connected: false,
  learningSessionId: null,
  ports: [],
  error: null,
  last: null,
};
export function midiMessage(data: Uint8Array | null) {
  if (!data || data.length < 2 || data[0] < 0x80) return null;
  const command = data[0] >> 4;
  if (command === 12 && data.length === 2 && data[1] <= 127)
    return {
      channel: (data[0] & 15) + 1,
      kind: "program" as const,
      number: data[1],
      value: data[1],
    };
  if (
    data.length !== 3 ||
    ![8, 9, 11].includes(command) ||
    data[1] > 127 ||
    data[2] > 127
  )
    return null;
  return {
    channel: (data[0] & 15) + 1,
    kind: command === 11 ? ("control" as const) : ("note" as const),
    number: data[1],
    value: command === 8 ? 0 : data[2],
  };
}
/** Press/release listeners track their own edge; change listeners admit each value.
 * The finite MIDI address space bounds memory to 256 bindings × 16 × 128 keys.
 * Configuration changes and device disconnects clear the owning matcher. */
export function midiMatcher() {
  const held = new Set<string>();
  return {
    clear: () => held.clear(),
    match(
      port: string,
      data: Uint8Array | null,
      bindings: readonly MidiBinding[],
    ) {
      const message = midiMessage(data);
      if (!message) return [];
      return bindings.flatMap((binding, index) => {
        if (
          binding.enabled === false ||
          binding.mode === "fader" ||
          binding.port !== port ||
          (!binding.anyChannel && binding.channel !== message.channel) ||
          binding.kind !== message.kind ||
          (!binding.anyNumber && binding.number !== message.number)
        )
          return [];
        const key = `${index}:${message.channel}:${message.number}`;
        const wasHeld = held.has(key);
        if (message.value) held.add(key);
        else held.delete(key);
        const mode = binding.mode ?? "press";
        const admitted =
          message.kind === "program" ||
          mode === "change" ||
          (mode === "release"
            ? wasHeld && !message.value
            : !wasHeld && !!message.value);
        if (
          !admitted ||
          message.value < (binding.minimum ?? 0) ||
          message.value > (binding.maximum ?? 127)
        )
          return [];
        return [
          {
            id: binding.automationId,
            fields: {
              midiChannel: message.channel,
              midiControl: message.number,
              midiValue: message.value,
            },
          },
        ];
      });
    },
  };
}

/** Both the current lease and the event must belong to this learner. */
export function learnedMidiPress(
  lease: MidiLearningWindow | null,
  status: MidiStatus,
  sessionId: string,
  now: number,
) {
  return midiLearningSession(lease, now) === sessionId &&
    status.learningSessionId === sessionId &&
    status.last?.learningSessionId === sessionId
    ? status.last
    : null;
}

const MidiChannelOutputSchema = Schema.Struct({
  port: label,
  channel: MidiBindingSchema.fields.channel,
  kind: Schema.Literals(["note-on", "note-off", "control", "program"]),
  number: MidiBindingSchema.fields.number,
  value: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 127 })),
});
export const MidiRawBytesSchema = Schema.Array(
  Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 255 })),
).check(Schema.isMinLength(1), Schema.isMaxLength(4096));
export const MidiOutputSchema = Schema.Union([
  MidiChannelOutputSchema,
  Schema.Struct({
    port: label,
    kind: Schema.Literals(["raw", "sysex"]),
    data: MidiRawBytesSchema,
  }).check(
    Schema.makeFilter((message) => {
      if (message.kind === "sysex")
        return (
          (message.data.length >= 2 &&
            message.data[0] === 0xf0 &&
            message.data.at(-1) === 0xf7 &&
            message.data.slice(1, -1).every((byte) => byte <= 127)) ||
          "SysEx needs F0, data bytes, and F7"
        );
      const status = message.data[0];
      const length =
        status < 0x80
          ? 0
          : status < 0xf0
            ? [0xc, 0xd].includes(status >> 4)
              ? 2
              : 3
            : (
                {
                  241: 2,
                  242: 3,
                  243: 2,
                  246: 1,
                  248: 1,
                  250: 1,
                  251: 1,
                  252: 1,
                  254: 1,
                  255: 1,
                } as Record<number, number>
              )[status];
      return (
        (message.data.length === length &&
          message.data.slice(1).every((byte) => byte <= 127)) ||
        "Enter one complete MIDI message"
      );
    }),
  ),
]);
export type MidiOutput = typeof MidiOutputSchema.Type;
export const MidiOutputJobSchema = Schema.Struct({
  id: label,
  message: MidiOutputSchema,
});
export function midiOutputBytes(message: MidiOutput): number[] {
  if ("data" in message) return [...message.data];
  const command = {
    "note-on": 0x90,
    "note-off": 0x80,
    control: 0xb0,
    program: 0xc0,
  }[message.kind];
  return message.kind === "program"
    ? [command + message.channel - 1, message.number]
    : [command + message.channel - 1, message.number, message.value];
}
