import { contextBridge, ipcRenderer } from "electron";
import type { StudioLink } from "@stream3/contracts";

// Studio is imported asynchronously after the initial document loads.
const paint = new PerformanceObserver((entries) => {
  if (!entries.getEntriesByName("first-contentful-paint").length) return;
  paint.disconnect();
  ipcRenderer.send("stream3:first-contentful-paint");
});
paint.observe({ type: "paint", buffered: true });

const listeners = new Set<(link: StudioLink) => void>();
let pending: StudioLink | undefined;
function deliver() {
  if (!pending || !listeners.size) return;
  const link = pending;
  pending = undefined;
  for (const listener of listeners) listener(link);
}
async function receiveLink() {
  if (!listeners.size) return;
  const link = await ipcRenderer.invoke("stream3:take-link");
  if (link) {
    pending = link;
    deliver();
  }
}
ipcRenderer.on("stream3:link-available", receiveLink);

contextBridge.exposeInMainWorld(
  "stream3",
  Object.freeze({
    onStudioLink(listener: (link: StudioLink) => void) {
      listeners.add(listener);
      deliver();
      void receiveLink();
      return () => listeners.delete(listener);
    },
    ...(process.argv.includes("--stream3-dev-mock") && {
      mockLab: {
        open: () => ipcRenderer.invoke("stream3:mock-lab"),
        recent: () => ipcRenderer.invoke("stream3:mock-receipts"),
      },
    }),
    ...(process.platform !== "darwin" && {
      setTitleTheme: (theme: "light" | "dark") =>
        ipcRenderer.invoke("stream3:title-theme", theme),
    }),
    openMenu: (x: number, y: number) =>
      ipcRenderer.invoke("stream3:open-menu", x, y),
    connection: () => ipcRenderer.invoke("stream3:connection"),
    shortcutStatus: () => ipcRenderer.invoke("stream3:shortcut-status"),
    openExternal: (url: string) =>
      ipcRenderer.invoke("stream3:open-external", url),
    readStepClipboard: () => {
      if (!navigator.userActivation.isActive)
        throw new Error("Select Paste to read copied steps.");
      return ipcRenderer.invoke("stream3:read-step-clipboard");
    },
    chooseObsFile: () => {
      if (!navigator.userActivation.isActive)
        throw new Error("Select Browse to choose a file.");
      return ipcRenderer.invoke("stream3:choose-obs-file");
    },
    chooseRecordingFolder: () => {
      if (!navigator.userActivation.isActive)
        throw new Error("Select Browse to choose a recording folder.");
      return ipcRenderer.invoke("stream3:choose-recording-folder");
    },
    ...((process.platform === "darwin" || process.platform === "win32") && {
      openCaptureSettings: (kind: unknown) => {
        if (!navigator.userActivation.isActive)
          throw new Error(
            "Select Open settings to adjust capture permissions.",
          );
        return ipcRenderer.invoke("stream3:open-capture-settings", kind);
      },
    }),
    chooseAppFolder: () => {
      if (!navigator.userActivation.isActive)
        throw new Error("Select Browse to choose a folder.");
      return ipcRenderer.invoke("stream3:choose-app-folder");
    },
    copyText: (text: string) => ipcRenderer.invoke("stream3:copy-text", text),
  }),
);
