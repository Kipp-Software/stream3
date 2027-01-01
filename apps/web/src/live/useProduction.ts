import { useEffect } from "react";
import type { Stream3Client } from "@stream3/client";

/** Readers that need a first native snapshot cannot wait for connected state
 * to start the engine. Live owns the startup and any later recovery. */
export function useProduction(
  client: Stream3Client | null,
  needed: boolean,
  onError: (message: string) => void,
) {
  useEffect(() => {
    if (!client || !needed) return;
    const abort = new AbortController();
    const { signal } = abort;
    void client.request("/api/obs/reconnect", {}, { signal }).catch((error) => {
      if (!signal.aborted)
        onError(error instanceof Error ? error.message : String(error));
    });
    return () => abort.abort();
  }, [client, needed, onError]);
}
