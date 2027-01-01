import { remainingMs, type TimerClock } from "@stream3/contracts";
import { useCallback, useSyncExternalStore } from "react";

// One second-resolution wall clock for active consumers; the last unsubscribe stops it.
let now = Date.now();
let timer: ReturnType<typeof setInterval> | undefined;
const clocks = new Set<() => void>();
const subscribeClock = (listener: () => void) => {
  clocks.add(listener);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      for (const listener of clocks) listener();
    }, 1000);
  }
  return () => {
    clocks.delete(listener);
    if (!clocks.size) {
      clearInterval(timer);
      timer = undefined;
    }
  };
};
const idleClock = () => () => {};
export function useClock(expires: boolean) {
  return useSyncExternalStore(
    expires ? subscribeClock : idleClock,
    () => (expires ? now : 0),
    () => 0,
  );
}

// One absolute deadline per published timer. Expiry needs no command or new
// packet from Live. Unsubscribe on the final tick even if the output stays open.
export function useCountdown(clock?: TimerClock) {
  const end = clock?.status === "running" ? clock.endsAt : undefined;
  const subscribe = useCallback(
    (notify: () => void) => {
      if (end === undefined) return idleClock();
      const stop = subscribeClock(() => {
        if (now >= end) stop();
        notify();
      });
      if (now >= end) stop();
      return stop;
    },
    [end],
  );
  const read = () => (clock ? remainingMs(clock, now) : 0);
  return useSyncExternalStore(subscribe, read, read);
}
