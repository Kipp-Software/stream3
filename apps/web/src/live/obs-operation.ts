export type ObsOperation = "idle" | "settings" | "command";
export type ObsOperationState = {
  operation: ObsOperation;
  refreshing: boolean;
};

/** One mounted editor owns admission, observation ordering and cancellation. */
export function createObsOperationScope(
  changed: (state: ObsOperationState) => void,
  reportError: (error: unknown) => void,
) {
  const lifetime = new AbortController();
  let command: { done: Promise<void>; refreshes: boolean } | null = null;
  let observation: AbortController | null = null;
  let operation: ObsOperation = "idle";
  const publish = () => {
    if (!lifetime.signal.aborted)
      changed({ operation, refreshing: observation !== null });
  };
  const execute = async (
    task: (signal: AbortSignal) => Promise<void>,
    signal: AbortSignal,
  ) => {
    try {
      if (!signal.aborted) await task(signal);
    } catch (error) {
      if (!signal.aborted) {
        reportError(error);
        throw error;
      }
    }
  };
  return {
    async read(
      task: (signal: AbortSignal) => Promise<void>,
      signal?: AbortSignal,
    ) {
      if (lifetime.signal.aborted) return;
      // A command's acknowledgement read also satisfies refreshes requested
      // while it is running. Its owner reports any failure exactly once.
      if (command?.refreshes) {
        try {
          await command.done;
        } catch (error) {
          if (!lifetime.signal.aborted && !signal?.aborted) throw error;
        }
        return;
      }
      observation?.abort();
      const current = new AbortController();
      observation = current;
      const combined = AbortSignal.any([
        lifetime.signal,
        current.signal,
        ...(signal ? [signal] : []),
      ]);
      publish();
      try {
        await command?.done;
        await execute(task, combined);
      } catch (error) {
        if (!combined.aborted) throw error;
      } finally {
        if (observation === current) {
          observation = null;
          publish();
        }
      }
    },
    run(
      kind: Exclude<ObsOperation, "idle">,
      task: (signal: AbortSignal) => Promise<void>,
      refresh?: (signal: AbortSignal) => Promise<void>,
    ) {
      if (lifetime.signal.aborted || command) return Promise.resolve();
      observation?.abort();
      observation = null;
      operation = kind;
      // Reserve synchronously, before invoking code that may yield or re-enter.
      const done = Promise.resolve()
        .then(() =>
          execute(async (signal) => {
            await task(signal);
            if (!signal.aborted) await refresh?.(signal);
          }, lifetime.signal),
        )
        .finally(() => {
          command = null;
          operation = "idle";
          publish();
        });
      command = { done, refreshes: !!refresh };
      publish();
      return done;
    },
    close() {
      lifetime.abort();
      observation?.abort();
    },
  };
}
