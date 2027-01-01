import { useRef, useState } from "react";
import type { ApiAction } from "@stream3/contracts";

/** Serialize requests within the owning control or resource, not the workspace. */
export function useLocalAction(action: ApiAction) {
  const [pending, setPending] = useState<string | null>(null);
  const inFlight = useRef(false);
  const run: ApiAction = async (label, path, body) => {
    if (inFlight.current) return undefined;
    inFlight.current = true;
    setPending(label);
    try {
      return await action(label, path, body);
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  };
  return { run, pending };
}
