import { useLayoutEffect, useRef, type RefObject } from "react";

type ChatRowBounds = { top: number; bottom: number };

/** Keep a surviving visible row in place as history grows, wraps, or is trimmed. */
export class ChatHistoryAnchor {
  private rows = new Map<string, ChatRowBounds>();
  private scrollTop = 0;

  capture(rows: Map<string, ChatRowBounds>, scrollTop: number) {
    this.rows = rows;
    this.scrollTop = scrollTop;
  }

  restore(next: Map<string, ChatRowBounds>, fallbackTop: number) {
    for (const [id, previous] of this.rows) {
      const current = next.get(id);
      if (previous.bottom > this.scrollTop && current)
        return Math.max(0, this.scrollTop + current.top - previous.top);
    }
    return fallbackTop;
  }
}

/** One shared offset keeps every message moving together through interrupted updates. */
export class ChatTrackMotion {
  offset = 0;
  private velocity = 0;
  private recoveryMs = 0;
  private positions = new Map<string, number>();

  update(
    next: Map<string, number>,
    smooth: boolean,
    direction: "top" | "bottom" = "bottom",
  ) {
    // Use a surviving row as the anchor, including when the oldest rows are trimmed.
    const anchor = [...next.keys()]
      .reverse()
      .find((key) => this.positions.has(key));
    if (smooth && anchor !== undefined)
      this.offset += this.positions.get(anchor)! - next.get(anchor)!;
    else this.offset = 0;
    // Clamp reflow compensation to the entrance direction.
    this.offset =
      direction === "bottom"
        ? Math.max(0, this.offset)
        : Math.min(0, this.offset);
    if (!this.offset) {
      this.velocity = 0;
      this.recoveryMs = 0;
    }
    this.positions = next;
    return this.offset;
  }

  advance(elapsedMs: number, durationMs: number) {
    // Resume stalled motion with one frame of spring travel.
    const stalled = elapsedMs > 50;
    const elapsed = stalled ? 1000 / 60 : Math.max(0, elapsedMs);
    // Temporarily lower spring frequency while draining the backlog.
    if (stalled) this.recoveryMs = Math.min(elapsedMs, durationMs * 2);
    const frequency = 6 / (durationMs + this.recoveryMs);
    this.recoveryMs = Math.max(0, this.recoveryMs - elapsed);
    const decay = Math.exp(-frequency * elapsed);
    const previous = this.offset;
    const impulse = this.velocity + frequency * previous;
    this.offset = (previous + impulse * elapsed) * decay;
    this.velocity = (this.velocity - frequency * impulse * elapsed) * decay;
    // Stop at the resting edge on overshoot.
    if (
      previous * this.offset <= 0 ||
      (Math.abs(this.offset) < 0.1 && Math.abs(this.velocity) < 0.01)
    ) {
      this.offset = 0;
      this.velocity = 0;
      this.recoveryMs = 0;
    }
    return this.offset;
  }
}

/** Shared by overlay chat and Live Control feeds; resizing and bursts move one track. */
export function useChatScrollMotion({
  viewport,
  track,
  messageIds,
  resetKey,
  following = true,
  direction = "bottom",
  scrollable = false,
  smooth = true,
  durationMs = 150,
  rowAttribute = "data-chat-message",
}: {
  viewport: RefObject<HTMLDivElement | null>;
  track: RefObject<HTMLDivElement | null>;
  messageIds: string;
  resetKey: string;
  following?: boolean;
  direction?: "top" | "bottom";
  scrollable?: boolean;
  smooth?: boolean;
  durationMs?: number;
  rowAttribute?: "data-chat-message" | "data-activity-event";
}) {
  const motion = useRef(new ChatTrackMotion());
  const measure = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const frame = viewport.current,
      content = track.current;
    if (!frame || !content) return;
    motion.current.offset = 0;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let request = 0,
      lastFrame = 0;
    const anchor = new ChatHistoryAnchor();
    const bounds = () => {
      const frameTop = frame.getBoundingClientRect().top;
      return new Map(
        [...content.querySelectorAll<HTMLElement>(`[${rowAttribute}]`)].map(
          (row) => {
            const top =
              row.getBoundingClientRect().top -
              frameTop +
              frame.scrollTop -
              motion.current.offset;
            return [
              row.getAttribute(rowAttribute)!,
              { top, bottom: top + row.offsetHeight },
            ];
          },
        ),
      );
    };
    const capture = () => anchor.capture(bounds(), frame.scrollTop);
    if (scrollable && !following) capture();
    const paint = () => {
      content.style.transform = motion.current.offset
        ? `translateY(${motion.current.offset}px)`
        : "";
    };
    const tick = (time: number) => {
      request = 0;
      motion.current.advance(time - lastFrame, durationMs);
      lastFrame = time;
      paint();
      if (motion.current.offset) request = requestAnimationFrame(tick);
    };
    const observedRows = new Set<HTMLElement>();
    const observer = new ResizeObserver(() => update());
    const update = (animate = smooth && following && !reduced.matches) => {
      const rows = new Set(
        content.querySelectorAll<HTMLElement>(`[${rowAttribute}]`),
      );
      // A bottom-aligned track can keep its minimum height while an emote or
      // wrapping changes individual rows. Observe those changes before paint too.
      for (const row of observedRows) {
        if (!rows.has(row)) {
          observer.unobserve(row);
          observedRows.delete(row);
        }
      }
      for (const row of rows) {
        if (!observedRows.has(row)) {
          observer.observe(row, { box: "border-box" });
          observedRows.add(row);
        }
      }
      if (scrollable && following) frame.scrollTop = frame.scrollHeight;
      else if (scrollable) {
        frame.scrollTop = anchor.restore(bounds(), frame.scrollTop);
        capture();
      }
      const next = new Map(
        [...rows].map((row) => [
          row.getAttribute(rowAttribute)!,
          row.offsetTop +
            content.offsetTop -
            (scrollable ? frame.scrollTop : 0),
        ]),
      );
      motion.current.update(next, animate, direction);
      paint();
      if (motion.current.offset && !request) {
        lastFrame = performance.now();
        request = requestAnimationFrame(tick);
      }
    };
    measure.current = update;
    update(false);
    observer.observe(content);
    observer.observe(frame);
    // User scrolling establishes a new reading position, independent of incoming rows.
    if (scrollable && !following)
      frame.addEventListener("scroll", capture, { passive: true });
    const preferenceChanged = () => update(false);
    reduced.addEventListener("change", preferenceChanged);
    return () => {
      cancelAnimationFrame(request);
      observer.disconnect();
      frame.removeEventListener("scroll", capture);
      reduced.removeEventListener("change", preferenceChanged);
      measure.current = () => {};
      content.style.transform = "";
    };
  }, [
    viewport,
    track,
    following,
    direction,
    scrollable,
    smooth,
    durationMs,
    resetKey,
    rowAttribute,
  ]);
  useLayoutEffect(() => {
    measure.current();
  }, [messageIds]);
}
