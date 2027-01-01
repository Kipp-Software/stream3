import { installProcessDiagnostics } from "@stream3/live/process-diagnostics";
import { join } from "node:path";
import {
  readInstallation,
  readDescriptor,
  writeDescriptor,
} from "@stream3/live/installation";
import type { EngineHost } from "@stream3/live/engine/host";
import { startLive } from "./main.ts";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
/** One desktop-session owner. Production and discovery fixtures share startup,
 * independent supervisor lifetime and authenticated shutdown. */
export async function runLiveOwner(
  directory: string,
  webRoot: string,
  engine: EngineHost,
) {
  const diagnostics = installProcessDiagnostics(
    join(directory, "live.log"),
    "live",
  );
  const installation = await readInstallation(directory);
  const previous = await readDescriptor(directory);
  // The renderer is part of this release, never an independently selected version.
  const live = await startLive({
    ...installation,
    engine,
    broadcastLifetime: "independent",
    directory,
    port: installation.port || previous?.port || 0,
    webRoot,
    onShutdown: () => process.exit(0),
    nativeHelper: {
      executable: process.versions.electron
        ? process.execPath
        : (createRequire(import.meta.url)("electron") as string),
      entry: fileURLToPath(
        new URL(
          import.meta.url.endsWith(".ts")
            ? "../../live-helper/dev.cjs"
            : "../live-helper/main.cjs",
          import.meta.url,
        ),
      ),
    },
  });
  await writeDescriptor(directory, {
    hostId: installation.hostId,
    pid: process.pid,
    port: Number(new URL(live.url).port),
  });
  diagnostics.record("ready");
  const shutdown = () => {
    diagnostics.record("shutdown", "signal received");
    void live.close().then(
      () => process.exit(0),
      (error) => {
        diagnostics.record("shutdown-failed", String(error));
        process.exit(1);
      },
    );
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
