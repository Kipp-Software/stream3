import {
  isAutomationValue,
  type AutomationInput,
  type AutomationRuntimeFields,
} from "@stream3/contracts";
import { showNotification } from "./notification.ts";
import { liveCoreVoice } from "./core-voice.ts";
import { nativeCoreInput } from "./core-input.ts";
import { liveCoreInputs } from "./core-inputs.ts";
import { BrowserWindow, Notification, ipcMain } from "electron";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { Stream3Client } from "@stream3/client";

/** The helper owns visible native prompts and notification lifetimes independently of Studio. */
export function liveCore(client: Stream3Client, assets: string) {
  const abort = new AbortController();
  let window: BrowserWindow | undefined;
  const notifications = new Set<Notification>();
  const pending: AutomationInput[] = [];
  const enqueue = (event: string, fields: AutomationRuntimeFields) => {
    if (!Object.values(fields).every(isAutomationValue)) {
      console.error("Native event exceeds automation value limits");
      return false;
    }
    if (pending.length >= (event === "native-input-error" ? 64 : 63)) {
      console.error(
        "Native event queue full; notifications disabled until delivery recovers",
      );
      return false;
    }
    pending.push({
      id: randomUUID(),
      type: "event",
      source: "core",
      event,
      userId: "",
      fields,
    });
    return true;
  };
  const voice = liveCoreVoice(client, assets, enqueue);
  const keyboard = nativeCoreInput(enqueue);
  const inputs = liveCoreInputs(
    client,
    assets,
    enqueue,
    async (configuration) => {
      await keyboard.configure(configuration);
      await voice.configure(configuration.voice);
    },
  );
  let draining = false;
  const flush = async () => {
    if (draining || !pending.length || abort.signal.aborted) return;
    draining = true;
    const inputs = pending.slice();
    try {
      await client.request(
        "/api/controls/core/events",
        { inputs },
        { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(5000)]) },
      );
      pending.splice(0, inputs.length);
    } catch (error) {
      if (!abort.signal.aborted)
        console.error(
          "Native input delivery:",
          error instanceof Error ? error.message : error,
        );
    } finally {
      draining = false;
    }
  };
  const tick = async () => {
    const job = await client.request(
      "/api/controls/core/next",
      {},
      { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(5000)]) },
    );
    if (!job) return;
    let result: AutomationRuntimeFields = {};
    let error: string | null = null;
    try {
      if (job.operation.type === "keyboard-press")
        result = await keyboard.press(job.operation);
      else if (job.operation.type === "notification") {
        if (!Notification.isSupported())
          throw new Error("Desktop notifications are unavailable");
        if (notifications.size >= 16 || pending.length >= 48)
          throw new Error("Notification delivery is at capacity");
        const notification = new Notification({
          title: job.operation.title,
          body: job.operation.body,
        });
        notifications.add(notification);
        const title = job.operation.title;
        await showNotification(
          notification,
          abort.signal,
          () => {
            enqueue("notification-activated", { id: job.id, title });
          },
          () => {
            notifications.delete(notification);
          },
        );
        result = { shown: true };
      } else {
        const operation = job.operation;
        result = await new Promise<AutomationRuntimeFields>(
          (resolve, reject) => {
            const prompt = new BrowserWindow({
              width: 440,
              height: 250,
              show: false,
              title: operation.title,
              backgroundColor: "#191919",
              webPreferences: {
                preload: join(assets, "core-preload.cjs"),
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: true,
              },
            });
            window = prompt;
            let finished = false;
            const done = (value: AutomationRuntimeFields) => {
              if (finished) return;
              finished = true;
              clearTimeout(timer);
              clearInterval(check);
              ipcMain.removeListener("live:core-input", receive);
              resolve(value);
              if (!prompt.isDestroyed()) prompt.destroy();
            };
            const receive = (event: Electron.IpcMainEvent, value: unknown) => {
              if (
                event.sender !== prompt.webContents ||
                event.senderFrame !== prompt.webContents.mainFrame
              )
                return;
              if (typeof value === "string" && value.length <= 4096)
                done({ cancelled: false, value });
              else if (value === null) done({ cancelled: true, value: null });
            };
            ipcMain.on("live:core-input", receive);
            const timer = setTimeout(
              () => done({ cancelled: true, value: null }),
              operation.timeoutMs,
            );
            let checking = false;
            const check = setInterval(() => {
              if (checking) return;
              checking = true;
              void client
                .request(
                  "/api/controls/core/active",
                  { id: job.id },
                  {
                    signal: AbortSignal.any([
                      abort.signal,
                      AbortSignal.timeout(2000),
                    ]),
                  },
                )
                .then(({ active }) => {
                  if (!active) done({ cancelled: true, value: null });
                })
                .catch(() => done({ cancelled: true, value: null }))
                .finally(() => {
                  checking = false;
                });
            }, 500);
            prompt.once("closed", () => {
              window = undefined;
              done({ cancelled: true, value: null });
            });
            prompt.webContents.setWindowOpenHandler(() => ({
              action: "deny",
            }));
            prompt.webContents.on("will-navigate", (event) =>
              event.preventDefault(),
            );
            void prompt
              .loadFile(join(assets, "core-prompt.html"))
              .then(() => {
                prompt.webContents.send("live:core-prompt", operation);
                prompt.show();
              })
              .catch((error) => {
                done({ cancelled: true, value: null });
                reject(error);
              });
          },
        );
      }
    } catch (cause) {
      error =
        cause instanceof Error ? cause.message : "Native operation failed";
    }
    await client.request(
      "/api/controls/core/complete",
      { id: job.id, error, result },
      { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(5000)]) },
    );
  };
  const poll = async () => {
    while (!abort.signal.aborted) {
      try {
        await tick();
      } catch (cause) {
        if (abort.signal.aborted) return;
        console.error(
          "Native operation:",
          cause instanceof Error ? cause.message : cause,
        );
        await wait(250, undefined, { signal: abort.signal }).catch(() => {});
      }
    }
  };
  const eventTimer = setInterval(() => void flush(), 250);
  void poll();
  return {
    emit: enqueue,
    close() {
      inputs.close();
      keyboard.close();
      voice.close();
      clearInterval(eventTimer);
      abort.abort();
      window?.destroy();
    },
  };
}
