import { setTimeout as sleep } from "node:timers/promises";
import { startupDescriptor } from "@stream3/live/startup-descriptor";

/** Wake the desktop supervisor on a new connection file. A wake only
 * advances the probe and cannot vouch for the running Studio process. */
export function watchStudioStartup(connectionFile: string) {
  const descriptor = startupDescriptor(connectionFile);
  return {
    wait: () => descriptor.wait(200),
    [Symbol.dispose]: descriptor[Symbol.dispose],
  };
}

export type HostConnection = {
  url: string;
  token: string;
  pid: number;
  maintenanceToken?: string;
};

export function parseHostConnection(value: unknown): HostConnection {
  if (
    !value ||
    typeof value !== "object" ||
    !("url" in value) ||
    typeof value.url !== "string" ||
    !("token" in value) ||
    typeof value.token !== "string" ||
    !value.token ||
    !("pid" in value) ||
    typeof value.pid !== "number"
  )
    throw new Error("Invalid local host connection");
  const url = new URL(value.url);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !Number.isSafeInteger(value.pid) ||
    value.pid < 2 ||
    value.pid === process.pid
  )
    throw new Error("Invalid local host connection");
  return {
    url: url.origin,
    token: value.token,
    pid: value.pid,
    maintenanceToken:
      "maintenanceToken" in value && typeof value.maintenanceToken === "string"
        ? value.maintenanceToken
        : undefined,
  };
}

export async function stopHost(
  descriptor: unknown,
  options: {
    request?: typeof fetch;
    kill?: (pid: number, signal: NodeJS.Signals | 0) => unknown;
    timeoutMs?: number;
  } = {},
) {
  const connection = parseHostConnection(descriptor);
  const request = options.request ?? fetch;
  const kill = options.kill ?? ((pid, signal) => process.kill(pid, signal));
  const running = () => {
    try {
      kill(connection.pid, 0);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
      throw error;
    }
  };
  if (!running()) return;
  // Authenticate the host before requesting maintenance.
  const response = await request(new URL("/api/host/health", connection.url), {
    headers: { Authorization: `Bearer ${connection.token}` },
    redirect: "error",
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("The local host could not be authenticated");
  }
  const health: unknown = await response.json();
  if (
    !health ||
    typeof health !== "object" ||
    !("pid" in health) ||
    health.pid !== connection.pid
  )
    throw new Error(
      "The saved process does not match the authenticated host. Restart stream3 to reconnect.",
    );
  if (
    !("restartBlockedReason" in health) ||
    health.restartBlockedReason !== null
  )
    throw new Error(
      "restartBlockedReason" in health &&
        typeof health.restartBlockedReason === "string"
        ? health.restartBlockedReason
        : "Cannot verify that the host is idle. Keep it running and reconnect before restarting.",
    );
  if (connection.maintenanceToken) {
    const response = await request(
      new URL("/internal/shutdown", connection.url),
      {
        method: "POST",
        headers: { Authorization: `Bearer ${connection.maintenanceToken}` },
        signal: AbortSignal.timeout(options.timeoutMs ?? 15000),
        redirect: "error",
      },
    );
    if (response.status === 409) {
      const body: unknown = await response.json();
      throw new Error(
        body &&
          typeof body === "object" &&
          "error" in body &&
          typeof body.error === "string"
          ? body.error
          : "Studio maintenance is currently blocked",
      );
    }
    if (response.status !== 202) {
      await response.body?.cancel();
      throw new Error(
        "The local host refused graceful shutdown. Reconnect and try again.",
      );
    }
    await response.body?.cancel();
  } else {
    // Hosts predating the maintenance endpoint handle SIGTERM gracefully on Unix.
    if (process.platform === "win32")
      throw new Error(
        "This older Studio host cannot accept a graceful shutdown request. Quit it using its installed version before upgrading.",
      );
    try {
      kill(connection.pid, "SIGTERM");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  }
  const deadline = Date.now() + (options.timeoutMs ?? 15000);
  while (running()) {
    if (Date.now() >= deadline)
      throw new Error(
        "The local host has not finished shutting down. Try quitting again.",
      );
    await sleep(100);
  }
}
