import { startBroadcastWorker } from "./worker.ts";

import type { MultistreamOptions } from "./service.ts";

export async function runBroadcastWorker(options?: MultistreamOptions) {
  const worker = await startBroadcastWorker(
    process.argv[3]!,
    process.argv[4]!,
    options,
  );
  const shutdown = () => {
    void worker.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);

  // Only parent-owned workers have IPC. The parent may have exited during startup.
  if (process.send) {
    process.once("disconnect", shutdown);
    if (!process.connected) shutdown();
  }
}
