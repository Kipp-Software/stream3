import { AppVersion } from "@stream3/contracts";
import { nixDesktopPackage } from "../../server/src/application-release.ts";
import { recordInstallAttempt } from "../../server/src/application-state.ts";
import { app, dialog } from "electron";
import { autoUpdater } from "electron-updater";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  createUpdateManager,
  type UpdateActivity,
} from "./update-controller.mts";

/** Electron owns downloading and installer handoff; the controller owns sequencing. */
export function updateManager(
  directory: string,
  beforeInstall: (signal: AbortSignal) => Promise<void>,
  lifetime: AbortSignal,
  resume: () => Promise<void>,
  activity: (activity: UpdateActivity) => void,
) {
  if (process.platform === "linux" && nixDesktopPackage(process.execPath))
    return async () => {
      await dialog.showMessageBox({
        type: "info",
        message: "Nix manages stream3 updates",
        detail:
          "Update the stream3 package in your Nix profile or NixOS configuration, then reopen Studio when your show is idle.",
      });
    };
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  return createUpdateManager(
    {
      activity,
      configured: () =>
        app.isPackaged &&
        existsSync(join(process.resourcesPath, "app-update.yml")),
      check: async () => {
        const result = await autoUpdater.checkForUpdates();
        return result?.isUpdateAvailable
          ? result.updateInfo.version
          : undefined;
      },
      download: async () => {
        await autoUpdater.downloadUpdate();
      },
      recordInstall: (version) =>
        recordInstallAttempt(directory, AppVersion, version),
      install: () => autoUpdater.quitAndInstall(false, true),
      onError: (listener) => {
        autoUpdater.on("error", (error) => {
          void listener(error).catch((error) =>
            dialog.showErrorBox(
              "Update recovery could not finish",
              error instanceof Error ? error.message : String(error),
            ),
          );
        });
      },
      message: (options) => dialog.showMessageBox(options),
      error: (title, detail) => dialog.showErrorBox(title, detail),
    },
    beforeInstall,
    lifetime,
    resume,
  );
}
