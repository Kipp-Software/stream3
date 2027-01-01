import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

type Reload = () => Promise<void>;
export function createRefreshScope() {
  const readers = new Set<Reload>();
  return {
    register(reader: Reload) {
      readers.add(reader);
      return () => {
        readers.delete(reader);
      };
    },
    async refresh() {
      const results = await Promise.allSettled(
        [...readers].map((read) => Promise.resolve().then(read)),
      );
      const failures = results.filter((result) => result.status === "rejected");
      if (failures.length)
        throw new Error(
          failures
            .map((result) =>
              String(
                result.reason instanceof Error
                  ? result.reason.message
                  : result.reason,
              ),
            )
            .join("\n"),
        );
    },
  };
}
const Context = createContext<ReturnType<typeof createRefreshScope> | null>(
  null,
);
export function ObsRefreshProvider({ children }: { children: ReactNode }) {
  const [scope] = useState(createRefreshScope);
  return <Context value={scope}>{children}</Context>;
}
export function useObsRefresh() {
  return useContext(Context);
}

/** Register mounted OBS readers without replacing their local edit state. */
export function useObsRefreshReader(
  read: (signal: AbortSignal) => Promise<void>,
) {
  const scope = useObsRefresh();
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });
  useEffect(() => {
    const abort = new AbortController();
    const unregister = scope?.register(async () => {
      try {
        await latest.current(abort.signal);
      } catch (error) {
        if (!abort.signal.aborted) throw error;
      }
    });
    return () => {
      abort.abort();
      unregister?.();
    };
  }, [scope]);
}
