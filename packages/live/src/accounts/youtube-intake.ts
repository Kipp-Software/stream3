import type {
  AccountConnection,
  YoutubeBroadcastTarget,
} from "@stream3/contracts";
import { ProviderError } from "@stream3/providers/accounts";
import { youtubeEvents, type EventHooks } from "./events.ts";
import type { EventBinding } from "./event-authority.ts";
import type { YoutubeBroadcastHooks } from "./youtube-broadcasts.ts";
import { makeYoutubeMonitoredChats } from "./youtube-monitored-chats.ts";

type Worker = {
  current: () => boolean;
  controller: AbortController;
  task: Promise<void>;
  monitored?: ReturnType<typeof makeYoutubeMonitoredChats>;
  refreshMonitored: () => Promise<void>;
};

type State =
  | { kind: "stopped" | "blocked" }
  | { kind: "retiring"; task: Promise<void> }
  | { kind: "running"; worker: Worker; events: AccountConnection["events"] };

/** One primary cursor and its monitored children. A retired worker can only finish cleanup. */
export function makeYoutubeIntake(options: {
  stream?: typeof youtubeEvents;
  status?: YoutubeBroadcastHooks["status"];
  selectedId: () => string | undefined;
  publish: EventHooks["health"];
}) {
  const stream = options.stream ?? youtubeEvents;
  let state: State = { kind: "stopped" };
  function stop() {
    if (state.kind === "retiring") return state.task;
    if (state.kind !== "running") return Promise.resolve();
    const { worker } = state;
    state = { kind: "retiring", task: worker.task };
    worker.controller.abort();
    options.publish("offline");
    return worker.task;
  }

  return {
    stop,
    captureCurrent: () =>
      state.kind === "running" ? state.worker.current : undefined,
    get listening() {
      return state.kind === "running" && state.events === "listening";
    },
    recognizes: (binding: EventBinding) =>
      state.kind === "running" &&
      state.worker.monitored?.recognizes(binding) === true,
    accepts: (binding: EventBinding) =>
      state.kind === "running" &&
      state.worker.monitored?.accepts(binding) === true,
    refreshMonitored: () =>
      state.kind === "running" ? state.worker.refreshMonitored() : undefined,
    waitForAccess() {
      state = { kind: "blocked" };
      options.publish(
        "degraded",
        "Reconnect YouTube with read access to receive chat and alerts.",
      );
    },
    start(
      controller: AbortController,
      hooks: EventHooks,
      checks: number,
      target: YoutubeBroadcastTarget | null,
    ) {
      const { signal } = controller;
      const support = hooks.youtubeSupport!;
      const current = () =>
        state.kind === "running" &&
        state.worker === worker &&
        support.isCurrent();
      let primary: Parameters<EventHooks["health"]> = ["connecting"];
      const publish = () => {
        if (state.kind !== "running" || !current()) return;
        const error = worker.monitored?.error();
        state.events = error ? "degraded" : primary[0];
        options.publish(state.events, error ?? primary[1]);
      };
      const intake: EventHooks = {
        ...hooks,
        health: (...value) => {
          primary = value;
          publish();
        },
      };
      let refreshing: Promise<void> | undefined;
      let requested = false;
      const refreshMonitored = () => {
        if (!options.status || !current()) return Promise.resolve();
        requested = true;
        return (refreshing ??= (async () => {
          while (requested && current()) {
            requested = false;
            try {
              const status = await options.status!(support.accountId);
              if (current())
                worker.monitored!.reconcile(status, options.selectedId());
            } catch {
              intake.health(
                "degraded",
                "Monitored chat configuration is unavailable. Refresh YouTube broadcasts.",
              );
            }
          }
        })().finally(() => {
          refreshing = undefined;
        }));
      };
      // Register the pending configuration read, dispatch and cleanup as a single lifetime.
      const task = Promise.resolve()
        .then(async () => {
          if (!current()) return;
          await refreshMonitored();
          if (!current()) return;
          await stream(intake, signal, checks, undefined, target);
        })
        .catch((error) => {
          if (!signal.aborted && error instanceof ProviderError)
            primary = ["degraded", error.message];
        })
        .finally(async () => {
          if (state.kind === "running" && state.worker === worker) {
            state = { kind: "retiring", task };
            controller.abort();
            options.publish(
              "degraded",
              (primary[0] === "degraded" && primary[1]) ||
                "YouTube chat delivery stopped. Refresh YouTube to reconnect.",
            );
          }
          await worker.monitored?.close();
          await refreshing;
          if (state.kind === "retiring" && state.task === task)
            state = { kind: "stopped" };
        });
      const worker: Worker = {
        current,
        controller,
        task,
        refreshMonitored,
        monitored: options.status
          ? makeYoutubeMonitoredChats(intake, signal, publish, stream)
          : undefined,
      };
      state = { kind: "running", worker, events: "connecting" };
      publish();
    },
  };
}
