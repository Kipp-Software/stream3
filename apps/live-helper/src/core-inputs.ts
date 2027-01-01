import { BrowserWindow, clipboard, ipcMain } from "electron";
import { join } from "node:path";
import * as Schema from "effect/Schema";
import type { Stream3Client } from "@stream3/client";
import type {
  AutomationRuntimeFields,
  CoreDesktopInputs,
} from "@stream3/contracts";
const controller = Schema.Struct({
  event: Schema.Literals([
    "controller-axis",
    "controller-button",
    "controller-hat",
  ]),
  fields: Schema.Struct({
    controller: Schema.String.check(Schema.isMaxLength(200)),
    index: Schema.Int,
    axis: Schema.optional(Schema.Int),
    button: Schema.optional(Schema.Int),
    pressed: Schema.optional(Schema.Boolean),
    value: Schema.optional(Schema.Number),
    hat: Schema.optional(Schema.Int),
    x: Schema.optional(Schema.Int),
    y: Schema.optional(Schema.Int),
  }),
});
export function liveCoreInputs(
  client: Stream3Client,
  assets: string,
  emit: (event: string, fields: AutomationRuntimeFields) => boolean,
  configureKeyboard: (configuration: CoreDesktopInputs) => Promise<void>,
) {
  const abort = new AbortController();
  let active = false;
  let gamepad: BrowserWindow | undefined;
  let previous: string | null = null;
  let stopped = false;
  let enabled = { clipboard: false, gamepad: false };
  let refreshAt = 0;
  const fail = (error: string) => {
    if (stopped) return;
    stopped = true;
    emit("native-input-error", { error });
    gamepad?.destroy();
    gamepad = undefined;
  };
  const receive = (event: Electron.IpcMainEvent, value: unknown) => {
    if (
      stopped ||
      !gamepad ||
      event.sender !== gamepad.webContents ||
      event.senderFrame !== gamepad.webContents.mainFrame
    )
      return;
    if (!Schema.is(controller)(value)) {
      fail("Invalid controller event");
      return;
    }
    const fields: AutomationRuntimeFields = Object.fromEntries(
      Object.entries(value.fields).filter(([, value]) => value !== undefined),
    );
    if (!emit(value.event, fields))
      fail(
        "Controller events exceed native intake capacity; disable and re-enable inputs to resume",
      );
  };
  ipcMain.on("live:core-controller", receive);
  const tick = async () => {
    if (active || abort.signal.aborted) return;
    active = true;
    try {
      if (Date.now() >= refreshAt) {
        const next = await client.request(
          "/api/controls/core/configuration",
          {},
          {
            signal: AbortSignal.any([abort.signal, AbortSignal.timeout(3000)]),
          },
        );
        refreshAt = Date.now() + 2000;
        await configureKeyboard(next);
        if (JSON.stringify(next) !== JSON.stringify(enabled)) {
          enabled = next;
          stopped = false;
          previous = null;
        }
      }
      if (stopped) return;
      if (enabled.clipboard) {
        const text = await clipboard.readText();
        if (Buffer.byteLength(text) > 16384) {
          fail(
            "Clipboard text exceeds 16 KiB; disable and re-enable inputs to resume",
          );
          return;
        }
        if (
          previous !== null &&
          text !== previous &&
          !emit("clipboard-changed", { text })
        ) {
          fail(
            "Clipboard intake is full; disable and re-enable inputs to resume",
          );
          return;
        }
        previous = text;
      } else previous = null;
      if (enabled.gamepad && !gamepad) {
        const view = new BrowserWindow({
          show: false,
          webPreferences: {
            preload: join(assets, "core-controller-preload.cjs"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            backgroundThrottling: false,
          },
        });
        gamepad = view;
        view.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        view.webContents.on("will-navigate", (event) => event.preventDefault());
        await view.loadFile(join(assets, "core-controller.html"));
      }
      if (!enabled.gamepad && gamepad) {
        gamepad.destroy();
        gamepad = undefined;
      }
    } catch (error) {
      if (!abort.signal.aborted)
        fail(
          error instanceof Error ? error.message : "Native input unavailable",
        );
    } finally {
      active = false;
    }
  };
  const timer = setInterval(() => void tick(), 250);
  void tick();
  return {
    close() {
      abort.abort();
      clearInterval(timer);
      ipcMain.removeListener("live:core-controller", receive);
      gamepad?.destroy();
    },
  };
}
