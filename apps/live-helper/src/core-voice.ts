import { BrowserWindow, ipcMain, session } from "electron";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { Stream3Client } from "@stream3/client";
import {
  type AutomationRuntimeFields,
  type CoreVoiceConfiguration,
} from "@stream3/contracts";

export function liveCoreVoice(
  client: Stream3Client,
  assets: string,
  emit: (event: string, fields: AutomationRuntimeFields) => boolean,
) {
  let window: BrowserWindow | undefined;
  let identity = "";
  let stopped = false;
  let processing = false;
  let closed = false;
  let generation = 0;
  let abort = new AbortController();
  const queue: { id: string; audio: string }[] = [];
  const stop = () => {
    generation++;
    abort.abort();
    abort = new AbortController();
    window?.destroy();
    window = undefined;
    queue.splice(0);
  };
  const fail = (message: string) => {
    stopped = true;
    stop();
    emit("voice-log", { message });
  };
  const drain = async () => {
    if (processing || closed || stopped) return;
    processing = true;
    const current = generation;
    try {
      while (queue.length && current === generation) {
        const sample = queue[0];
        await client.request("/api/controls/core/voice", sample, {
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(65000)]),
        });
        queue.shift();
      }
    } catch (error) {
      if (current === generation)
        fail(
          error instanceof Error ? error.message : "Speech recognition failed",
        );
    } finally {
      processing = false;
    }
  };
  const receive = (event: Electron.IpcMainEvent, value: unknown) => {
    if (
      !window ||
      event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame ||
      stopped
    )
      return;
    if (typeof value === "string") {
      fail(value.slice(0, 4096));
      return;
    }
    if (!(value instanceof Uint8Array) || value.byteLength !== 160000) {
      fail("Invalid microphone audio");
      return;
    }
    if (queue.length >= 4) {
      fail(
        "Voice recognition fell behind; capture stopped. Disable and re-enable voice to resume.",
      );
      return;
    }
    queue.push({
      id: randomUUID(),
      audio: Buffer.from(value).toString("base64"),
    });
    void drain();
  };
  ipcMain.on("live:core-voice", receive);
  return {
    async configure(configuration: CoreVoiceConfiguration | undefined) {
      const next = JSON.stringify(configuration);
      if (next === identity || closed) return;
      identity = next;
      stop();
      stopped = false;
      if (!configuration?.enabled) return;
      if (!configuration.executable || !configuration.model) {
        fail("Select whisper-cli and a model before enabling voice");
        return;
      }
      const voiceSession = session.fromPartition("persist:live-core-voice");
      voiceSession.setPermissionRequestHandler(
        (contents, permission, callback) =>
          callback(contents === window?.webContents && permission === "media"),
      );
      voiceSession.setPermissionCheckHandler(
        (contents, permission) =>
          contents === window?.webContents && permission === "media",
      );
      const view = new BrowserWindow({
        show: false,
        webPreferences: {
          session: voiceSession,
          preload: join(assets, "core-voice-preload.cjs"),
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          backgroundThrottling: false,
        },
      });
      window = view;
      view.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      view.webContents.on("will-navigate", (event) => event.preventDefault());
      try {
        await view.loadFile(join(assets, "core-voice.html"));
      } catch (error) {
        fail(
          error instanceof Error ? error.message : "Microphone window failed",
        );
      }
    },
    close() {
      closed = true;
      stop();
      ipcMain.removeListener("live:core-voice", receive);
    },
  };
}
