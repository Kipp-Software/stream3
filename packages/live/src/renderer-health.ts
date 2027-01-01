import {
  rendererHealthLimits as limits,
  type RendererReport,
  type AlertPresentation,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

/** Ephemeral observations only; this owner cannot mutate delivery or publication. */
export function rendererHealth(changed: () => void, now = Date.now) {
  type BrowserReader = { overlayId: string; generation: number; at: number };
  const browsers = new WeakMap<object, BrowserReader>();
  const reports = new Map<
    object,
    {
      report: RendererReport;
      at: number;
      browser?: BrowserReader;
    }
  >();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expire = () => {
    let expired = false;
    const time = now();
    for (const [owner, value] of reports)
      if (time - value.at >= limits.staleMs) {
        reports.delete(owner);
        expired = true;
      }
    return expired;
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!reports.size) return;
    const deadline = Math.min(
      ...[...reports.values()].map((value) => value.at + limits.staleMs),
    );
    timer = setTimeout(
      () => {
        const expired = expire();
        schedule();
        if (expired) changed();
      },
      Math.max(0, deadline - now()),
    );
    timer.unref();
  };
  return {
    [Symbol.dispose]() {
      clearTimeout(timer);
      reports.clear();
    },
    report(owner: object, report: RendererReport) {
      const expired = expire();
      try {
        const previous = reports.get(owner);
        const time = now();
        if (previous && time - previous.at < 1000)
          throw new RequestError(
            "Renderer health reporting too frequently",
            429,
          );
        if (!previous && reports.size >= limits.observers)
          throw new RequestError("Renderer health capacity reached", 429);
        reports.set(owner, { report, at: time, browser: browsers.get(owner) });
        if (
          !expired &&
          (!previous ||
            JSON.stringify(previous.report) !== JSON.stringify(report))
        )
          changed();
      } finally {
        schedule();
        if (expired) changed();
      }
    },
    // Only an authenticated browser sync followed by a heartbeat on the
    // same socket confirms a reader. A new publication needs a fresh pair.
    browserSync(owner: object, overlayId: string, generation: number) {
      const prior = browsers.get(owner);
      const at = now();
      if (
        prior?.overlayId === overlayId &&
        prior.generation === generation &&
        at - prior.at < limits.staleMs
      ) {
        prior.at = at;
        return prior;
      }
      const reader = { overlayId, generation, at };
      browsers.set(owner, reader);
      return reader;
    },
    browserReaders(overlayId: string, generation: number) {
      const time = now();
      return [...reports].flatMap(([owner, { report, at, browser }]) =>
        browser &&
        browser === browsers.get(owner) &&
        report.overlayId === overlayId &&
        browser.overlayId === overlayId &&
        browser.generation === generation &&
        time - at < limits.staleMs &&
        time - browser.at < limits.staleMs
          ? [browser]
          : [],
      );
    },
    remove: (owner: object) => {
      browsers.delete(owner);
      if (reports.delete(owner)) {
        schedule();
        changed();
      }
    },
    snapshot(overlayId: string, active: readonly AlertPresentation[]) {
      const current = [...reports.values()].filter(
        ({ report }) => report.overlayId === overlayId,
      );
      const key = (item: { id: string; startedAt: number }) =>
        JSON.stringify([item.id, item.startedAt]);
      const presented = new Set<string>(),
        failed = new Set<string>();
      for (const { report } of current)
        for (const value of report.observations) {
          if (value.status === "failed") failed.add(key(value));
          else if (value.status === "presented" || value.status === "completed")
            presented.add(key(value));
        }
      return {
        observers: current.length,
        failed: active.filter((item) => failed.has(key(item))).length,
        unobserved: active.filter((item) => !presented.has(key(item))).length,
      };
    },
  };
}
export type RendererHealth = ReturnType<typeof rendererHealth>;
