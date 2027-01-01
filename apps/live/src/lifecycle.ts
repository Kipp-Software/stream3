import { once } from "node:events";
import type { IncomingMessage, Server } from "node:http";
import * as Effect from "effect/Effect";
import { RequestError } from "@stream3/workflows/errors";
import type { LiveStopRequest } from "@stream3/live/installation";

type Ready = {
  kind: "ready";
  stopBroadcast: (request: LiveStopRequest) => Promise<void>;
};
type Phase =
  | { kind: "starting" }
  | Ready
  | {
      kind: "stopping" | "stopped";
      intent: LiveStopRequest["intent"];
      done: Promise<void>;
    }
  | { kind: "closing"; done: Promise<void> };

/** Fence admission synchronously and share one retirement decision and one release. */
export function liveLifecycle(release: () => Promise<void>) {
  let phase: Phase = { kind: "starting" };
  const ready = (stopBroadcast: Ready["stopBroadcast"]) => {
    if (phase.kind !== "starting") throw new Error("Live already started");
    phase = { kind: "ready", stopBroadcast };
  };
  const stop = (request: LiveStopRequest): Promise<void> => {
    if (phase.kind === "starting")
      return Promise.reject(new RequestError("Live is still starting", 503));
    const { intent } = request;
    if (phase.kind !== "ready") {
      if (
        (phase.kind === "stopping" || phase.kind === "stopped") &&
        phase.intent === intent
      )
        return phase.done;
      return Promise.reject(
        new RequestError("Live is already shutting down", 503),
      );
    }
    const running = phase;
    const done = Promise.resolve()
      .then(() => running.stopBroadcast(request))
      .then(
        () => {
          phase = { kind: "stopped", intent, done };
        },
        (error) => {
          // Keep control available after an idle refusal or an unconfirmed stop.
          phase = running;
          throw error;
        },
      );
    phase = { kind: "stopping", intent, done };
    return done;
  };
  const close = (): Promise<void> => {
    if (phase.kind === "closing") return phase.done;
    if (phase.kind === "stopping") return phase.done.then(close);
    const done = Promise.resolve().then(release);
    phase = { kind: "closing", done };
    return done;
  };
  // A refused idle retirement reopens admission. Never wait for close,
  // which needs the automation workers themselves to exit.
  const dispatchReady = Effect.gen(function* () {
    while (phase.kind === "stopping" && phase.intent === "maintenance") {
      const { done } = phase;
      yield* Effect.interruptible(Effect.promise(() => done.catch(() => {})));
    }
    return phase.kind === "ready";
  });
  return {
    ready,
    dispatchReady,
    stop,
    close,
    closing: () => phase.kind === "closing",
    maintenance: () => phase.kind !== "ready",
  };
}

/** Release the listening socket even if a subsequent startup step fails. */
export const bindLiveServer = Effect.fn(function* (
  server: Server,
  port: number,
) {
  const receiving = new Set<IncomingMessage>();
  const track = (request: IncomingMessage) => {
    receiving.add(request);
    request.once("close", () => receiving.delete(request));
  };
  yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: async (signal) => {
        server.listen({ port, host: "127.0.0.1", signal });
        await once(server, "listening", { signal });
        server.on("request", track);
      },
      catch: (error) => error,
    }),
    () =>
      Effect.promise(async () => {
        // A stalled upload can outlive desktop shutdown. Allow a final response
        // to a late body without cutting short a fully received command.
        const grace = setTimeout(() => {
          for (const request of receiving)
            if (!request.complete) request.destroy();
        }, 1000);
        try {
          await server[Symbol.asyncDispose]();
        } finally {
          clearTimeout(grace);
          server.off("request", track);
        }
      }),
    { interruptible: true },
  );
  const address = server.address();
  if (!address || typeof address === "string")
    return yield* Effect.fail(new Error("Live HTTP address unavailable"));
  return address.port;
});
