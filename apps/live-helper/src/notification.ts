import type { Notification } from "electron";

/** Own delivery acknowledgement and the finite window for native click events. */
export function showNotification(
  notification: Notification,
  signal: AbortSignal,
  activated: () => void,
  release: () => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let released = false;
    const finish = (error?: Error) => {
      if (released) return;
      released = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      notification.removeAllListeners();
      release();
      if (error) reject(error);
      else resolve();
    };
    const cancel = () => {
      finish(new Error("Notification delivery ended before acknowledgement"));
      notification.close();
    };
    let timer = setTimeout(cancel, 5000);
    if (signal.aborted) return cancel();
    signal.addEventListener("abort", cancel, { once: true });
    notification.once("failed", (_event, detail) => {
      finish(new Error(detail || "Native notification delivery failed"));
    });
    notification.once("close", () =>
      finish(new Error("Notification closed before display")),
    );
    notification.once("click", () => {
      activated();
      finish();
    });
    notification.once("show", () => {
      clearTimeout(timer);
      // Some desktops never emit close. Retire both the native toast and its
      // click listener if the notification center keeps it indefinitely.
      timer = setTimeout(cancel, 5 * 60_000);
      resolve();
    });
    try {
      notification.show();
    } catch (error) {
      finish(
        error instanceof Error
          ? error
          : new Error("Native notification failed"),
      );
    }
  });
}
