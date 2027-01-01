import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import * as Schema from "effect/Schema";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import {
  decodeOutput,
  type ApiInput,
  type ApiOutput,
  type ApiPath,
  type AccountConnection,
  type AccountProvider,
  type AccountDestination,
  type YoutubeBroadcastTarget,
} from "@stream3/contracts";
import { external, failure, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  controlAdmission,
  controlPeer,
  type ControlPeer,
} from "./control-peer.ts";
import { descriptorPath, processExists, readDescriptor } from "./descriptor.ts";
import { startupDescriptor } from "../startup-descriptor.ts";
import {
  controlLimits,
  broadcastProtocol,
  ProjectionSchema,
  PrepareSchema,
  releaseBroadcast,
  type BroadcastConfiguration,
  type BroadcastStop,
  type BroadcastProjection,
  type BroadcastDescriptor,
} from "./control-protocol.ts";
import { forkLiveConsumer } from "../activation.ts";
import type { BroadcastCredentials } from "../accounts/broadcast.ts";

export type BroadcastLifetime = "parent" | "independent";

type Options = {
  directory: string;
  hostId: string;
  lifetime?: BroadcastLifetime;
  connection: () => BroadcastConfiguration["obs"];
  ensureProduction?: () => Promise<void>;
  accounts?: {
    snapshot: () => AccountConnection[];
    setYoutubeBroadcast?: (
      target: YoutubeBroadcastTarget | null,
    ) => Promise<void>;
    prepareBroadcast?: (
      destination: AccountDestination,
      signal: AbortSignal,
    ) => Promise<BroadcastCredentials>;
  };
  accountsReady: (provider: AccountProvider) => boolean;
  changed: () => void;
  observeDelivery?: (
    state: BroadcastProjection["state"],
    recovery: boolean,
  ) => void;
  /** Alternate executable composition root for process integration fixtures. */
  entry: URL;
};
function launch(options: Options) {
  const detached = options.lifetime === "independent";
  const output = process.env.STREAM3_DEV_SESSION === "1" ? "inherit" : "ignore";
  const entry = options.entry;
  const start = Effect.try({
    try: () => {
      const child = spawn(
        process.execPath,
        [
          ...(entry.pathname.endsWith(".ts")
            ? ["--import", import.meta.resolve("tsx")]
            : []),
          fileURLToPath(entry),
          "--broadcast-worker",
          options.directory,
          options.hostId,
        ],
        {
          detached,
          stdio: detached ? "ignore" : ["ignore", output, output, "ipc"],
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        },
      );
      child.on("error", () => {});
      child.unref();
      child.channel?.unref();
      return child;
    },
    catch: failure,
  });
  if (detached) return start;

  // Bind only the child we spawned. Discovery can also adopt an existing show.
  return Effect.acquireRelease(start, (child) =>
    Effect.promise(async () => {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null)
        return;
      const exited = new Promise<void>((resolve) =>
        child.once("exit", () => resolve()),
      );
      if (child.connected) child.disconnect();
      const timer = setTimeout(() => child.kill("SIGKILL"), 3000);
      try {
        await exited;
      } finally {
        clearTimeout(timer);
      }
    }),
  );
}

const discover = (options: Options) =>
  Effect.gen(function* () {
    const previous = yield* external(() => readDescriptor(options.directory));
    const running = previous && processExists(previous.pid);
    if (running && previous.port)
      return { descriptor: previous, spawned: false };
    const child = running ? undefined : yield* launch(options);
    return yield* external(async (signal) => {
      using hint = startupDescriptor(descriptorPath(options.directory));
      for (let attempt = 0; attempt < 100; attempt++) {
        signal.throwIfAborted();
        // A descriptor is updated in place only during startup; tolerate that short write.
        const current = await readDescriptor(options.directory).catch(
          () => null,
        );
        if (current?.port && processExists(current.pid))
          return { descriptor: current, spawned: current.pid === child?.pid };
        if (child && (child.exitCode !== null || child.signalCode !== null))
          break;
        if (await hint.wait(100, signal)) attempt--;
      }
      throw new RequestError("Broadcast process did not become ready", 503);
    });
  });
async function connect(
  descriptor: BroadcastDescriptor,
  options: Options,
  signal: AbortSignal,
  admission: ReturnType<typeof controlAdmission>,
) {
  if (descriptor.protocol !== broadcastProtocol)
    throw new RequestError(
      "End the broadcast with the previous stream3 version before upgrading its worker",
      409,
    );
  if (descriptor.hostId !== options.hostId)
    throw new RequestError("Broadcast process belongs to another studio", 409);
  const socket = new WebSocket(`ws://127.0.0.1:${descriptor.port}/control`, {
    headers: { Authorization: `Bearer ${descriptor.token}` },
    maxPayload: controlLimits.frameBytes,
    handshakeTimeout: 3000,
  });
  socket.on("error", () => {});
  await new Promise<void>((resolve, reject) => {
    const abort = () => {
      socket.terminate();
      reject(new RequestError("Broadcast connection cancelled", 503));
    };
    const cleanup = () => signal.removeEventListener("abort", abort);
    signal.addEventListener("abort", abort, { once: true });
    socket.once("open", () => {
      cleanup();
      resolve();
    });
    socket.once("error", () => {
      cleanup();
      reject(
        new RequestError(
          "Broadcast control is unavailable or already attached to another host",
          503,
        ),
      );
    });
  });
  return {
    socket,
    peer: controlPeer(
      socket,
      async (method, payload, requestSignal) => {
        if (method !== "prepare" || !options.accounts?.prepareBroadcast)
          throw new RequestError(
            "Platform broadcast preparation is unavailable",
            503,
          );
        const destination = Schema.decodeUnknownSync(PrepareSchema)(payload);
        if (!options.accountsReady(destination.provider))
          throw new RequestError("Platform connection is still restoring", 503);
        return options.accounts.prepareBroadcast(destination, requestSignal);
      },
      admission,
    ),
  };
}

/** Host-side projection and command adapter. This resource may reconnect to its
 * existing worker, but never restarts or replays broadcast execution after loss. */
export function makeBroadcastClient(options: Options) {
  return Effect.gen(function* () {
    const admission = controlAdmission();
    let projection: BroadcastProjection;
    let peer: ControlPeer | undefined;
    let socket: WebSocket | undefined;
    const { descriptor, spawned } = yield* discover(options);
    let phase: "open" | "acknowledged" | "closed" = "open";
    let connectionError = false;
    let configured = "";
    const update = async (value: unknown) => {
      const next = Schema.decodeUnknownSync(ProjectionSchema)(value);
      if (options.accountsReady("youtube"))
        await options.accounts?.setYoutubeBroadcast?.(next.youtube);
      if (
        !projection ||
        JSON.stringify(projection) !== JSON.stringify(next) ||
        connectionError
      ) {
        projection = next;
        connectionError = false;
        options.observeDelivery?.(next.state, next.recovery);
        options.changed();
      }
    };
    const attach = async (signal: AbortSignal) => {
      const connection = await connect(descriptor, options, signal, admission);
      peer = connection.peer;
      socket = connection.socket;
      configured = "";
      socket.on("close", () => {
        if (socket === connection.socket) {
          peer = undefined;
          connectionError = true;
          options.changed();
        }
      });
      await update(await peer.request("snapshot", null, signal));
    };
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        phase = "closed";
        peer?.close();
      }),
    );
    yield* external(attach);
    // Credentials can become ready during attachment. Read the current engine
    // after the previous configuration settles, even on explicit shutdown.
    const synchronization = yield* Semaphore.make(1);
    const configure = external(async (signal) => {
      if (phase !== "open")
        throw new RequestError("Broadcast control is closing", 503);
      if (!peer) {
        if (!processExists(descriptor.pid))
          throw new RequestError(
            "Broadcast process exited. Restart the host and inspect recovery before going live.",
            503,
          );
        await attach(signal);
      }
      const owner = peer;
      if (!owner)
        throw new RequestError("Broadcast synchronization unavailable", 503);
      const input: BroadcastConfiguration = {
        obs: options.connection(),
        accounts:
          options.accounts
            ?.snapshot()
            .filter(({ provider }) => options.accountsReady(provider)) ?? [],
      };
      const serialized = JSON.stringify(input);
      if (serialized === configured) return false;
      // A lost reply leaves the applied settings unknown.
      configured = "";
      const value = await owner.request("configure", input, signal);
      configured = serialized;
      await update(value);
      return true;
    });
    const synchronize = synchronization.withPermit(configure);
    // Once restoration is confirmed, retry only the ownership check.
    // The worker releases its descriptor after closing sockets and storage.
    const waitForRelease = Effect.gen(function* () {
      for (let attempt = 0; attempt < 200; attempt++) {
        const current = yield* external(() =>
          readDescriptor(options.directory),
        );
        if (
          !current ||
          current.token !== descriptor.token ||
          !processExists(current.pid)
        ) {
          phase = "closed";
          return;
        }
        yield* Effect.sleep("50 millis");
      }
      return yield* Effect.fail(
        new RequestError(
          "Broadcast shutdown was acknowledged but ownership has not been released",
          503,
        ),
      );
    }).pipe(Effect.interruptible);
    const stop = (request: BroadcastStop): Workflow<void> =>
      Effect.gen(function* () {
        if (phase === "closed") return;
        if (phase === "open") {
          if (request.intent !== "release")
            yield* Effect.interruptible(synchronize);
          const owner = peer;
          if (!owner)
            return yield* Effect.fail(
              new RequestError(
                "Broadcast control is unavailable. The session may still be live.",
                503,
              ),
            );
          yield* external(async (signal) => {
            await owner.request("stop", request, signal);
            phase = "acknowledged";
            owner.close();
          });
        }
        yield* waitForRelease;
      });
    // Before activation the new worker has one control peer and has only
    // served a snapshot. Never stop an adopted worker or a recovery session.
    let provisional = spawned && options.lifetime === "independent";
    if (provisional) {
      yield* Effect.addFinalizer(() =>
        provisional &&
        phase === "open" &&
        peer &&
        !configured &&
        !connectionError &&
        !projection.recovery &&
        projection.state.session.state === "idle"
          ? stop(releaseBroadcast).pipe(
              Effect.catch((error) =>
                Effect.logWarning(
                  "Could not retire idle Broadcast after failed startup",
                  error,
                ),
              ),
            )
          : Effect.void,
      );
    }
    const unavailable = Effect.sync(() => {
      if (!connectionError) {
        connectionError = true;
        options.changed();
      }
    });
    const readSnapshot = external(async (signal) => {
      if (!peer)
        throw new RequestError("Broadcast synchronization unavailable", 503);
      await update(await peer.request("snapshot", null, signal));
    }).pipe(Effect.catch(() => unavailable));
    // Local credentials may still be loading during adoption. Keep observing
    // the session even when a command would fail configuration. A foreground
    // synchronization already refreshes the projection, so skip a busy tick.
    const refresh = configure.pipe(
      Effect.catch(() => Effect.succeed(false)),
      synchronization.withPermitsIfAvailable(1),
      Effect.flatMap((updated) =>
        updated._tag === "Some" && !updated.value ? readSnapshot : Effect.void,
      ),
    );
    yield* Effect.gen(function* () {
      provisional = false;
      while (phase === "open") {
        yield* refresh;
        yield* Effect.sleep("500 millis");
      }
    }).pipe(forkLiveConsumer("Broadcast synchronization"));
    type Dispatch = "production" | "settings" | "stop";
    const request = (
      method: string,
      payload: unknown,
      mode: Dispatch,
    ): Workflow<unknown> =>
      Effect.gen(function* () {
        const owner = peer;
        if (!owner || phase !== "open")
          return yield* Effect.fail(
            new RequestError(
              "Broadcast control is unavailable. Reconnect before issuing commands.",
              503,
            ),
          );
        // Restoring settings and stopping a session must not start media.
        // A start or output inspection requires a verified engine endpoint
        // before synchronizing it to the independent worker.
        if (mode === "production" && options.ensureProduction)
          yield* external(options.ensureProduction);
        if (mode !== "stop") yield* synchronize;
        // A declined or uncertain mutation may still invalidate a review.
        // Refresh before the caller can submit the next action from stale state.
        const result = yield* external((signal) =>
          owner.request(method, payload, signal),
        ).pipe(Effect.tapError(() => readSnapshot));
        // A failed projection read cannot undo an acknowledgement or invite a retry.
        yield* readSnapshot;
        return result;
      });
    const invoke = <P extends ApiPath>(
      path: P,
      input: ApiInput<P>,
      mode: Dispatch,
    ): Workflow<ApiOutput<P>> =>
      request("invoke", { path, input }, mode).pipe(
        Effect.map((value) => decodeOutput(path, value)),
      );
    return {
      get processLost() {
        return !processExists(descriptor.pid);
      },
      get recovery() {
        return projection.recovery || connectionError;
      },
      snapshot: () =>
        connectionError
          ? {
              ...projection.state,
              session: {
                state: "failed" as const,
                message: processExists(descriptor.pid)
                  ? "Broadcast control is unavailable. Outputs may still be live. Reconnect to inspect the session."
                  : "The broadcast process exited. Restart the host to inspect recovery; outputs will not restart automatically.",
              },
            }
          : projection.state,
      streaming: (active: boolean) =>
        request("streaming", active, active ? "production" : "stop").pipe(
          Effect.asVoid,
        ),
      stop,
      handlers: {
        "/api/multistream/setup": () =>
          invoke("/api/multistream/setup", {}, "production"),
        "/api/multistream/output": () =>
          invoke("/api/multistream/output", {}, "production"),
        "/api/multistream/configure-output": (
          input: ApiInput<"/api/multistream/configure-output">,
        ) => invoke("/api/multistream/configure-output", input, "production"),
        "/api/multistream/layout": (
          input: ApiInput<"/api/multistream/layout">,
        ) => invoke("/api/multistream/layout", input, "settings"),
        "/api/multistream/save": (input: ApiInput<"/api/multistream/save">) =>
          invoke("/api/multistream/save", input, "settings"),
        "/api/multistream/remove": (
          input: ApiInput<"/api/multistream/remove">,
        ) => invoke("/api/multistream/remove", input, "settings"),
        "/api/multistream/command": (
          input: ApiInput<"/api/multistream/command">,
        ) =>
          invoke(
            "/api/multistream/command",
            input,
            input.action === "stop" ||
              (input.action === "destination" && !input.active)
              ? "stop"
              : "production",
          ),
      },
    };
  });
}
