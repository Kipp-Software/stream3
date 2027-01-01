import { reloadRelease } from "../rendering/reload-release";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  createConnectionRuntime,
  emptyConnection,
  type Stream3Client,
  type ConnectionState,
} from "@stream3/client";

import { createStoreSelector } from "./selector";
import { selectHostState, equalHostState } from "./host-projection";

const idleStore = {
  getSnapshot: (): ConnectionState => emptyConnection,
  subscribe: () => () => {},
};
export function useHostSelector<T>(
  runtime: ReturnType<typeof createConnectionRuntime> | null,
  select: (state: ConnectionState) => T,
  equal: (a: T, b: T) => boolean = Object.is,
) {
  const store = useMemo(
    () => createStoreSelector(runtime ?? idleStore, select, equal),
    [runtime, select, equal],
  );
  // Selector changes must not release the connection's last subscriber: that
  // stops polling and forces a new handshake. React checks the cached projection
  // on each publication, so unrelated updates still do not trigger renders.
  return useSyncExternalStore(
    (runtime ?? idleStore).subscribe,
    store.getSnapshot,
  );
}

export function useHostState(
  client: Stream3Client | null,
  overlayId?: string,
  select = selectHostState,
) {
  const runtime = useMemo(
    () => (client ? createConnectionRuntime(client) : null),
    [client],
  );
  useEffect(() => runtime?.selectOverlay(overlayId), [runtime, overlayId]);
  const state = useHostSelector(runtime, select, equalHostState);
  useEffect(() => {
    if (state.status === "incompatible") reloadRelease();
  }, [state.status]);
  useEffect(() => {
    const wake = () => runtime?.reconnect();
    window.addEventListener("online", wake);
    const foreground = () => {
      if (!document.hidden && runtime?.getSnapshot().status !== "ready") wake();
    };
    document.addEventListener("visibilitychange", foreground);
    return () => {
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", foreground);
      // useSyncExternalStore owns polling lifetime through subscription cleanup.
      // StrictMode replays this effect with the same runtime; close is terminal.
    };
  }, [runtime]);
  return { ...state, runtime };
}
