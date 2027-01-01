import type { developerSubscriptions } from "./subscriptions.ts";

type Session = ReturnType<typeof developerSubscriptions>;

/** One ready entry and at most one in-flight turn per socket. A turn reads
 * one bounded page per subscription. Requeued work joins the tail so a
 * backlog on one socket never delays a sparse reader behind the whole replay.
 */
export function developerDelivery() {
  const ready = new Map<Session, string | undefined>();
  const running = new Set<Session>();
  const limit = 4;
  let scheduled: NodeJS.Immediate | undefined;
  let closed = false;

  function schedule() {
    if (!closed && !scheduled && ready.size && running.size < limit)
      scheduled = setImmediate(drain);
  }

  function drain() {
    scheduled = undefined;
    for (const [session, head] of ready) {
      if (running.size === limit) break;
      if (running.has(session)) continue;
      ready.delete(session);
      if (!session.active) continue;
      running.add(session);
      // Each session translates delivery failures into a close. Never wait
      // for a different socket's read before releasing this worker slot.
      void session.pump(head).finally(() => {
        running.delete(session);
        schedule();
      });
    }
  }

  return {
    wake(session: Session, head?: string) {
      if (closed || !session.active) return;
      ready.set(session, head ?? ready.get(session));
      schedule();
    },
    remove(session: Session) {
      ready.delete(session);
      session.close();
    },
    close() {
      closed = true;
      if (scheduled) clearImmediate(scheduled);
      ready.clear();
    },
  };
}
