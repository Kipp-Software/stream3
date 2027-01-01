import { liveCore } from "./core.ts";
import { app, globalShortcut, Menu } from "electron";
import { liveAudio } from "./player.ts";
import { automationHotkeys } from "./hotkeys.ts";
import { Stream3Client } from "@stream3/client";
import { DesktopFileName } from "@stream3/contracts";
import { randomUUID } from "node:crypto";
import { liveMidi } from "./midi.ts";

// Wayland global shortcuts use the desktop portal rather than X11 grabs.
if (process.platform === "win32") app.setAppUserModelId("app.stream3.desktop");
if (process.platform === "linux") {
  app.setDesktopName(DesktopFileName);
  app.commandLine.appendSwitch("enable-features", "GlobalShortcutsPortal");
  app.commandLine.appendSwitch("enable-speech-dispatcher");
}
if (process.platform === "win32") Menu.setApplicationMenu(null);
app.setName("stream3 live helper");
const directory = process.env.STREAM3_LIVE_HELPER_DATA_DIR;
if (!directory || !process.send)
  throw new Error("Live helper must be launched by its owner");
app.setPath("userData", directory);
let core: ReturnType<typeof liveCore> | undefined;
let player: ReturnType<typeof liveAudio> | undefined;
let midi: ReturnType<typeof liveMidi> | undefined;
let shortcuts: ReturnType<typeof automationHotkeys> | undefined;
let shortcutTimer: ReturnType<typeof setInterval> | undefined;
let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  if (shortcutTimer) clearInterval(shortcutTimer);
  shortcuts?.close();
  core?.close();
  midi?.close();
  void (player?.close() ?? Promise.resolve()).finally(() => app.quit());
};
process.once("disconnect", stop);
process.once("SIGTERM", stop);
app.on("window-all-closed", () => {});
const connection = new Promise<{ url: string; token: string }>(
  (resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Live helper owner did not initialize")),
      10000,
    );
    process.once("message", (value) => {
      clearTimeout(timer);
      if (
        !value ||
        typeof value !== "object" ||
        !("url" in value) ||
        typeof value.url !== "string" ||
        !("token" in value) ||
        typeof value.token !== "string"
      ) {
        reject(new Error("Invalid live helper connection"));
        return;
      }
      const url = new URL(value.url);
      if (url.protocol !== "http:" || url.hostname !== "127.0.0.1") {
        reject(new Error("Live helper requires a local connection"));
        return;
      }
      resolve({ url: url.origin, token: value.token });
    });
  },
);
void Promise.all([app.whenReady(), connection])
  .then(([, connection]) => {
    if (stopping) return;
    app.dock?.hide();

    const client = new Stream3Client({ ...connection, name: "Live shortcuts" });
    const assets = process.env.STREAM3_LIVE_HELPER_ASSETS;
    if (!assets) throw new Error("Live helper assets are unavailable");
    core = liveCore(client, assets);
    player = liveAudio(connection, assets);
    midi = liveMidi(client, assets, core.emit);
    shortcuts = automationHotkeys({
      registrar: globalShortcut,
      read: async () =>
        (
          await client.request(
            "/api/controls/list",
            {},
            { signal: AbortSignal.timeout(3000) },
          )
        ).hotkeys,
      invoke: (id) =>
        client.request(
          "/api/controls/invoke",
          { id, requestId: randomUUID(), fields: {} },
          { signal: AbortSignal.timeout(5000) },
        ),
      error: (message) => {
        console.error("Automation shortcut:", message);
        process.send?.({ shortcutErrors: shortcuts?.errors() ?? [message] });
      },
    });
    const refresh = () => {
      void shortcuts
        ?.refresh()
        .then(() =>
          process.send?.({ shortcutErrors: shortcuts?.errors() ?? [] }),
        )
        .catch((error: unknown) => {
          const message =
            error instanceof Error ? error.message : "Could not load shortcuts";
          process.send?.({ shortcutErrors: [message] });
        });
    };
    refresh();
    shortcutTimer = setInterval(refresh, 5000);
    process.send?.({ ready: true });
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
