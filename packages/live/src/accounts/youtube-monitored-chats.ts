import { randomUUID } from "node:crypto";
import type { YoutubeBroadcastMonitoringStatus } from "@stream3/contracts";
import { youtubeEvents, type EventHooks } from "./events.ts";
import type { EventBinding } from "./event-authority.ts";

type Worker = {
  broadcastId: string;
  incarnation: string;
  startedAt: number;
  chatId?: string;
  controller: AbortController;
  task: Promise<void>;
  error?: string;
  done?: boolean;
};

/** Additional monitored chats share the account owner, while each cursor and pending packet has one worker. */
export function makeYoutubeMonitoredChats(
  hooks: EventHooks,
  signal: AbortSignal,
  changed: () => void,
  stream: typeof youtubeEvents = youtubeEvents,
) {
  const workers = new Map<string, Worker>();
  const retiring = new Set<Promise<void>>();
  const issued = new WeakMap<
    EventBinding,
    { worker: Worker; chatId: string | undefined }
  >();
  let latest:
    | { status: YoutubeBroadcastMonitoringStatus; selectedId?: string }
    | undefined;
  let capacityError: string | undefined;
  let closed = false;
  const retire = (worker: Worker) => {
    workers.delete(worker.broadcastId);
    worker.controller.abort();
    retiring.add(worker.task);
    void worker.task.finally(() => {
      retiring.delete(worker.task);
      if (!closed && latest) owner.reconcile(latest.status, latest.selectedId);
    });
  };
  const stop = () => {
    closed = true;
    for (const worker of workers.values()) retire(worker);
  };
  signal.addEventListener("abort", stop, { once: true });
  const owner = {
    reconcile(status: YoutubeBroadcastMonitoringStatus, selectedId?: string) {
      if (closed || signal.aborted || !hooks.youtubeSupport) return;
      latest = { status, selectedId };
      capacityError = undefined;
      const targets = new Set(
        status.accountId === hooks.youtubeSupport.accountId
          ? status.monitored
              .filter((row) => row.status === "live" && row.id !== selectedId)
              .map((row) => row.id)
          : [],
      );
      for (const worker of workers.values()) {
        if (worker.done) workers.delete(worker.broadcastId);
        else if (!targets.has(worker.broadcastId)) retire(worker);
      }
      for (const broadcastId of targets) {
        if (workers.has(broadcastId)) continue;
        if (workers.size + retiring.size >= 20) {
          capacityError =
            "Monitored chats are waiting for retired workers to stop (20-worker limit).";
          continue;
        }
        const controller = new AbortController();
        const worker: Worker = {
          broadcastId,
          incarnation: randomUUID(),
          startedAt: Date.now(),
          controller,
          task: Promise.resolve(),
        };
        workers.set(broadcastId, worker);
        const current = () =>
          !closed &&
          !signal.aborted &&
          !controller.signal.aborted &&
          workers.get(broadcastId) === worker &&
          hooks.youtubeSupport!.isCurrent();
        worker.task = Promise.resolve()
          .then(() =>
            stream(
              {
                ...hooks,
                request: (url, init, response) =>
                  hooks.request(
                    url,
                    {
                      ...init,
                      signal: AbortSignal.any([signal, controller.signal]),
                    },
                    response,
                  ),
                youtubeSupport: {
                  accountId: hooks.youtubeSupport!.accountId,
                  incarnation: worker.incarnation,
                  startedAt: worker.startedAt,
                  isCurrent: current,
                },
                video: async (id, chatId) => {
                  if (current())
                    worker.chatId = id === broadcastId ? chatId : undefined;
                },
                health: (health, error) => {
                  if (!current()) return;
                  worker.error =
                    health === "degraded"
                      ? (error ?? "Chat delivery interrupted.")
                      : undefined;
                  changed();
                },
                // Additional chats deliver only captured, account-bound packets.
                ingest: (event, binding) => {
                  if (!binding) return Promise.resolve();
                  issued.set(binding, { worker, chatId: worker.chatId });
                  return hooks.ingest(event, binding);
                },
              },
              AbortSignal.any([signal, controller.signal]),
              1,
              undefined,
              { accountId: hooks.youtubeSupport!.accountId, broadcastId },
            ),
          )
          .catch(() => {
            if (current()) {
              worker.error = "Chat delivery stopped. Reconnect YouTube.";
              changed();
            }
          })
          .finally(() => {
            worker.done = true;
            if (current()) {
              worker.error ??=
                "Chat delivery stopped. Refresh broadcasts to reconnect.";
              changed();
            }
          });
      }
      changed();
    },
    recognizes(binding: EventBinding): boolean {
      const captured = issued.get(binding);
      if (!captured) return false;
      const context =
        binding.kind === "youtubeSupport"
          ? binding
          : binding.kind === "chat"
            ? binding.youtube
            : undefined;
      return (
        !!context &&
        context.videoId === captured.worker.broadcastId &&
        binding.accountId === hooks.youtubeSupport?.accountId &&
        context.incarnation === captured.worker.incarnation &&
        context.workerStartedAt === captured.worker.startedAt &&
        captured.chatId ===
          (binding.kind === "youtubeSupport"
            ? binding.liveChatId
            : binding.kind === "chat"
              ? binding.channelId
              : undefined)
      );
    },
    accepts(binding: EventBinding): boolean {
      const captured = issued.get(binding);
      return (
        !!captured &&
        owner.recognizes(binding) &&
        !closed &&
        !signal.aborted &&
        !captured.worker.controller.signal.aborted &&
        workers.get(captured.worker.broadcastId) === captured.worker
      );
    },
    error() {
      const worker = [...workers.values()].find((value) => value.error);
      if (capacityError) return capacityError;
      return worker
        ? `Monitored broadcast ${worker.broadcastId}: ${worker.error}`
        : undefined;
    },
    async close() {
      stop();
      signal.removeEventListener("abort", stop);
      await Promise.all(retiring);
    },
  };
  return owner;
}
