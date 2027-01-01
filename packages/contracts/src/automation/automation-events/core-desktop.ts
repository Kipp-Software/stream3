import * as Schema from "effect/Schema";
import { defineIntegration } from "../automation-integration";
const text = Schema.String.check(Schema.isMaxLength(4096));
const base = {
  version: 1,
  visibility: "restricted",
  delivery: "durable",
} as const;
const file = Schema.Struct({ watcher: text, path: text, previousPath: text });
export const coreDesktopEvents = defineIntegration("core", {
  events: {
    "controller-hat": {
      placement: { root: "system", group: "desktop" },
      ...base,
      label: "Controller D-pad / hat",
      example: { controller: "Gamepad", index: 0, hat: 0, x: 1, y: 0 },
      payload: Schema.Struct({
        controller: text,
        index: Schema.Int,
        hat: Schema.Int,
        x: Schema.Int,
        y: Schema.Int,
      }),
    },
    "voice-command": {
      placement: { root: "system", group: "desktop" },
      example: {
        id: "mute",
        phrase: "mute microphone",
        text: "mute microphone",
      },
      ...base,
      label: "Voice command",
      payload: Schema.Struct({ id: text, phrase: text, text: Schema.String }),
    },
    "voice-dictation": {
      placement: { root: "system", group: "desktop" },
      example: { text: "hello world" },
      ...base,
      label: "Voice dictation",
      payload: Schema.Struct({ text: Schema.String }),
    },
    "voice-log": {
      placement: { root: "system", group: "desktop" },
      example: { message: "Transcription completed" },
      ...base,
      label: "Voice log",
      payload: Schema.Struct({ message: text }),
    },
    "clipboard-changed": {
      placement: { root: "system", group: "desktop" },
      example: { text: "Copied text" },
      ...base,
      label: "Clipboard changed",
      payload: Schema.Struct({
        text: Schema.String.check(Schema.isMaxLength(16384)),
      }),
    },
    "controller-axis": {
      placement: { root: "system", group: "desktop" },
      example: { controller: "Gamepad", index: 0, axis: 0, value: 0.5 },
      ...base,
      label: "Controller axis",
      payload: Schema.Struct({
        controller: text,
        index: Schema.Int,
        axis: Schema.Int,
        value: Schema.Number,
      }),
    },
    "controller-button": {
      placement: { root: "system", group: "desktop" },
      example: {
        controller: "Gamepad",
        index: 0,
        button: 0,
        pressed: true,
        value: 1,
      },
      ...base,
      label: "Controller button",
      payload: Schema.Struct({
        controller: text,
        index: Schema.Int,
        button: Schema.Int,
        pressed: Schema.Boolean,
        value: Schema.Number,
      }),
    },
    "midi-message": {
      placement: { root: "system", group: "desktop" },
      example: {
        port: "input",
        raw: "903c7f",
        channel: 1,
        command: 144,
        number: 60,
        value: 127,
      },
      ...base,
      label: "MIDI message",
      payload: Schema.Struct({
        port: text,
        raw: Schema.String.check(Schema.isMaxLength(8192)),
        channel: Schema.Int,
        command: Schema.Int,
        number: Schema.Int,
        value: Schema.Int,
      }),
    },
    "native-input-error": {
      placement: { root: "system", group: "desktop" },
      example: { error: "Input stopped" },
      ...base,
      label: "Native input error",
      payload: Schema.Struct({ error: text }),
    },
    "notification-activated": {
      placement: { root: "system", group: "desktop" },
      example: { id: "notification", title: "stream3" },
      ...base,
      label: "Notification activated",
      payload: Schema.Struct({ id: text, title: text }),
    },
    "file-created": {
      placement: { root: "system", group: "desktop" },
      example: {
        watcher: "files",
        path: "/files/created.txt",
        previousPath: "",
      },
      ...base,
      label: "File created",
      payload: file,
    },
    "file-changed": {
      placement: { root: "system", group: "desktop" },
      example: {
        watcher: "files",
        path: "/files/changed.txt",
        previousPath: "",
      },
      ...base,
      label: "File changed",
      payload: file,
    },
    "file-deleted": {
      placement: { root: "system", group: "desktop" },
      example: {
        watcher: "files",
        path: "/files/deleted.txt",
        previousPath: "",
      },
      ...base,
      label: "File deleted",
      payload: file,
    },
    "file-renamed": {
      placement: { root: "system", group: "desktop" },
      example: {
        watcher: "files",
        path: "/files/new.txt",
        previousPath: "/files/old.txt",
      },
      ...base,
      label: "File renamed",
      payload: file,
    },
    "file-tail": {
      placement: { root: "system", group: "desktop" },
      example: { watcher: "log", path: "/files/log.txt", line: "New line" },
      ...base,
      label: "File tail line",
      payload: Schema.Struct({
        watcher: text,
        path: text,
        line: Schema.String.check(Schema.isMaxLength(16384)),
      }),
    },
    "watcher-error": {
      placement: { root: "system", group: "desktop" },
      example: {
        watcher: "files",
        path: "/files",
        error: "Folder unavailable",
      },
      ...base,
      label: "File watcher error",
      payload: Schema.Struct({ watcher: text, path: text, error: text }),
    },
  },
  operations: {},
}).events;
