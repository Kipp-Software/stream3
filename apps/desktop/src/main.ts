import {
  installProcessDiagnostics,
  readDiagnosticTail,
} from "@stream3/live/process-diagnostics";
import {
  redactDiagnostic,
  redactDiagnosticValue,
} from "@stream3/live/diagnostic-redaction";
import {
  centeredWindowBounds,
  initialWindowBounds,
  fitWindowBounds,
} from "./window-geometry.mts";
import { confirmInstalledApplication } from "../../server/src/application-state.ts";
import {
  prepareApplicationRelease,
  applicationRelease,
  preflightApplicationUpdate,
  applicationRuntimeLayout,
} from "../../server/src/application-release.ts";
import {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  Menu,
  dialog,
  clipboard,
  Tray,
  nativeImage,
  screen,
} from "electron";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { captureSettingsUrl, externalUrl } from "./external.mts";
import { developerLab } from "./mock-lab.mts";
import { studioLinks } from "./studio-links.mts";
import { readStepClipboardText, writeClipboardText } from "./clipboard.mts";
import {
  stopHost,
  parseHostConnection,
  type HostConnection,
} from "../../server/src/studio-maintenance.ts";
import type { UpdateActivity } from "./update-controller.mts";
import { updateManager } from "./updates.mts";
import { retireApplicationWhenIdle } from "../../server/src/application-update.ts";

import { stopLive } from "../../server/src/live-maintenance.ts";
import {
  compactInstallation,
  restoreInstallation,
  inspectInstallationBackup,
  recoverInstallationRestore,
} from "../../server/src/persistence/installation-backup.ts";
import { createHostSupervisor } from "./host-supervisor.mts";
import { createStartupSplash } from "./startup-splash.mts";
import {
  initialStudioPath,
  studioTitleBarOverlay,
  type StudioTarget,
} from "./studio-window.mts";
import { Stream3Client } from "@stream3/client";
import {
  ProtocolVersion,
  AppVersion,
  assertDesktopTarget,
  DesktopFileName,
} from "@stream3/contracts";
import { setTimeout as wait } from "node:timers/promises";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
assertDesktopTarget(process.platform, process.arch);
if (process.platform === "win32") app.setAppUserModelId("app.stream3.desktop");
if (process.platform === "linux") app.setDesktopName(DesktopFileName);
let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let studioMenu: Menu;
let quitting = false;
const root = resolve(__dirname, "..");
const appIcon = join(__dirname, "assets", "icon.png");
const directory =
  process.env.STREAM3_DATA_DIR || join(app.getPath("userData"), "studio");
const mockLab = developerLab(app.isPackaged, process.env);
if (process.env.STREAM3_DEV_SESSION === "1") {
  app.setPath("userData", join(directory, "desktop"));
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => app.quit());
}
const primaryInstance = app.requestSingleInstanceLock();
const diagnostics = primaryInstance
  ? installProcessDiagnostics(join(directory, "desktop.log"), "desktop")
  : undefined;
let startupState: "starting" | "ready" | "failed" = "starting";
const port = Number(process.env.STREAM3_PORT || 43130);
const connectionFile = join(directory, "connection.json");
let connection: HostConnection;
const developmentRestartFile =
  !app.isPackaged && process.env.STREAM3_DEV_HOST_RESTART;
const readHostConnection = () =>
  existsSync(connectionFile)
    ? parseHostConnection(JSON.parse(readFileSync(connectionFile, "utf8")))
    : null;
const supervisor = createHostSupervisor({
  connectionFile,
  ...(developmentRestartFile
    ? {
        external: {
          restart: async () => {
            writeFileSync(developmentRestartFile, randomUUID(), {
              mode: 0o600,
            });
          },
        },
      }
    : {}),
  read: readHostConnection,
  probe: async (candidate) => {
    const client = new Stream3Client({
      ...candidate,
      name: "Desktop supervisor",
    });
    const health = await client.request(
      "/api/host/health",
      {},
      { signal: AbortSignal.timeout(2000) },
    );
    if (health.pid !== candidate.pid)
      throw new Error(
        "The connection file belongs to a different host process",
      );
    if (
      health.protocolVersion !== ProtocolVersion ||
      health.appVersion !== AppVersion
    )
      throw new Error(
        "The application update is incomplete. Reopen stream3 to finish activating the matching release.",
      );
    connection = candidate;
  },
  running: (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
      throw error;
    }
  },
  wait,
  stopStudio: stopHost,
  shutdownLive: () =>
    stopLive(join(directory, "live"), {
      intent: "shutdown",
      // Allow time for output acknowledgement and engine shutdown.
      signal: AbortSignal.timeout(90000),
    }),
  launch: () => {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    // Switching between Node and ad-hoc Electron resets macOS Keychain
    // partition trust when either process updates an account token.
    const executable =
      (!app.isPackaged && process.env.STREAM3_DEV_NODE) || process.execPath;
    const hostChild = spawn(executable, [join(root, "server/main.mjs")], {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: "1",
        STREAM3_DATA_DIR: directory,
        STREAM3_PORT: String(port),
        STREAM3_WEB_ROOT: join(root, "web"),
        STREAM3_DEV_APP_ROOT: app.isPackaged ? undefined : root,
      },
    });
    let launchFailed = false;
    hostChild.once("error", (error) => {
      launchFailed = true;
      diagnostics?.record("host-launch-failed", error.message);
    });
    hostChild.on("exit", (code, signal) =>
      diagnostics?.record(
        "host-exit",
        `pid=${hostChild.pid} code=${code} signal=${signal}`,
      ),
    );
    hostChild.unref();
    return () =>
      launchFailed ||
      hostChild.exitCode !== null ||
      hostChild.signalCode !== null;
  },
  changed: (status) => {
    diagnostics?.record("host-state", JSON.stringify(status));
    tray?.setToolTip(
      `stream3 | ${status.status === "ready" ? "Studio connected" : status.status}`,
    );
  },
});
let healthTimer: ReturnType<typeof setInterval> | undefined;
const applicationLifetime = new AbortController();
const splash = createStartupSplash(
  () => {
    const size = { width: 288, height: 152 };
    return new BrowserWindow({
      ...(compositorPlacesWindows()
        ? size
        : centeredWindowBounds(
            screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
              .workArea,
            size,
          )),
      title: "stream3",
      icon: appIcon,
      show: false,
      frame: false,
      resizable: false,
      fullscreenable: false,
      backgroundColor: "#111113",
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
  },
  join(__dirname, "assets", "splash.html"),
  (error) => diagnostics?.record("splash-failed", String(error)),
);
let pendingUpdateWindow: BrowserWindow | undefined;
function dismissPendingUpdate() {
  const pending = pendingUpdateWindow;
  pendingUpdateWindow = undefined;
  pending?.close();
}
function waitingForIdle() {
  tray?.setToolTip("stream3 | Update pending");
  if (window || pendingUpdateWindow) return;
  splash.dismiss();
  const pending = new BrowserWindow({
    icon: appIcon,
    width: 480,
    height: 200,
    resizable: false,
    title: "stream3",
    backgroundColor: "#111113",
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  pendingUpdateWindow = pending;
  pending.on("closed", () => {
    if (pendingUpdateWindow === pending) app.quit();
  });
  void pending.loadURL(
    "data:text/html;charset=utf-8," +
      encodeURIComponent(
        `<html lang="en"><head><title>stream3</title><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"></head><body style="background:#111113;color:#e9e9ed;font:14px system-ui;padding:24px"><h1 style="font-size:16px">Update pending</h1><p>Your broadcast keeps running. The update will resume when streaming, recording and replay have stopped and the production engine is ready.</p></body></html>`,
      ),
  );
}
const retireForUpdate = (signal: AbortSignal) =>
  retireApplicationWhenIdle(
    {
      retireLive: (signal) =>
        stopLive(join(directory, "live"), { intent: "maintenance", signal }),
      stopStudio: () => supervisor.stop("studio"),
      waiting: waitingForIdle,
    },
    signal,
  );
const resumeAfterUpdate = async () => {
  if (applicationLifetime.signal.aborted) return;
  dismissPendingUpdate();
  await supervisor.start();
  tray?.setToolTip("stream3");
};
let updateActivity: UpdateActivity = null;
const checkForUpdates = updateManager(
  directory,
  async (signal) => {
    await preflightApplicationUpdate({
      directory: join(directory, "live"),
      ...applicationRuntimeLayout(process.execPath),
      ...(app.isPackaged ? {} : { builtApp: root }),
    });
    await retireForUpdate(signal);
  },
  applicationLifetime.signal,
  resumeAfterUpdate,
  (activity) => {
    if (activity === updateActivity) return;
    updateActivity = activity;
    window?.setProgressBar(activity ? 2 : -1);
    setStudioMenu(startupState);
  },
);
const shortcutErrors = async () => {
  try {
    const status = await new Stream3Client({
      ...connection,
      name: "Device diagnostics",
    }).request(
      "/api/controls/native-status",
      {},
      { signal: AbortSignal.timeout(3000) },
    );
    return status.connected
      ? status.errors
      : ["Live device helper is unavailable"];
  } catch {
    return ["Live device helper status is unavailable"];
  }
};
async function saveDiagnostics() {
  const destination = await dialog.showSaveDialog({
    title: "Save stream3 diagnostics",
    defaultPath: "stream3-diagnostics.json",
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (destination.canceled || !destination.filePath) return;
  const client = connection
    ? new Stream3Client({ ...connection, name: "Support diagnostics" })
    : null;
  const capture = async <T>(read: () => Promise<T>) => {
    try {
      return { status: "available" as const, value: await read() };
    } catch (error) {
      return {
        status: "unavailable" as const,
        reason: redactDiagnostic(
          error instanceof Error ? error.message : String(error),
        ),
      };
    }
  };
  const requestOptions = { signal: AbortSignal.timeout(3000) };
  const [live, admissions, audio, operations] = client
    ? await Promise.all([
        capture(async () => {
          const state = await client.request("/api/state", {}, requestOptions);
          return {
            accounts: state.accounts?.map((account) => ({
              provider: account.provider,
              status: account.status,
              connectedAt: account.connectedAt,
              error: account.error,
              events: account.events,
              eventError: account.eventError,
              chatSourceError: account.chatSourceError,
            })),
            production: {
              connected: state.obs.connected,
              version: state.obs.version,
              error: state.obs.error,
              streaming: state.obs.connected ? state.obs.streaming : "unknown",
              recording: state.obs.connected ? state.obs.recording : "unknown",
              fps: state.obs.fps,
              cpu: state.obs.cpu,
            },
          };
        }),
        capture(() =>
          client.request("/api/automations/diagnostics", {}, requestOptions),
        ),
        capture(() =>
          client.request("/api/audio/outcomes", {}, requestOptions),
        ),
        capture(async () => {
          const result = await client.request(
            "/api/automations/history",
            { before: { createdAt: Date.now() + 1, id: "~" } },
            requestOptions,
          );
          return result.runs.slice(0, 100).map((run) => ({
            id: run.id,
            status: run.status,
            createdAt: run.createdAt,
            updatedAt: run.updatedAt,
            currentStep: run.currentStep,
          }));
        }),
      ])
    : [
        { status: "unavailable" },
        { status: "unavailable" },
        { status: "unavailable" },
        { status: "unavailable" },
      ];
  const report = {
    appVersion: AppVersion,
    electron: process.versions.electron,
    node: process.versions.node,
    platform: process.platform,
    architecture: process.arch,
    host: supervisor.getSnapshot(),
    startupState,
    desktop: diagnostics?.snapshot(),
    displays: screen.getAllDisplays().map((display) => ({
      bounds: display.bounds,
      workArea: display.workArea,
      scaleFactor: display.scaleFactor,
    })),
    live,
    admissions,
    audio,
    operations,
    logs: Object.fromEntries(
      [
        "desktop.log",
        "desktop.log.1",
        "host.log",
        "host.log.1",
        "live/live.log",
        "live/live.log.1",
      ].map((path) => [path, readDiagnosticTail(join(directory, path))]),
    ),
    shortcutErrors: await shortcutErrors(),
    capturedAt: new Date().toISOString(),
  };
  try {
    writeFileSync(
      destination.filePath,
      JSON.stringify(redactDiagnosticValue(report), null, 2),
      { mode: 0o600 },
    );
  } catch (error) {
    diagnostics?.record("export-failed", String(error));
    dialog.showErrorBox(
      "Diagnostics could not be saved",
      redactDiagnostic(error instanceof Error ? error.message : String(error)),
    );
  }
}
async function recoverHost(title: string, error?: unknown) {
  const client = new Stream3Client({ ...connection, name: "Desktop recovery" });
  const state = await client.snapshot().catch(() => null);
  const disconnected = state && !state.obs.connected;
  const choice = await dialog.showMessageBox({
    type: "warning",
    message: title,
    detail:
      (error instanceof Error ? redactDiagnostic(error.message) + "\n\n" : "") +
      (disconnected
        ? "Live is running. Retry the production engine or open setup to check your capture devices."
        : "Live is running. Check streaming, recording and replay before trying maintenance again."),
    buttons: disconnected
      ? ["Keep running", "Open setup", "Retry engine"]
      : ["Keep running", "Open Live"],
    defaultId: 0,
    cancelId: 0,
  });
  if (choice.response === 1)
    return openWindow(disconnected ? "/connections" : "/live");
  if (!disconnected || choice.response !== 2) return;
  try {
    await client.request("/api/obs/reconnect", {});
    await openWindow("/live");
  } catch (failure) {
    const next = await dialog.showMessageBox({
      type: "warning",
      message: "Could not reconnect to the production engine",
      detail: redactDiagnostic(
        failure instanceof Error ? failure.message : String(failure),
      ),
      buttons: ["Keep running", "Open setup"],
      defaultId: 0,
      cancelId: 0,
    });
    if (next.response === 1) await openWindow("/connections");
  }
}
async function shutDownApp() {
  if (startupState === "starting") {
    await dialog.showMessageBox({
      type: "info",
      message: "Startup is still in progress",
      detail:
        "Wait for startup to finish before shutting down stream3. Quit Studio remains available.",
      buttons: ["OK"],
    });
    return;
  }
  const choice = await dialog.showMessageBox({
    type: "warning",
    message: "Shut down stream3?",
    detail:
      "This ends stream3 broadcasts and stops overlays and automations. OBS Studio may keep broadcasting without your graphics, even if stream3 started it. Stop recording and replay in Live first. To keep stream3 running in the background, choose Quit Studio.",
    buttons: ["Cancel", "Shut down stream3"],
    defaultId: 0,
    cancelId: 0,
  });
  if (choice.response !== 1) return;
  try {
    await supervisor.stop("application");
    app.quit();
  } catch (error) {
    await dialog.showMessageBox({
      type: "warning",
      message: "Could not confirm stream3 shutdown",
      detail:
        redactDiagnostic(
          error instanceof Error ? error.message : String(error),
        ) +
        "\n\nCheck Live and each destination before trying again. Some broadcasts may still be running.",
      buttons: ["OK"],
    });
  }
}
async function restartHost() {
  const choice = await dialog.showMessageBox({
    type: "warning",
    message: "Restart Studio?",
    detail: developmentRestartFile
      ? "Studio and Live share the development host. Restarting requires Live to be idle."
      : "The editor will reconnect. Live output, broadcasts, and deployed automations keep running.",
    buttons: ["Cancel", "Restart Studio"],
    defaultId: 0,
    cancelId: 0,
  });
  if (choice.response !== 1) return;
  try {
    await supervisor.restart();
  } catch (error) {
    await recoverHost("Studio could not restart", error);
  }
}
async function backupStudio() {
  const choice = await dialog.showMessageBox({
    type: "question",
    message: "Back up this installation?",
    detail:
      "Studio and Live will stop briefly to capture consistent databases, publications, and assets. Broadcasts and recordings must be stopped first. Saved credential references are included; passwords remain in the system vault. Unreferenced Live files are reclaimed after the backup.",
    buttons: ["Cancel", "Back up installation"],
    defaultId: 0,
    cancelId: 0,
  });
  if (choice.response !== 1) return;
  try {
    await supervisor.stop("studio");
    await stopLive(join(directory, "live"), {
      intent: "maintenance",
      signal: AbortSignal.timeout(30000),
    });
    const destination = join(
      directory,
      "backups",
      `installation-${Date.now()}-${randomUUID()}`,
    );
    mkdirSync(join(directory, "backups"), { recursive: true, mode: 0o700 });
    compactInstallation(directory, destination);
    shell.showItemInFolder(destination);
  } catch (error) {
    dialog.showErrorBox("Backup could not finish", (error as Error).message);
  } finally {
    await supervisor
      .start()
      .catch((error) =>
        dialog.showErrorBox(
          "Studio could not reconnect",
          (error as Error).message,
        ),
      );
  }
}
async function restoreBackup() {
  if (startupState === "starting") {
    await dialog.showMessageBox({
      type: "info",
      message: "Startup is still in progress",
      detail:
        "Save diagnostics now if needed. Restore becomes available after startup finishes or fails.",
      buttons: ["OK"],
    });
    return;
  }
  const startupFailed = startupState === "failed";
  const choice = await dialog.showOpenDialog({
    title: "Restore installation backup",
    defaultPath: join(directory, "backups"),
    properties: ["openDirectory"],
  });
  if (choice.canceled || !choice.filePaths[0]) return;
  let inspection: ReturnType<typeof inspectInstallationBackup>;
  try {
    inspection = inspectInstallationBackup(choice.filePaths[0]);
  } catch (error) {
    dialog.showErrorBox(
      "Backup could not be inspected",
      (error as Error).message,
    );
    return;
  }
  const confirmation = await dialog.showMessageBox({
    type: "warning",
    message: startupFailed
      ? "Recover this installation from backup?"
      : "Restore this installation backup?",
    detail: `Snapshot: ${new Date(inspection.createdAt).toLocaleString()}. Backup format ${inspection.backupFormatVersion}; validated against the current database schema. Creating app version was not recorded. ${inspection.counts.designs} designs; ${inspection.counts.automations} automations; ${inspection.counts.publications} publications; ${inspection.counts.managedAssets} managed assets.\n${inspection.assetCoverage}\n\nThis replaces the installation; it does not merge or migrate. Studio and Live must be safely stopped. ${startupFailed ? "Damaged current files are preserved without requiring a readable database; this is same-installation recovery only." : "A full recovery point is saved before replacement."} Unfinished actions are interrupted. Phones and control tokens must be created again.`,
    buttons: ["Cancel", "Restore backup"],
    defaultId: 0,
    cancelId: 0,
  });
  if (confirmation.response !== 1) return;
  try {
    await supervisor.stop("studio");
    await stopLive(join(directory, "live"), {
      intent: "maintenance",
      signal: AbortSignal.timeout(30000),
      offlineRepair: startupFailed,
    });
    restoreInstallation(directory, choice.filePaths[0], {
      mode: startupFailed ? "damaged-current" : "normal",
    });
    if (startupFailed) {
      app.relaunch();
      app.quit();
    } else await supervisor.restart();
  } catch (error) {
    dialog.showErrorBox("Restore could not finish", (error as Error).message);
    await supervisor.start().catch(() => {});
  }
}
function compositorPlacesWindows() {
  if (process.platform !== "linux") return false;
  const ozone = app.commandLine.getSwitchValue("ozone-platform");
  if (ozone === "x11" || ozone === "wayland") return ozone === "wayland";
  return Boolean(
    process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === "wayland",
  );
}
function fitStudioWindow() {
  if (!window || window.isDestroyed() || window.isFullScreen()) return;
  if (compositorPlacesWindows()) return;
  const area = screen.getDisplayMatching(window.getBounds()).workArea;
  window.setMinimumSize(Math.min(1000, area.width), Math.min(700, area.height));
  window.setBounds(fitWindowBounds(window.getBounds(), area));
}
function activateStudio() {
  if (quitting) return;
  if (startupState === "starting") {
    (pendingUpdateWindow ?? splash).focus();
    return;
  }
  void openWindow();
}
function studioOrigin() {
  return (!app.isPackaged && process.env.STREAM3_DEV_URL) || connection.url;
}
async function openWindow(path?: StudioTarget) {
  if (!connection || quitting) return;
  if (window) {
    if (window.isMinimized()) window.restore();
    fitStudioWindow();
    window.show();
    window.focus();
    if (path) await window.loadURL(studioOrigin() + path);
    return;
  }
  const starting = startupState === "starting";
  window = new BrowserWindow({
    icon: appIcon,
    show: !starting,
    ...(compositorPlacesWindows()
      ? { width: 1280, height: 800 }
      : initialWindowBounds(
          screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea,
        )),
    autoHideMenuBar: process.platform !== "darwin",
    titleBarStyle: "hidden",
    titleBarOverlay: studioTitleBarOverlay(process.platform),
    title: "stream3",
    backgroundColor: "#111113",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      additionalArguments: mockLab ? ["--stream3-dev-mock"] : [],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  window.webContents.on("render-process-gone", (_event, details) =>
    diagnostics?.record(
      "renderer-gone",
      `reason=${details.reason} exitCode=${details.exitCode}`,
    ),
  );
  window.webContents.on(
    "did-fail-load",
    (_event, code, reason, _url, mainFrame) => {
      if (mainFrame)
        diagnostics?.record(
          "renderer-navigation-failed",
          `code=${code} ${reason}`,
        );
    },
  );
  window.on("unresponsive", () => diagnostics?.record("renderer-unresponsive"));
  window.on("responsive", () => diagnostics?.record("renderer-responsive"));
  const origin = studioOrigin();
  window.webContents.setWindowOpenHandler(({ url }) => {
    void (async () => {
      try {
        await shell.openExternal(externalUrl(url, mockLab?.origin));
      } catch (error) {
        dialog.showErrorBox("Link could not open", (error as Error).message);
      }
    })();
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== new URL(origin).origin) event.preventDefault();
  });
  window.webContents.session.setPermissionRequestHandler(
    (_wc, _permission, callback) => callback(false),
  );
  window.on("closed", () => {
    window = null;
  });
  const studio = window;
  const state = path
    ? null
    : await new Stream3Client({ ...connection, name: "Desktop startup" })
        .request("/api/state", {}, { signal: AbortSignal.timeout(3000) })
        .catch(() => null);
  if (studio.isDestroyed()) return;
  const url = origin + initialStudioPath(path, state);
  if (!starting) return studio.loadURL(url);
  // The document can load well before the workspace paints. Never let a
  // missing paint notification keep a loaded window hidden indefinitely.
  const painted = once(
    studio.webContents.ipc,
    "stream3:first-contentful-paint",
    {
      signal: AbortSignal.timeout(5000),
    },
  ).catch(() => {});
  try {
    await studio.loadURL(url);
    await painted;
    if (!quitting && !studio.isDestroyed()) studio.show();
  } catch (error) {
    if (!studio.isDestroyed()) studio.destroy();
    throw error;
  }
}
function setStudioMenu(phase: "starting" | "ready" | "failed") {
  const ready = phase === "ready";
  const actions: Electron.MenuItemConstructorOptions[] = [
    { label: "Open stream3", click: activateStudio },
  ];
  if (ready)
    actions.push(
      { role: "about" },
      {
        label:
          updateActivity === "checking"
            ? "Checking for updates…"
            : updateActivity === "downloading"
              ? "Downloading update…"
              : "Check for updates…",
        enabled: updateActivity === null,
        click: () => void checkForUpdates(),
      },
      { label: "Back up installation…", click: () => void backupStudio() },
    );
  actions.push(
    {
      label: "Restore installation backup…",
      click: () => void restoreBackup(),
    },
    { label: "Save diagnostics…", click: () => void saveDiagnostics() },
    {
      label: "Open data folder",
      click: () => shell.showItemInFolder(join(directory, "desktop.log")),
    },
  );
  if (ready) {
    actions.push(
      {
        label: "Open host logs",
        click: () => shell.showItemInFolder(join(directory, "host.log")),
      },
      { label: "Restart Studio…", click: () => void restartHost() },
      {
        label: "Check production engine…",
        click: () => void recoverHost("Check production engine"),
      },
    );
    if (process.platform === "darwin" || process.platform === "win32")
      actions.push({
        label: "Open Studio at login",
        type: "checkbox",
        checked: app.getLoginItemSettings().openAtLogin,
        click: (item) =>
          app.setLoginItemSettings({ openAtLogin: item.checked }),
      });
    actions.push(
      { type: "separator" },
      {
        label: "Close window (keep stream3 running)",
        accelerator: "CommandOrControl+W",
        click: () => window?.close(),
      },
    );
  }
  actions.push(
    { type: "separator" },
    {
      label: "Quit Studio (keep Live running)",
      accelerator: ready ? "CommandOrControl+Q" : undefined,
      click: () => app.quit(),
    },
    { label: "Shut down stream3…", click: () => void shutDownApp() },
  );
  if (ready && process.platform !== "darwin")
    actions.push({ role: "viewMenu" });
  studioMenu = Menu.buildFromTemplate(actions);
  tray?.setContextMenu(studioMenu);
  if (phase !== "starting") {
    const menu: Electron.MenuItemConstructorOptions[] = [
      { label: "stream3", submenu: studioMenu },
    ];
    if (ready)
      menu.push(
        { role: "editMenu" },
        ...(process.platform === "darwin"
          ? [{ role: "viewMenu" } as const]
          : []),
        { role: "windowMenu" },
      );
    Menu.setApplicationMenu(Menu.buildFromTemplate(menu));
  }
}
function createTray() {
  const icon = nativeImage.createFromPath(
    join(
      __dirname,
      "assets",
      process.platform === "darwin" ? "trayTemplate.png" : "tray.png",
    ),
  );
  if (icon.isEmpty())
    throw new Error("stream3 tray icon is missing. Rebuild the desktop app.");
  if (process.platform === "darwin") icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip("stream3");
  setStudioMenu("starting");
  if (process.platform !== "darwin") tray.on("click", activateStudio);
  tray.on("double-click", activateStudio);
}
if (!primaryInstance) app.quit();
else {
  app.setName("stream3");
  app.on("before-quit", () => {
    diagnostics?.record("shutdown", "Desktop exiting");
    quitting = true;
    applicationLifetime.abort();
    splash.dismiss();
    if (healthTimer) clearInterval(healthTimer);
    tray?.destroy();
  });
  const links = studioLinks(app, process.argv, activateStudio, () => {
    const contents = window?.webContents;
    if (contents && !contents.isDestroyed() && contents.getURL())
      contents.send("stream3:link-available");
  });
  app.on("activate", activateStudio);
  app
    .whenReady()
    .then(async () => {
      if (process.platform !== "darwin") Menu.setApplicationMenu(null);
      if (!app.isPackaged) app.dock?.setIcon(appIcon);
      createTray();
      splash.schedule();
      screen.on("display-removed", fitStudioWindow);
      screen.on("display-metrics-changed", fitStudioWindow);
      diagnostics?.record("startup-phase", "recovery");
      if (existsSync(join(directory, "live/restore-in-progress.json")))
        recoverInstallationRestore(directory);
      if (!developmentRestartFile) {
        diagnostics?.record("startup-phase", "release preparation");
        await prepareApplicationRelease(
          {
            directory: join(directory, "live"),
            version: AppVersion,
            ...applicationRuntimeLayout(process.execPath),
            ...(app.isPackaged ? {} : { builtApp: root }),
          },
          () => retireForUpdate(applicationLifetime.signal),
        );
      }
      applicationLifetime.signal.throwIfAborted();
      if (pendingUpdateWindow) {
        dismissPendingUpdate();
        splash.schedule();
      }
      diagnostics?.record("startup-phase", "Studio host");
      await supervisor.start();
      healthTimer = setInterval(
        () => void supervisor.check().catch(() => {}),
        5000,
      );
      healthTimer.unref();
      const trusted = (event: Electron.IpcMainInvokeEvent) => {
        if (
          event.sender !== window?.webContents ||
          event.senderFrame !== window.webContents.mainFrame ||
          new URL(event.senderFrame.url).origin !==
            new URL(studioOrigin()).origin
        )
          throw new Error("Untrusted sender");
      };
      ipcMain.handle("stream3:take-link", (event) => {
        trusted(event);
        return links.take();
      });
      ipcMain.handle("stream3:open-menu", (event, x: unknown, y: unknown) => {
        trusted(event);
        if (
          typeof x !== "number" ||
          typeof y !== "number" ||
          !Number.isFinite(x) ||
          !Number.isFinite(y)
        )
          throw new Error("Invalid menu position");
        const owner = BrowserWindow.fromWebContents(event.sender);
        if (!owner) return;
        const zoom = event.sender.getZoomFactor();
        return new Promise<void>((resolve) => {
          studioMenu.popup({
            window: owner,
            x: Math.round(x * zoom),
            y: Math.round(y * zoom),
            callback: resolve,
          });
        });
      });
      if (process.platform !== "darwin") {
        ipcMain.handle("stream3:title-theme", (event, theme: unknown) => {
          trusted(event);
          if (theme !== "light" && theme !== "dark")
            throw new Error("Invalid theme");
          window?.setTitleBarOverlay(
            studioTitleBarOverlay(process.platform, theme),
          );
        });
      }
      ipcMain.handle("stream3:connection", async (event) => {
        trusted(event);
        const current = readHostConnection();
        if (
          !current ||
          current.url !== connection.url ||
          current.pid !== connection.pid
        )
          throw new Error(
            "The local host connection changed. Reopen Studio to connect to the current host.",
          );
        if (current.token !== connection.token) {
          await supervisor.check({ afterPending: true });
          if (
            current.pid !== connection.pid ||
            current.url !== connection.url ||
            current.token !== connection.token
          )
            throw new Error(
              "The current local host credentials could not be verified. Reload the desktop connection to try again.",
            );
        }
        return { url: connection.url, token: connection.token };
      });
      ipcMain.handle("stream3:shortcut-status", (event) => {
        trusted(event);
        return shortcutErrors();
      });
      if (mockLab) {
        void mockLab
          .listen(links.open, applicationLifetime.signal)
          .catch(() => diagnostics?.record("mock-links-unavailable"));
        ipcMain.handle("stream3:mock-lab", (event) => {
          trusted(event);
          return mockLab.open((address) => shell.openExternal(address));
        });
        ipcMain.handle("stream3:mock-receipts", (event) => {
          trusted(event);
          return mockLab.recent();
        });
      }
      ipcMain.handle("stream3:read-step-clipboard", async (event) => {
        trusted(event);
        if (!event.sender.isFocused())
          throw new Error("Focus Studio before pasting.");
        return readStepClipboardText(await clipboard.readText());
      });
      ipcMain.handle("stream3:choose-obs-file", async (event) => {
        trusted(event);
        if (!event.sender.isFocused())
          throw new Error("Focus Studio to choose a file.");
        const result = await dialog.showOpenDialog({
          title: "Choose a source file",
          properties: ["openFile"],
        });
        return result.canceled ? null : (result.filePaths[0] ?? null);
      });
      ipcMain.handle("stream3:choose-app-folder", async (event) => {
        trusted(event);
        if (!event.sender.isFocused())
          throw new Error("Focus Studio to choose a folder.");
        const result = await dialog.showOpenDialog({
          title: "Choose a dedicated app folder",
          properties: ["openDirectory"],
        });
        return result.canceled ? null : (result.filePaths[0] ?? null);
      });
      ipcMain.handle("stream3:copy-text", async (event, text: unknown) => {
        trusted(event);
        await writeClipboardText(text, (text) => clipboard.writeText(text));
      });
      ipcMain.handle("stream3:choose-recording-folder", async (event) => {
        trusted(event);
        if (!event.sender.isFocused())
          throw new Error("Focus Studio to choose a recording folder.");
        const result = await dialog.showOpenDialog({
          title: "Choose where to save recordings and replays",
          properties: ["openDirectory", "createDirectory"],
        });
        return result.canceled ? null : (result.filePaths[0] ?? null);
      });
      ipcMain.handle(
        "stream3:open-capture-settings",
        async (event, kind: unknown) => {
          trusted(event);
          if (!event.sender.isFocused())
            throw new Error("Focus Studio to open capture settings.");
          await shell.openExternal(captureSettingsUrl(process.platform, kind));
        },
      );
      ipcMain.handle("stream3:open-external", async (event, url: string) => {
        trusted(event);
        await shell.openExternal(externalUrl(url, mockLab?.origin));
      });
      diagnostics?.record("startup-phase", "Studio renderer");
      await openWindow();
      splash.dismiss();
      diagnostics?.record("startup-ready");
      if (!developmentRestartFile) {
        if (
          (await applicationRelease(join(directory, "live"), AppVersion))
            .activation !== "ready"
        )
          throw new Error(
            "The new application release has not completed startup. Its previous bundle and data backup have been retained.",
          );
        const outcome = await confirmInstalledApplication(
          directory,
          AppVersion,
        );
        if (outcome.status === "not-applied")
          dialog.showErrorBox(
            "The last update did not apply",
            `Expected stream3 ${outcome.attempt.targetVersion}, but ${AppVersion} is running. Your current release and saved data are available. Use Check for updates to try again.`,
          );
      }
      startupState = "ready";
      setStudioMenu("ready");
    })
    .catch((e) => {
      if (applicationLifetime.signal.aborted) return;
      splash.dismiss();
      dismissPendingUpdate();
      startupState = "failed";
      diagnostics?.record(
        "startup-failed",
        e instanceof Error ? e.message : String(e),
      );
      setStudioMenu("failed");
      void dialog
        .showMessageBox({
          type: "error",
          message: "stream3 could not start",
          detail: redactDiagnostic(e instanceof Error ? e.message : String(e)),
          buttons: [
            "Keep recovery available",
            "Save diagnostics…",
            "Restore backup…",
          ],
          defaultId: 0,
          cancelId: 0,
        })
        .then((choice) => {
          if (choice.response === 1) return saveDiagnostics();
          if (choice.response === 2) return restoreBackup();
        });
    });
  // The tray remains available after the editor closes on every desktop platform.
  app.on("window-all-closed", () => {});
}
