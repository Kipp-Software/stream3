import { midiFaders } from "./midi-faders.ts";
import { BrowserWindow, ipcMain, session } from "electron";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import * as Schema from "effect/Schema";
import {
  emptyMidiStatus,
  midiOutputBytes,
  midiLearningSession,
  localMidiInputLearning,
  midiInputAdmission,
  type MidiInputLearning,
  midiMatcher,
  midiMessage,
  type MidiBinding,
  type MidiStatus,
  type AutomationRuntimeFields,
} from "@stream3/contracts";
import type { Stream3Client } from "@stream3/client";
const decode = Schema.decodeUnknownSync(
  Schema.Union([
    Schema.Struct({
      type: Schema.Literal("sent"),
      id: Schema.String,
      error: Schema.NullOr(Schema.String),
    }),
    Schema.Struct({
      type: Schema.Literal("message"),
      port: Schema.String.check(Schema.isMaxLength(200)),
      data: Schema.Array(
        Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 255 })),
      ).check(Schema.isMaxLength(4096)),
    }),
    Schema.Struct({
      type: Schema.Literal("ports"),
      truncated: Schema.Boolean,
      outputs: Schema.optional(
        Schema.Array(
          Schema.Struct({ id: Schema.String, name: Schema.String }),
        ).check(Schema.isMaxLength(32)),
      ),
      ports: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          state: Schema.optional(
            Schema.Literals(["opening", "open", "receiving", "failed"]),
          ),
          error: Schema.optional(Schema.NullOr(Schema.String)),
        }),
      ).check(Schema.isMaxLength(32)),
    }),
    Schema.Struct({ type: Schema.Literal("error"), error: Schema.String }),
  ]),
);

/** Owns MIDI ports and admission independently of every Studio window. */
export function liveMidi(
  client: Stream3Client,
  assets: string,
  emit?: (event: string, fields: AutomationRuntimeFields) => boolean,
) {
  let window: BrowserWindow | undefined;
  let bindings: readonly MidiBinding[] = [];
  let revision = -1;
  let overflowed = false;
  let learning: MidiInputLearning | null = null;
  let closed = false;
  let refreshing = false;
  let status: MidiStatus = emptyMidiStatus;
  let dirty = true;
  const matcher = midiMatcher();
  const faders = midiFaders();
  const raw = (port: string, data: Uint8Array) =>
    !emit ||
    emit("midi-message", {
      port,
      raw: Buffer.from(data).toString("hex"),
      channel: data[0] < 240 ? (data[0] & 15) + 1 : 0,
      command: data[0],
      number: data[1] ?? 0,
      value: data[2] ?? 0,
    });
  const pending = new Set<string>();
  const abort = new AbortController();
  const publish = () => {
    if (dirty && process.connected) {
      process.send?.({ midi: status });
      dirty = false;
    }
  };
  const update = (value: Partial<MidiStatus>) => {
    status = { ...status, ...value };
    dirty = true;
  };
  let outputReply: {
    id: string;
    finish: (error: string | null) => void;
  } | null = null;
  const receive = (event: Electron.IpcMainEvent, payload: unknown) => {
    if (
      !window ||
      event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame
    )
      return;
    let input;
    try {
      input = decode(payload);
    } catch {
      update({
        error: "Invalid or oversized MIDI helper message was rejected",
      });
      return;
    }
    if (input.type === "sent") {
      if (outputReply?.id === input.id) outputReply.finish(input.error);
      return;
    }
    if (input.type === "error") {
      update({ connected: false, error: input.error.slice(0, 200) });
      return;
    }
    if (input.type === "ports") {
      matcher.clear();
      faders.clear();
      update({
        connected: true,
        outputs: input.outputs?.map((port) => ({
          id: port.id.slice(0, 200),
          name: port.name.slice(0, 200),
        })),
        ports: input.ports.map((port) => ({
          id: port.id.slice(0, 200),
          name: port.name.slice(0, 200),
          state: port.state,
          error: port.error?.slice(0, 200) ?? null,
        })),
        error: input.truncated
          ? "Only the first 32 connected MIDI inputs are supported"
          : null,
      });
      return;
    }
    const data = Uint8Array.from(input.data);
    const admission = midiInputAdmission(learning, performance.now());
    if (
      !faders.offer(input.port, data, admission.type === "invoke") &&
      !raw(input.port, data)
    ) {
      faders.clear();
      overflowed = true;
      update({
        connected: false,
        error: "MIDI intake capacity exceeded; toggle MIDI to resume",
      });
      window?.destroy();
      window = undefined;
      return;
    }
    const message = midiMessage(data);
    const learningSessionId =
      admission.type === "learn" ? admission.sessionId : null;
    update({ learningSessionId });
    if (message && (message.kind === "program" || message.value))
      update({
        last: {
          learningSessionId,
          ...message,
          port: input.port,

          id: randomUUID(),
        },
      });
    if (admission.type !== "invoke") {
      matcher.clear();
      return;
    }
    for (const match of matcher.match(input.port, data, bindings)) {
      if (pending.has(match.id) || pending.size >= 32) {
        update({
          error:
            "A MIDI action is still being admitted; this press was not submitted",
        });
        continue;
      }
      pending.add(match.id);
      void client
        .request(
          "/api/controls/invoke",
          { id: match.id, requestId: randomUUID(), fields: match.fields },
          {
            signal: AbortSignal.any([abort.signal, AbortSignal.timeout(5000)]),
          },
        )
        .catch((error: unknown) =>
          update({
            error: (error instanceof Error
              ? error.message
              : "MIDI action failed"
            ).slice(0, 200),
          }),
        )
        .finally(() => pending.delete(match.id));
    }
  };
  ipcMain.on("live:midi", receive);
  const release = () => {
    window?.destroy();
    window = undefined;
    matcher.clear();
    faders.clear();
    update({ ...emptyMidiStatus });
  };
  const refresh = async () => {
    if (refreshing || closed) return;
    refreshing = true;
    try {
      const requestedAt = performance.now();
      const configuration = await client.request(
        "/api/controls/midi",
        {},
        { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(3000)]) },
      );
      if (closed) return;
      learning = localMidiInputLearning(
        learning,
        configuration.learning,
        requestedAt,
        performance.now(),
      );
      update({
        learningSessionId: midiLearningSession(
          learning?.capture ?? null,
          performance.now(),
        ),
      });
      if (revision !== configuration.revision) {
        overflowed = false;
        bindings = configuration.bindings;
        revision = configuration.revision;
        faders.configure(bindings, revision);
        matcher.clear();
      }
      if (!configuration.enabled) {
        if (window) release();
        return;
      }
      if (overflowed) return;
      if (!window) {
        const midiSession = session.fromPartition("persist:live-midi");
        midiSession.setPermissionRequestHandler(
          (contents, permission, callback) =>
            callback(
              contents === window?.webContents &&
                (permission === "midi" || permission === "midiSysex"),
            ),
        );
        midiSession.setPermissionCheckHandler(
          (contents, permission) =>
            contents === window?.webContents &&
            (permission === "midi" || permission === "midiSysex"),
        );
        window = new BrowserWindow({
          show: false,
          webPreferences: {
            session: midiSession,
            preload: join(assets, "midi-preload.cjs"),
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            backgroundThrottling: false,
          },
        });
        window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        window.webContents.on("render-process-gone", () => {
          release();
          update({ error: "MIDI input renderer stopped; reconnecting" });
        });
        await window.loadFile(join(assets, "midi.html")).catch((error) => {
          release();
          throw error;
        });
      }
    } catch (error) {
      if (!closed)
        update({
          error: (error instanceof Error
            ? error.message
            : "MIDI configuration unavailable"
          ).slice(0, 200),
        });
    } finally {
      refreshing = false;
    }
  };
  void refresh();
  let sending = false;
  const sendOutput = async () => {
    if (closed || sending || !window || !status.connected) return;
    sending = true;
    try {
      const job = await client.request(
        "/api/controls/midi/output/next",
        {},
        { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(2000)]) },
      );
      if (!job || closed) return;
      const error = await new Promise<string | null>((resolve) => {
        const timer = setTimeout(
          () =>
            finish("MIDI send acknowledgement timed out; outcome uncertain"),
          2000,
        );
        const finish = (error: string | null) => {
          clearTimeout(timer);
          outputReply = null;
          resolve(error);
        };
        outputReply = { id: job.id, finish };
        if (!window) finish("MIDI helper disconnected before send");
        else
          window.webContents.send("live:midi-output", {
            id: job.id,
            port: job.message.port,
            data: midiOutputBytes(job.message),
          });
      });
      if (!closed)
        await client.request(
          "/api/controls/midi/output/complete",
          { id: job.id, error },
          {
            signal: AbortSignal.any([abort.signal, AbortSignal.timeout(2000)]),
          },
        );
    } catch (cause) {
      if (!closed)
        update({
          error: (cause instanceof Error
            ? cause.message
            : "MIDI output failed"
          ).slice(0, 200),
        });
    } finally {
      sending = false;
    }
  };
  const outputs = setInterval(() => void sendOutput(), 100);
  const poll = setInterval(() => void refresh(), 1000);
  const reports = setInterval(publish, 100);
  const faderTimer = setInterval(() => {
    if (!window || closed || overflowed || !status.connected) return;
    faders.flush(
      raw,
      async (sample) => {
        if (midiInputAdmission(learning, performance.now()).type !== "invoke")
          return;
        await client.request(
          "/api/controls/midi/fader",
          {
            requestId: randomUUID(),
            index: sample.index,
            expectedRevision: sample.revision,
            value: sample.data[2],
          },
          {
            signal: AbortSignal.any([abort.signal, AbortSignal.timeout(5000)]),
          },
        );
      },
      (reason) =>
        update({
          error:
            reason instanceof Error
              ? reason.message.slice(0, 200)
              : "Could not submit the MIDI fader value.",
        }),
    );
  }, 125);
  return {
    close() {
      closed = true;
      abort.abort();
      clearInterval(poll);
      clearInterval(outputs);
      outputReply?.finish("MIDI helper stopped; send outcome uncertain");
      clearInterval(reports);
      clearInterval(faderTimer);
      ipcMain.removeListener("live:midi", receive);
      release();
    },
  };
}
