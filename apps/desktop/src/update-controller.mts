import type { MessageBoxOptions } from "electron";

export type UpdateActivity = "checking" | "downloading" | null;
export type UpdateAdapter = {
  activity: (activity: UpdateActivity) => void;
  configured: () => boolean;
  check: () => Promise<string | undefined>;
  download: () => Promise<void>;
  recordInstall: (version: string) => Promise<void>;
  install: () => void;
  onError: (listener: (error: Error) => Promise<void>) => void;
  message: (options: MessageBoxOptions) => Promise<{ response: number }>;
  error: (title: string, detail: string) => void;
};

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "recovering"; version: string }
  | { kind: "recovery-failed"; version: string; cause?: unknown }
  | { kind: "installing"; version: string }
  | { kind: "downloaded"; version: string }
  | { kind: "waiting"; version: string; cancellation: AbortController };

/** Downloading never interrupts a show. One install request waits for the
 * application's atomic idle retirement, then replaces the delivered package. */
export function createUpdateManager(
  adapter: UpdateAdapter,
  beforeInstall: (signal: AbortSignal) => Promise<void>,
  lifetime: AbortSignal,
  resume: () => Promise<void>,
) {
  let state: UpdateState = { kind: "idle" };
  // Recovery owns the lifecycle until the old release is usable again. A second
  // menu click or duplicate installer error cannot start another install midway.
  const recover = async (version: string, cause?: unknown): Promise<void> => {
    state = { kind: "recovering", version };
    while (!lifetime.aborted) {
      try {
        await resume();
        if (lifetime.aborted) return;
        state = { kind: "downloaded", version };
        if (cause !== undefined)
          adapter.error("Update could not finish", message(cause));
        return;
      } catch (error) {
        if (lifetime.aborted) return;
        const choice = await adapter.message({
          type: "error",
          message: "stream3 could not resume the current release",
          detail: `${cause === undefined ? "The update was canceled." : `Update failed: ${message(cause)}`}\nRecovery failed: ${message(error)}`,
          buttons: ["Later", "Retry recovery"],
          defaultId: 1,
          cancelId: 0,
        });
        if (choice.response !== 1) {
          state = { kind: "recovery-failed", version, cause };
          return;
        }
      }
    }
  };
  const installFailed = async (error: unknown) => {
    if (state.kind === "installing") await recover(state.version, error);
  };
  adapter.onError(installFailed);
  return async () => {
    if (
      lifetime.aborted ||
      state.kind === "checking" ||
      state.kind === "installing" ||
      state.kind === "recovering"
    )
      return;
    if (state.kind === "recovery-failed") {
      await recover(state.version, state.cause);
      return;
    }
    if (state.kind === "waiting") {
      const pending = state;
      const choice = await adapter.message({
        type: "info",
        message: `stream3 ${pending.version} will install when your show is idle`,
        detail:
          "Live keeps running. Check the production engine and stop streaming, recording and replay to finish the update.",
        buttons: ["Keep waiting", "Cancel update"],
        defaultId: 0,
        cancelId: 0,
      });
      if (choice.response === 1) pending.cancellation.abort();
      return;
    }
    if (!adapter.configured()) {
      await adapter.message({
        type: "info",
        message: "Updates are not configured for this build",
        detail:
          "Install a signed release build to receive updates from its configured release channel.",
      });
      return;
    }
    let downloaded = state.kind === "downloaded" ? state.version : undefined;
    let signal = lifetime;
    state = { kind: "checking" };
    try {
      if (!downloaded) {
        adapter.activity("checking");
        const version = await adapter.check();
        adapter.activity(null);
        if (!version) {
          await adapter.message({
            type: "info",
            message: "stream3 is up to date",
          });
          return;
        }
        const choice = await adapter.message({
          type: "info",
          message: `stream3 ${version} is available`,
          detail:
            "Download the complete app now. Your show will keep running during the download.",
          buttons: ["Later", "Download"],
          defaultId: 0,
          cancelId: 0,
        });
        if (choice.response !== 1) return;
        adapter.activity("downloading");
        await adapter.download();
        adapter.activity(null);
        downloaded = version;
      }
      const install = await adapter.message({
        type: "info",
        message: "Install the update when your show is idle?",
        detail:
          "Save unfinished edits first. stream3 will wait for broadcasts and recordings to stop, then restart the entire app together. Your saved data is backed up before the new release starts.",
        buttons: ["Later", "Install when idle"],
        defaultId: 0,
        cancelId: 0,
      });
      if (install.response !== 1) return;
      const cancellation = new AbortController();
      state = { kind: "waiting", version: downloaded, cancellation };
      signal = AbortSignal.any([lifetime, cancellation.signal]);
      await beforeInstall(signal);
      signal.throwIfAborted();
      await adapter.recordInstall(downloaded);
      signal.throwIfAborted();
      state = { kind: "installing", version: downloaded };
      try {
        adapter.install();
      } catch (error) {
        await installFailed(error);
      }
    } catch (error) {
      if (lifetime.aborted) return;
      const canceled =
        signal.aborted &&
        (error === signal.reason ||
          (error instanceof Error && error.name === "AbortError"));
      if (state.kind === "waiting" && downloaded)
        await recover(downloaded, canceled ? undefined : error);
      else if (!canceled)
        adapter.error("Update could not finish", message(error));
    } finally {
      adapter.activity(null);
      if (state.kind === "checking" || state.kind === "waiting")
        state = downloaded
          ? { kind: "downloaded", version: downloaded }
          : { kind: "idle" };
    }
  };
}
