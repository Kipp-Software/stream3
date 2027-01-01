import { spawn } from "node:child_process";
import { join } from "node:path";
import { startupDescriptor } from "@stream3/live/startup-descriptor";
import { AppVersion, ProtocolVersion } from "@stream3/contracts";
import { applicationRelease } from "./application-release.ts";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import {
  initializeInstallation,
  readDescriptor,
  processExists,
} from "@stream3/live/installation";
import { RequestError } from "@stream3/workflows/errors";
import { startLiveService } from "./live-supervisor.ts";

function interruptedHealthRead(error: unknown, timeout: AbortSignal) {
  // A timeout after receiving the headers can abort the response body.
  if (timeout.aborted && error instanceof Error)
    return error === timeout.reason || error.name === "AbortError";
  if (!(error instanceof TypeError)) return false;
  const cause = error.cause as NodeJS.ErrnoException | undefined;
  return [
    "ECONNREFUSED",
    "ECONNRESET",
    "EPIPE",
    "ETIMEDOUT",
    "UND_ERR_SOCKET",
    "UND_ERR_CONNECT_TIMEOUT",
  ].includes(cause?.code ?? "");
}

/** Studio adopts an authenticated independent owner. Unresponsive owners are never
 * duplicated, and releasing this client never terminates live execution. */
export async function connectLive(
  options: {
    directory: string;
    hostId: string;
    port: number;
    webRoot: string;
    entry?: URL;
  },
  signal: AbortSignal,
  startService = startLiveService,
) {
  signal.throwIfAborted();
  const release = options.entry
    ? undefined
    : await applicationRelease(options.directory, AppVersion);
  const installation = await initializeInstallation(
    options.directory,
    options.hostId,
    options.port,
  );
  const authenticate = async (
    descriptor: NonNullable<Awaited<ReturnType<typeof readDescriptor>>>,
    starting: boolean,
  ) => {
    if (descriptor.hostId !== options.hostId)
      throw new RequestError(
        "Live process belongs to another installation",
        409,
      );
    const url = `http://127.0.0.1:${descriptor.port}`;
    const checkOwner = async () => {
      const current = await readDescriptor(options.directory);
      signal.throwIfAborted();
      if (
        current?.pid !== descriptor.pid ||
        current.hostId !== descriptor.hostId ||
        current.port !== descriptor.port ||
        !processExists(descriptor.pid)
      )
        throw new RequestError("Live process identity changed", 409);
    };
    // A cold owner can publish its descriptor before its event loop settles.
    // Retry only this read, pinned to that owner and the caller's deadline.
    for (let attempt = 0; ; attempt++) {
      const timeout = AbortSignal.timeout(2000);
      try {
        const response = await fetch(`${url}/internal/health`, {
          headers: { Authorization: `Bearer ${installation.controlToken}` },
          signal: AbortSignal.any([signal, timeout]),
          redirect: "error",
        });
        if (!response.ok)
          throw new RequestError(
            "Live process could not be authenticated",
            503,
          );
        const health = await response.json();
        if (health.pid !== descriptor.pid || health.hostId !== options.hostId)
          throw new RequestError("Live process identity changed", 409);
        if (
          health.appVersion !== AppVersion ||
          health.protocolVersion !== ProtocolVersion
        )
          throw new RequestError(
            "Application versions differ; finish the stream3 update before connecting",
            409,
          );
        await checkOwner();
        return { url, token: installation.controlToken, pid: descriptor.pid };
      } catch (error) {
        signal.throwIfAborted();
        if (!starting || attempt >= 3 || !interruptedHealthRead(error, timeout))
          throw error;
        await delay(200 * 2 ** attempt, undefined, { signal });
        await checkOwner();
      }
    }
  };
  const previous = await readDescriptor(options.directory);
  if (previous && processExists(previous.pid))
    return authenticate(previous, false);
  let entry =
    options.entry ??
    new URL(
      import.meta.url.endsWith(".ts")
        ? "../../live/src/entry.ts"
        : "./live-engine.mjs",
      import.meta.url,
    );
  let executable = process.execPath;
  let webRoot = options.webRoot;
  if (release) {
    executable = release.executable;
    entry = pathToFileURL(release.entry);
    webRoot = release.webRoot;
  }
  const args = [
    ...(entry.pathname.endsWith(".ts")
      ? ["--import", import.meta.resolve("tsx")]
      : []),
    fileURLToPath(entry),
    options.directory,
    webRoot,
  ];
  if (!options.entry || process.platform === "darwin") {
    await startService(
      {
        directory: options.directory,
        login: !options.entry,
        executable,
        args,
        environment: {
          ...Object.fromEntries(
            Object.entries(process.env).filter(
              (entry): entry is [string, string] =>
                entry[1] !== undefined &&
                (entry[0].startsWith("STREAM3_") ||
                  entry[0].toUpperCase() === "PATH" ||
                  entry[0] === "HOME" ||
                  [
                    "XDG_CONFIG_HOME",
                    "SystemRoot",
                    "TEMP",
                    "TMP",
                    "USERPROFILE",
                    "APPDATA",
                    "LOCALAPPDATA",
                  ].includes(entry[0])),
            ),
          ),
          ELECTRON_RUN_AS_NODE: "1",
        },
      },
      signal,
    );
  }
  const child =
    !options.entry || process.platform === "darwin"
      ? undefined
      : spawn(executable, args, {
          detached: true,
          stdio: "ignore",
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        });
  let launchError: Error | undefined;
  child?.on("error", (error) => {
    launchError = error;
  });
  child?.unref();
  // The caller owns the startup deadline. Cold OS service startup can exceed
  // ten seconds on a new installation. Never relaunch while it is pending.
  using hint = startupDescriptor(join(options.directory, "connection.json"));
  for (;;) {
    signal.throwIfAborted();
    const descriptor = await readDescriptor(options.directory);
    if (descriptor && processExists(descriptor.pid))
      return authenticate(descriptor, true);
    if (launchError) throw launchError;
    if (child && (child.exitCode !== null || child.signalCode !== null))
      throw new RequestError("Live engine exited during startup", 503);
    await hint.wait(100, signal);
  }
}
