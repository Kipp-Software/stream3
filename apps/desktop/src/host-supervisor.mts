import {
  type HostConnection,
  watchStudioStartup,
} from "../../server/src/studio-maintenance.ts";

export type HostStatus = {
  status:
    | "starting"
    | "ready"
    | "restarting"
    | "unresponsive"
    | "failed"
    | "stopped";
  error: string | null;
  restarts: number;
};
export type HostDriver = {
  connectionFile?: string;
  read: () => HostConnection | null;
  probe: (connection: HostConnection) => Promise<void>;
  running: (pid: number) => boolean;
  launch: () => void | (() => boolean);
  stopStudio: (connection: HostConnection) => Promise<void>;
  shutdownLive: () => Promise<void>;
  wait: (ms: number) => Promise<void>;
  // An external watcher owns development launches, including source-change gaps.
  external?: { restart: () => void | Promise<void> };
  now?: () => number;
  changed?: (status: HostStatus) => void;
};

/** Supervise process liveness separately from HTTP health. A slow host might still
 * be keeping a show live; never spawn a competing writer or kill it automatically. */
export function createHostSupervisor(driver: HostDriver) {
  const now = driver.now ?? Date.now;
  let state: HostStatus = { status: "stopped", error: null, restarts: 0 };
  let connection: HostConnection | null = null;
  let attempts: number[] = [];
  let operation: Promise<void> | undefined;
  let stopping = false;
  function checkShutdown() {
    if (stopping) throw new Error("Studio is already shutting down");
  }
  const publish = (
    status: HostStatus["status"],
    error: string | null = null,
  ) => {
    state = { status, error, restarts: attempts.length };
    driver.changed?.(state);
  };
  const message = (error: unknown) =>
    error instanceof Error ? error.message : "The local host is unavailable";
  async function connect() {
    const saved = driver.read();
    if (saved && driver.running(saved.pid)) {
      await driver.probe(saved);
      connection = saved;
      publish("ready");
      return;
    }
    let exited: (() => boolean) | void = undefined;
    if (!driver.external) {
      attempts = attempts.filter((time) => now() - time < 60000);
      if (attempts.length >= 5)
        throw new Error(
          "The host stopped repeatedly. Open diagnostics, fix the reported problem, then retry.",
        );
      if (attempts.length) {
        publish("restarting");
        await driver.wait(Math.min(8000, 500 * 2 ** (attempts.length - 1)));
      }
      if (stopping) return;
      attempts.push(now());
      publish(attempts.length > 1 ? "restarting" : "starting");
      exited = driver.launch();
    } else {
      publish("restarting");
    }
    let lastError = "The host did not become ready";
    // First launch stages the complete retained runtime, including the native
    // capture bundle. Allow slower volumes time to finish without relaunching.
    const checks = driver.external ? 80 : 450;
    using hint = driver.connectionFile
      ? watchStudioStartup(driver.connectionFile)
      : undefined;
    for (let poll = 0; poll < checks && !stopping; poll++) {
      if (hint) {
        if (await hint.wait()) poll--;
      } else await driver.wait(200);
      if (stopping) return;
      const next = driver.read();
      if (!next || !driver.running(next.pid)) {
        if (exited?.())
          throw new Error(
            "Studio exited during startup. Open diagnostics to review the startup log.",
          );
        continue;
      }
      try {
        await driver.probe(next);
        connection = next;
        publish("ready");
        return;
      } catch (error) {
        lastError = message(error);
      }
    }
    if (!stopping) throw new Error(lastError);
  }
  function serialize(work: () => Promise<void>) {
    if (operation) return operation;
    operation = work()
      .catch((error) => {
        if (!stopping) publish("failed", message(error));
        throw error;
      })
      .finally(() => {
        operation = undefined;
      });
    return operation;
  }
  return {
    getSnapshot: () => state,
    getConnection: () => connection,
    async start() {
      checkShutdown();
      return serialize(connect);
    },
    async check(options?: { afterPending?: boolean }) {
      // A credential reload must observe rotations that occurred during an older probe.
      if (options?.afterPending) await operation?.catch(() => {});
      if (
        stopping ||
        (state.status === "failed" && !driver.external) ||
        state.status === "stopped"
      )
        return Promise.resolve();
      return serialize(async () => {
        const current = connection ?? driver.read();
        if (!current || !driver.running(current.pid)) {
          await connect();
          return;
        }
        try {
          let candidate = current;
          try {
            const saved = driver.read();
            if (saved && saved.pid === current.pid && saved.url === current.url)
              candidate = saved;
          } catch {
            // A missing or incomplete connection file cannot invalidate a healthy process.
          }
          await driver.probe(candidate);
          connection = candidate;
          publish("ready");
        } catch (error) {
          publish("unresponsive", message(error));
        }
      });
    },
    async restart() {
      // A health probe must not swallow an explicit restart request.
      await operation?.catch(() => {});
      checkShutdown();
      return serialize(async () => {
        const current = driver.read() ?? connection;
        if (driver.external) {
          publish("restarting");
          if (!current)
            throw new Error(
              "Cannot identify the development host. Check the pnpm dev terminal before restarting.",
            );
          if (driver.running(current.pid)) await driver.stopStudio(current);
          if (stopping) return;
          const replacement = driver.read();
          if (replacement && driver.running(replacement.pid)) {
            // A source change already launched a replacement during shutdown.
            await connect();
            return;
          }
          await driver.external.restart();
          let replaced = false;
          for (let poll = 0; poll < 80 && !stopping; poll++) {
            await driver.wait(200);
            const next = driver.read();
            if (next && next.pid !== current?.pid && driver.running(next.pid)) {
              replaced = true;
              break;
            }
          }
          if (stopping) return;
          if (!replaced)
            throw new Error(
              "The development host did not restart. Check the pnpm dev terminal and restart pnpm dev.",
            );
        } else if (current && driver.running(current.pid)) {
          await driver.stopStudio(current);
        }
        attempts = [];
        connection = null;
        await connect();
      }).catch((error) => {
        // A refused live restart must not disable ongoing host supervision.
        publish("unresponsive", message(error));
        throw error;
      });
    },
    async stop(target: "studio" | "application") {
      checkShutdown();
      stopping = true;
      try {
        await operation?.catch(() => {});
        const current = connection ?? driver.read();
        // A full shutdown must reach Live before Studio's idle-only check.
        // In development Live's exit also stops the shared Studio process.
        if (target === "application") await driver.shutdownLive();
        if (current && driver.running(current.pid))
          await driver.stopStudio(current);
        publish("stopped");
      } catch (error) {
        // Keep supervising a surviving host after a refusal. A lost response
        // must not cause Desktop to relaunch a host that already exited.
        publish(
          connection && driver.running(connection.pid)
            ? "unresponsive"
            : "stopped",
          message(error),
        );
        throw error;
      } finally {
        stopping = false;
      }
    },
  };
}
