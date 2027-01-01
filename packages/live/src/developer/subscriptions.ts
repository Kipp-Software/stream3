import type {
  DeveloperRequest,
  DeveloperResponse,
  DeveloperEventFrame,
  DeveloperEventPage,
  DeveloperEventType,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import { developerEventLimits } from "./limits.ts";

type EventControlRequest = Extract<
  DeveloperRequest,
  {
    method: "events.subscribe" | "events.ack" | "events.unsubscribe";
  }
>;
type Subscription = {
  types: readonly DeveloperEventType[];
  cursor: string;
  head: string;
  blocked: boolean;
  ack: string;
  checkpoint: string;
  checkpointAt: number;
  bytes: number;
  sent: { cursor: string; bytes: number; at: number }[];
};
export type ReadEventPage = (
  types: readonly DeveloperEventType[],
  cursor?: string,
  capacity?: number,
) => Promise<DeveloperEventPage & { head: string }>;
/** One socket owns delivery windows. Cursors are client checkpoints, never a promise of exactly-once delivery. */
export function developerSubscriptions(options: {
  read: ReadEventPage;
  wake?: () => void;
  authenticate: (externalRequest: boolean) => Promise<unknown>;
  reserve: () => void;
  release: () => void;
  send: (frame: DeveloperEventFrame) => void;
  close: (reason: string) => void;
  replayGap?: () => void;
  slowConsumer?: () => void;
}) {
  const subscriptions = new Map<string, Subscription>();
  let closed = false,
    authenticatedAt = 0;
  let tail = Promise.resolve();
  // While a window drains, coalesce individual SDK acknowledgements. A
  // single ACK still resumes delivery, even if no other message follows it.
  let refill: NodeJS.Timeout | undefined;
  const resume = () => {
    if (!options.wake || refill) return;
    refill = setTimeout(() => {
      refill = undefined;
      if (!closed && subscriptions.size) options.wake?.();
    }, 4);
  };
  const serialize = <A>(work: () => Promise<A>): Promise<A> => {
    const result = tail.then(work);
    tail = result.then(
      () => {},
      () => {},
    );
    return result;
  };
  const remove = (id: string) => {
    if (subscriptions.delete(id)) options.release();
  };
  const command = (request: EventControlRequest): Promise<DeveloperResponse> =>
    serialize(async () => {
      await options.authenticate(true);
      if (closed) throw new RequestError("Session closed", 409);
      switch (request.method) {
        case "events.subscribe": {
          const input = request.input;
          if (subscriptions.has(input.subscriptionId))
            throw new RequestError("Subscription ID is already active", 409);
          if (subscriptions.size >= 8)
            throw new RequestError(
              "Use at most 8 subscriptions per connection",
              429,
            );
          // Admission needs a verified position only. The first worker turn
          // reads payloads once, after the subscribe response has been sent.
          const page = await options.read(input.types, input.cursor, 0);
          if (page.gap) options.replayGap?.();
          const cursor = page.gap ? page.cursor : (input.cursor ?? page.cursor);
          if (!page.gap && !closed) {
            options.reserve();
            subscriptions.set(input.subscriptionId, {
              types: [...new Set(input.types)],
              cursor,
              head: page.head,
              blocked: false,
              ack: cursor,
              checkpoint: cursor,
              checkpointAt: Date.now(),
              bytes: 0,
              sent: [],
            });
            if (cursor !== page.head) options.wake?.();
          }
          return {
            version: 1,
            id: request.id,
            result: {
              subscriptionId: input.subscriptionId,
              cursor,
              gap: page.gap,
            },
          };
        }
        case "events.ack": {
          const sub = subscriptions.get(request.input.subscriptionId);
          if (!sub) throw new RequestError("Subscription not found", 404);
          if (request.input.cursor !== sub.ack) {
            const index = sub.sent.findIndex(
              (item) => item.cursor === request.input.cursor,
            );
            if (index < 0)
              throw new RequestError(
                "Acknowledge only a delivered cursor from this subscription",
                409,
              );
            for (const item of sub.sent.splice(0, index + 1))
              sub.bytes -= item.bytes;
            sub.ack = request.input.cursor;
            sub.checkpoint = sub.ack;
            sub.blocked = false;
            if (sub.cursor !== sub.head) resume();
          }
          return { version: 1, id: request.id, result: { ok: true } };
        }
        case "events.unsubscribe":
          remove(request.input.subscriptionId);
          return { version: 1, id: request.id, result: { ok: true } };
      }
    });
  const pump = async (head?: string) => {
    if (closed || !subscriptions.size) return;
    return serialize(async () => {
      if (closed || !subscriptions.size) return;
      try {
        if (Date.now() - authenticatedAt >= 1000) {
          await options.authenticate(false);
          authenticatedAt = Date.now();
        }
        for (const [id, sub] of subscriptions) {
          if (closed) return;
          if (head !== undefined) sub.head = head;
          // Coalesce filtered traffic. Never checkpoint across an outstanding delivery.
          if (
            !sub.sent.length &&
            sub.cursor !== sub.checkpoint &&
            Date.now() - sub.checkpointAt >= 1000
          ) {
            options.send({
              version: 1,
              type: "checkpoint",
              subscriptionId: id,
              cursor: sub.cursor,
            });
            sub.checkpoint = sub.cursor;
            sub.checkpointAt = Date.now();
          }
          if (sub.sent[0] && Date.now() - sub.sent[0].at > 30000) {
            options.slowConsumer?.();
            options.close("Event acknowledgement timeout");
            return;
          }
          if (
            sub.cursor === sub.head ||
            sub.blocked ||
            sub.sent.length >= developerEventLimits.window ||
            sub.bytes >= developerEventLimits.windowBytes
          )
            continue;
          const page = await options.read(
            sub.types,
            sub.cursor,
            developerEventLimits.window - sub.sent.length,
          );
          if (closed) return;
          // A revoke may have committed between the page transaction and this turn.
          // Recheck before handing the bounded batch to the socket, with no yield between frames.
          if (page.events.length) {
            await options.authenticate(false);
            if (closed) return;
            authenticatedAt = Date.now();
          }
          sub.head = page.head;
          if (page.gap) {
            options.replayGap?.();
            options.send({
              version: 1,
              type: "gap",
              subscriptionId: id,
              cursor: page.cursor,
              reason: page.gap,
            });
            remove(id);
            continue;
          }
          for (const delivery of page.events) {
            const frame: DeveloperEventFrame = {
              version: 1,
              type: "event",
              subscriptionId: id,
              ...delivery,
            };
            const bytes = Buffer.byteLength(JSON.stringify(frame));
            if (
              sub.sent.length >= developerEventLimits.window ||
              sub.bytes + bytes > developerEventLimits.windowBytes
            ) {
              sub.blocked = true;
              break;
            }
            sub.sent.push({ cursor: delivery.cursor, bytes, at: Date.now() });
            sub.bytes += bytes;
            sub.cursor = delivery.cursor;
            options.send(frame);
          }
          if (!sub.blocked) {
            sub.cursor = page.cursor;
            if (
              sub.cursor !== sub.head &&
              sub.sent.length < developerEventLimits.window &&
              sub.bytes < developerEventLimits.windowBytes
            )
              options.wake?.();
          }
        }
      } catch {
        options.close("Event access expired, revoked or unavailable");
      }
    });
  };
  return {
    command,
    pump,
    diagnostics: () => ({
      subscriptions: subscriptions.size,
      unacknowledgedEvents: [...subscriptions.values()].reduce(
        (count, sub) => count + sub.sent.length,
        0,
      ),
      unacknowledgedBytes: [...subscriptions.values()].reduce(
        (count, sub) => count + sub.bytes,
        0,
      ),
    }),
    get active() {
      return subscriptions.size > 0;
    },
    close: () => {
      closed = true;
      clearTimeout(refill);
      for (const id of subscriptions.keys()) remove(id);
    },
  };
}
