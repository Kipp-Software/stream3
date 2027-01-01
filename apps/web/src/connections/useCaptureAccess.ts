import { useEffect, useEffectEvent, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { CaptureAccess, CaptureDevice } from "@stream3/contracts";
import { useObsRefreshReader } from "../live/ObsRefresh";
import { useObsOperation } from "../live/useObsOperation";

// Only an explicit request carries a device kind. Rechecking after a system
// dialog or returning to the app must never prompt for another permission.
export function useCaptureAccess(client: Stream3Client) {
  const [access, setAccess] = useState<CaptureAccess>();
  const [error, setError] = useState("");
  const [awaiting, setAwaiting] = useState<CaptureDevice>();
  const scope = useObsOperation(client, setError);
  const busy = scope.operation !== "idle" || scope.refreshing;
  function observe(next: CaptureAccess) {
    // macOS screen preflight cannot distinguish denial from a first request.
    // Keep the actionable denial through passive reads, including the screen
    // status returned while requesting a different device. A grant wins.
    setAccess((last) =>
      next.platform === "macos" &&
      next.screen === "undetermined" &&
      last?.platform === "macos" &&
      last.screen === "denied"
        ? { ...next, screen: "denied" }
        : next,
    );
  }
  async function read(signal: AbortSignal) {
    const result = await client.request(
      "/api/obs/source-access",
      {},
      { signal },
    );
    signal.throwIfAborted();
    setError("");
    observe(result);
    setAwaiting((current) =>
      current && result[current] === "undetermined" ? current : undefined,
    );
  }
  const refresh = () => void scope.read(read).catch(() => {});
  const check = useEffectEvent(refresh);
  useEffect(() => {
    check();
    const onFocus = () => check();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [client]);
  useObsRefreshReader((signal) => scope.read(read, signal));
  function request(kind: CaptureDevice) {
    if (busy) return;
    void scope.run("command", async (signal) => {
      setError("");
      const result = await client.request(
        "/api/obs/source-access",
        { kind },
        { signal },
      );
      signal.throwIfAborted();
      observe(result);
      setAwaiting(result[kind] === "undetermined" ? kind : undefined);
    });
  }
  function open(settings: () => Promise<void>) {
    if (busy) return;
    void scope.run("command", async () => {
      setError("");
      await settings();
    });
  }
  return { access, awaiting, error, busy, refresh, request, open };
}
