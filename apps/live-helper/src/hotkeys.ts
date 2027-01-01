import type { AutomationHotkey } from "@stream3/contracts";

type Registrar = {
  register: (key: string, callback: () => void) => boolean;
  unregister: (key: string) => void;
};
/** Owns native registrations; refreshes configuration without replacing unchanged shortcuts. */
export function automationHotkeys(options: {
  registrar: Registrar;
  read: () => Promise<AutomationHotkey[]>;
  invoke: (automationId: string) => Promise<unknown>;
  error: (message: string) => void;
}) {
  const active = new Map<string, string>();
  const running = new Set<string>();
  const errors = new Map<string, string>();
  let closed = false;
  let refreshing: Promise<void> | undefined;
  const refresh = () =>
    (refreshing ??= (async () => {
      const bindings = await options.read();
      if (closed) return;
      const desired = new Map(
        bindings.map((binding) => [binding.accelerator, binding.automationId]),
      );
      for (const key of errors.keys())
        if (!desired.has(key)) errors.delete(key);
      for (const [key, id] of active)
        if (desired.get(key) !== id) {
          options.registrar.unregister(key);
          active.delete(key);
        }
      for (const [key, id] of desired)
        if (!active.has(key)) {
          let registered = false;
          let failure: string | undefined;
          try {
            registered = options.registrar.register(key, () => {
              if (closed || running.has(key)) return;
              running.add(key);
              void options
                .invoke(id)
                .then(() => {
                  errors.delete(key);
                })
                .catch((error: unknown) => {
                  const message =
                    error instanceof Error ? error.message : "Shortcut failed";
                  errors.set(key, message);
                  options.error(message);
                })
                .finally(() => running.delete(key));
            });
          } catch (error) {
            failure =
              error instanceof Error
                ? error.message
                : "Native registration failed";
          }
          if (registered) {
            active.set(key, id);
            errors.delete(key);
          } else {
            const message = `Shortcut ${key} is unavailable. ${failure ?? "Choose another combination."}`;
            if (errors.get(key) !== message) options.error(message);
            errors.set(key, message);
          }
        }
    })().finally(() => {
      refreshing = undefined;
    }));
  return {
    refresh,
    errors: () => [...errors.values()],
    close() {
      closed = true;
      for (const key of active.keys()) options.registrar.unregister(key);
      active.clear();
    },
  };
}
