import { installProcessDiagnostics } from "@stream3/live/process-diagnostics";
import { createRequire } from "node:module";
import { AppVersion } from "@stream3/contracts";
import {
  prepareApplicationRelease,
  confirmApplicationRelease,
  applicationRuntimeLayout,
} from "./application-release.ts";
import { retireApplicationWhenIdle } from "./application-update.ts";
import { stopLive } from "./live-maintenance.ts";
import { stopHost } from "./studio-maintenance.ts";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connectLive } from "./live-connection.ts";
import { startStudio } from "./studio.ts";

/** Production composition: Studio owns editing; the OS supervisor owns Live.
 * Releasing this application never releases Live or the broadcast executor. */
export async function startApplication(
  options: {
    directory?: string;
    webRoot?: string;
    port?: number;
    livePort?: number;
    signal?: AbortSignal;
    onMaintenanceClosed?: () => void;
  } = {},
) {
  const directory =
    options.directory ??
    process.env.STREAM3_DATA_DIR ??
    join(homedir(), ".local", "share", "stream3");
  const webRoot =
    options.webRoot ??
    process.env.STREAM3_WEB_ROOT ??
    resolve(fileURLToPath(new URL(".", import.meta.url)), "../web");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const signal = options.signal ?? new AbortController().signal;
  await prepareApplicationRelease(
    {
      directory: join(directory, "live"),
      version: AppVersion,
      ...applicationRuntimeLayout(
        process.versions.electron
          ? process.execPath
          : (createRequire(import.meta.url)("electron") as string),
      ),
      ...(import.meta.url.endsWith(".ts")
        ? {
            builtApp: fileURLToPath(new URL("../../../dist", import.meta.url)),
          }
        : {}),
    },
    () =>
      retireApplicationWhenIdle(
        {
          retireLive: (signal) =>
            stopLive(join(directory, "live"), {
              intent: "maintenance",
              signal,
            }),
          stopStudio: async () => {
            const saved = join(directory, "connection.json");
            if (existsSync(saved))
              await stopHost(JSON.parse(readFileSync(saved, "utf8")));
          },
        },
        signal,
      ),
  );
  signal.throwIfAborted();
  const studio = await startStudio({
    devOrigin: process.env.STREAM3_DEV_URL,
    onMaintenanceClosed: options.onMaintenanceClosed,
    directory,
    webRoot,
    live: async (hostId, lifetime) => {
      const live = await connectLive(
        {
          directory: join(directory, "live"),
          hostId,
          port:
            options.livePort ?? Number(process.env.STREAM3_LIVE_PORT || 43131),
          webRoot,
        },
        // Include cold startup of Live and its independent worker.
        AbortSignal.any([signal, lifetime, AbortSignal.timeout(60_000)]),
      );
      signal.throwIfAborted();
      return live;
    },
    port: options.port ?? Number(process.env.STREAM3_PORT || 43130),
  });
  try {
    await confirmApplicationRelease(join(directory, "live"), AppVersion);
    return studio;
  } catch (error) {
    await studio.close();
    throw error;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const diagnostics = installProcessDiagnostics(
    join(
      process.env.STREAM3_DATA_DIR ??
        join(homedir(), ".local", "share", "stream3"),
      "host.log",
    ),
    "studio-host",
  );
  const startup = new AbortController();
  let studio: Awaited<ReturnType<typeof startApplication>> | undefined;
  const shutdown = () => {
    diagnostics.record("shutdown", "signal received");
    startup.abort();
    if (studio) void studio.close().then(() => process.exit(0));
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  studio = await startApplication({
    signal: startup.signal,
    onMaintenanceClosed: () => {
      diagnostics.record("shutdown", "maintenance completed");
      process.exit(0);
    },
  });
  diagnostics.record("ready");
  if (startup.signal.aborted) await studio.close();
  else
    console.log(
      `stream3 studio ready at ${studio.url}. Local credentials: ${join(studio.store.directory, "connection.json")}`,
    );
}
