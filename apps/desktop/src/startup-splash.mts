import type { BrowserWindow } from "electron";

type SplashWindow = Pick<
  BrowserWindow,
  "destroy" | "isDestroyed" | "focus" | "show" | "loadFile"
>;

/** Avoid creating a renderer on quick launches. Startup and the idle-update
 * notice can both dismiss the splash while its local document is loading. */
export function createStartupSplash(
  createWindow: () => SplashWindow,
  file: string,
  failed: (error: unknown) => void,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let current: SplashWindow | undefined;
  function dismiss() {
    clearTimeout(timer);
    timer = undefined;
    if (current && !current.isDestroyed()) current.destroy();
    current = undefined;
  }
  async function open() {
    timer = undefined;
    let loading: SplashWindow | undefined;
    try {
      loading = createWindow();
      current = loading;
      await loading.loadFile(file);
      if (current === loading && !loading.isDestroyed()) loading.show();
    } catch (error) {
      if (current !== loading) return;
      dismiss();
      failed(error);
    }
  }
  return {
    schedule() {
      if (timer || current) return;
      timer = setTimeout(() => void open(), 300);
    },
    focus() {
      if (current && !current.isDestroyed()) current.focus();
    },
    dismiss,
  };
}
