import * as Schema from "effect/Schema";
import {
  PlayerResponseSchema,
  type PlayerReport,
  type PlayerReceipt,
  type PlayerResponse,
} from "@stream3/contracts";

/** This session belongs to one parent frame, never to the URL or to author code.
 * A reconnect reconciles a small ordered outbox against Live's current playback ID. */
export function createComponentPlayer(
  target: Omit<PlayerReport, "instance" | "receipt">,
  token: string,
  update: (status: PlayerResponse) => void,
  send: typeof fetch = fetch,
) {
  const instance = crypto.randomUUID();
  const controller = new AbortController();
  let pending: PlayerReceipt[] = [];
  let busy = false;
  let current: PlayerResponse = {};
  let expires = 0;
  let masked = false;
  const apply = (next: PlayerResponse) => {
    if (!masked && JSON.stringify(current) === JSON.stringify(next)) return;
    masked = false;
    current = next;
    pending = pending.filter(
      (item) => item.playbackId === current.playback?.playbackId,
    );
    update(current);
  };
  const exchange = async () => {
    if (busy || controller.signal.aborted) return;
    busy = true;
    try {
      do {
        if (
          pending[0]?.status === "presented" &&
          typeof document !== "undefined" &&
          document.hidden
        )
          pending.shift();
        const receipt = pending[0];
        const result = await send("/api/overlay/player", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + token,
          },
          body: JSON.stringify({ ...target, instance, receipt }),
          redirect: "error",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(3000),
          ]),
        });
        if (controller.signal.aborted) return;
        if (!result.ok) {
          if ([400, 401, 403, 404, 409].includes(result.status)) apply({});
          return;
        }
        const value = Schema.decodeUnknownSync(PlayerResponseSchema)(
          await result.json(),
        );
        if (controller.signal.aborted) return;
        expires = Date.now() + 8500;
        if (receipt) pending.shift();
        apply(value);
      } while (pending.length);
    } catch {
      // Heartbeats retry the same playback identity. Never infer an end from a timeout.
    } finally {
      busy = false;
    }
  };
  const poll = setInterval(() => {
    // A short network outage must hide unconfirmed playback without
    // forgetting an accepted end or error. Reconcile by playback ID first.
    if (
      !masked &&
      Date.now() > expires &&
      (current.identify || current.playback)
    ) {
      masked = true;
      update({});
    }
    void exchange();
  }, 2000);
  void exchange();
  return {
    offer(receipt: PlayerReceipt) {
      if (
        controller.signal.aborted ||
        masked ||
        receipt.playbackId !== current.playback?.playbackId ||
        pending.length === 4 ||
        pending.some((item) => item.status === receipt.status)
      )
        return;
      // Native media elements can repeat events after buffering or a seek.
      // Account for preceding receipts that have not been acknowledged yet.
      const status = pending.at(-1)?.status ?? current.playback.status;
      if (
        status === "ended" ||
        status === "error" ||
        (receipt.status === "presented" &&
          receipt.capture !== current.playback.capture?.id) ||
        (receipt.status === "ready" && status !== "loading") ||
        (receipt.status === "started" && status !== "ready") ||
        (receipt.status === "ended" && status !== "started")
      )
        return;
      pending.push(receipt);
      void exchange();
    },
    close() {
      clearInterval(poll);
      controller.abort();
      pending = [];
    },
  };
}
