import { installationLease } from "@stream3/live/installation-lease";
import {
  initializeBroadcastStorage,
  broadcastDatabasePath,
} from "@stream3/live/broadcast/storage";
import { interruptCommands } from "@stream3/live/command-journal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import { createServer } from "node:http";
import { open, unlink } from "node:fs/promises";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import { type AccountConnection } from "@stream3/contracts";
import { external, failure } from "@stream3/workflows";
import { DatabaseConnection, databaseLayer } from "@stream3/workflows/database";
import { makeBroadcastRepository } from "./repository.ts";
import { createMultistream, type MultistreamOptions } from "./service.ts";
import { ObsController } from "@stream3/live/obs/controller";
import { effectApiRouter } from "@stream3/live/api-router";
import { RequestError } from "@stream3/workflows/errors";
import {
  controlAdmission,
  controlPeer,
  type ControlPeer,
} from "@stream3/live/broadcast/control-peer";
import {
  broadcastProtocol,
  ConfigureSchema,
  CredentialsSchema,
  BroadcastStopSchema,
  releaseBroadcast,
  InvokeSchema,
  controlLimits,
  type BroadcastStop,
  type BroadcastDescriptor,
} from "@stream3/live/broadcast/control-protocol";

import {
  descriptorPath,
  processExists,
  readDescriptor,
} from "@stream3/live/broadcast/descriptor";

async function claim(directory: string, hostId: string) {
  const file = descriptorPath(directory);
  const previous = await readDescriptor(directory);
  if (previous) {
    if (processExists(previous.pid))
      throw new Error("Broadcast process is already running");
    await unlink(file);
  }
  const descriptor: BroadcastDescriptor = {
    protocol: broadcastProtocol,
    pid: process.pid,
    hostId,
    port: 0,
    token: randomBytes(32).toString("hex"),
  };
  // Exclusive creation arbitrates concurrent launchers. No process ever kills another owner.
  const handle = await open(file, "wx", 0o600);
  try {
    await handle.writeFile(JSON.stringify(descriptor));
  } catch (error) {
    // Exclusive creation and the SQL writer fence still belong to this claim.
    await handle.close();
    await unlink(file);
    throw error;
  }
  const release = async () => {
    await handle.close();
    if ((await readDescriptor(directory))?.token === descriptor.token)
      await unlink(file);
  };
  return {
    descriptor,
    release,
    ready: async (port: number) => {
      const value = JSON.stringify({ ...descriptor, port });
      await handle.write(value, 0, "utf8");
      await handle.truncate(Buffer.byteLength(value));
      await handle.sync();
    },
  };
}

const makeExecutor = Effect.fn(function* (
  directory: string,
  hostId: string,
  options: MultistreamOptions,
  ownerScope: Scope.Scope,
) {
  const orm = yield* DatabaseConnection;
  // Acquire under the SQL writer fence, but retain the descriptor beyond the
  // database lifetime. Even a failed commit must release this process's claim.
  const ownership = yield* orm.transaction(() =>
    Effect.acquireRelease(
      external(() => claim(directory, hostId)),
      (owner) => Effect.promise(owner.release),
    ).pipe(Scope.provide(ownerScope)),
  );
  yield* initializeBroadcastStorage(orm, directory, hostId);
  const repository = yield* makeBroadcastRepository(orm);
  yield* interruptCommands(orm, "broadcast");

  const obs = yield* Effect.acquireRelease(
    Effect.sync(ObsController.forBroadcast),
    (controller) => Effect.promise(() => controller.close()),
  );
  const controller = yield* createMultistream(
    { hostId, directory, orm, broadcast: repository },
    obs,
    () => {},
    options,
  );
  const server = yield* Effect.acquireRelease(
    Effect.sync(() =>
      createServer((_request, response) => {
        response.writeHead(404).end();
      }),
    ),
    (server) =>
      Effect.promise(
        () => new Promise<void>((resolve) => server.close(() => resolve())),
      ),
  );
  const sockets = yield* Effect.acquireRelease(
    Effect.sync(
      () =>
        new WebSocketServer({
          noServer: true,
          maxPayload: controlLimits.frameBytes,
        }),
    ),
    (sockets) =>
      Effect.promise(
        () =>
          new Promise<void>((resolve) => {
            for (const client of sockets.clients) client.terminate();
            sockets.close(() => resolve());
          }),
      ),
  );
  return { ownership, repository, controller, server, sockets };
});

const BroadcastExecutor = Context.Service<
  Effect.Success<ReturnType<typeof makeExecutor>>
>("stream3/BroadcastExecutor");

function executorLayer(
  directory: string,
  hostId: string,
  options: MultistreamOptions,
) {
  // Maintenance must exclude even opening broadcast.sqlite. The outer scope
  // releases the descriptor and then the installation lease after SQL closes.
  return Layer.unwrap(
    Effect.gen(function* () {
      yield* Effect.acquireRelease(
        Effect.try({
          try: () => installationLease(directory, "owner"),
          catch: failure,
        }),
        (lease) => Effect.sync(() => lease[Symbol.dispose]()),
      );
      const ownerScope = yield* Effect.scope;
      return Layer.effect(
        BroadcastExecutor,
        makeExecutor(directory, hostId, options, ownerScope),
      ).pipe(
        Layer.provideMerge(
          databaseLayer(broadcastDatabasePath(directory), "100 millis"),
        ),
      );
    }),
  );
}

/** Detached process boundary. Owns the engine socket, native lease, relay and SQL
 * repository for the full broadcast lifetime, including loss of its editor host. */
export async function startBroadcastWorker(
  directory: string,
  hostId: string,
  options: MultistreamOptions = {},
) {
  const admission = controlAdmission();
  let peer: ControlPeer | undefined;
  let connected: WebSocket | undefined;
  const accounts = new Map<AccountConnection["provider"], AccountConnection>();
  const runtime = ManagedRuntime.make(
    executorLayer(directory, hostId, {
      ...options,
      accounts: options.accounts ?? {
        snapshot: () => [...accounts.values()],
        prepareBroadcast: async (destination, signal) => {
          if (!peer)
            throw new RequestError(
              "Reconnect Live before starting a platform broadcast.",
              503,
            );
          return Schema.decodeUnknownSync(CredentialsSchema)(
            await peer.request("prepare", destination, signal),
          );
        },
      },
    }),
  );
  const run = <A, E>(effect: Effect.Effect<A, E>, signal?: AbortSignal) =>
    runtime.runPromise(effect, { signal });
  try {
    const { ownership, repository, controller, server, sockets } =
      await runtime.runPromise(BroadcastExecutor);
    const router = effectApiRouter(controller.handlers);
    let closing: Promise<void> | undefined;
    let configuring: Promise<void> | undefined;
    const close = (
      request: BroadcastStop,
      acknowledge?: (value: unknown) => Promise<void>,
    ) =>
      (closing ??= (async () => {
        // A failed stop still needs the original engine and relay owners for recovery.
        try {
          // Once admitted, finish restoration even if the client disconnects.
          await configuring;
          await run(controller.stop(request));
        } catch (error) {
          closing = undefined;
          throw error;
        }
        if (acknowledge)
          await run(
            Effect.tryPromise(() => acknowledge({ ok: true })).pipe(
              Effect.timeout("2 seconds"),
              Effect.catch((error) =>
                Effect.logWarning(
                  "Broadcast stopped but acknowledgement could not be confirmed",
                  error,
                ),
              ),
            ),
          );
        try {
          await runtime.dispose();
        } catch (error) {
          // The control socket may already be closed. Surface failed disposal
          // to the process supervisor as well as any local close caller.
          process.emitWarning(
            new Error("Broadcast worker cleanup failed", { cause: error }),
          );
          throw error;
        }
      })());
    const projection = () => ({
      state: controller.snapshot(),
      youtube: controller.youtube,
      recovery: repository.state.recovery,
    });
    server.on("upgrade", (request, socket, head) => {
      const provided = Buffer.from(request.headers.authorization ?? "");
      const expected = Buffer.from(`Bearer ${ownership.descriptor.token}`);
      if (
        closing ||
        request.headers.origin ||
        request.url !== "/control" ||
        provided.length !== expected.length ||
        !timingSafeEqual(provided, expected)
      ) {
        socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        return;
      }
      if (connected) {
        socket.end("HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n");
        return;
      }
      sockets.handleUpgrade(request, socket, head, (ws) => {
        connected = ws;
        peer = controlPeer(
          ws,
          async (method, payload, signal, acknowledge) => {
            if (closing)
              throw new RequestError(
                "Broadcast process is shutting down. Command was not admitted.",
                503,
              );
            switch (method) {
              case "snapshot":
                return projection();
              case "configure": {
                if (configuring)
                  throw new RequestError(
                    "Broadcast connection is being configured",
                    409,
                  );
                try {
                  const decoded = Schema.decodeUnknownOption(ConfigureSchema, {
                    onExcessProperty: "error",
                  })(payload);
                  if (decoded._tag === "None")
                    throw new RequestError(
                      "Invalid broadcast configuration",
                      400,
                    );
                  const input = decoded.value;
                  configuring = run(
                    controller.attach(input.obs.address, input.obs.password),
                  );
                  await configuring;
                  // Omitted providers are still restoring. A disconnected provider
                  // is sent explicitly, so adoption never clears another live slot.
                  for (const account of input.accounts)
                    accounts.set(account.provider, account);
                  return projection();
                } finally {
                  configuring = undefined;
                }
              }
              case "invoke": {
                const input = Schema.decodeUnknownSync(InvokeSchema)(payload);
                return await run(
                  router.request(input.path, input.input),
                  signal,
                );
              }
              case "streaming":
                return await run(
                  controller.streaming(
                    Schema.decodeUnknownSync(Schema.Boolean)(payload),
                  ),
                  signal,
                ).then(() => ({ ok: true }));
              case "stop": {
                const request = Schema.decodeUnknownOption(
                  BroadcastStopSchema,
                  { onExcessProperty: "error" },
                )(payload);
                if (request._tag === "None")
                  throw new RequestError("Invalid broadcast stop request", 400);
                return close(request.value, acknowledge);
              }
              default:
                throw new RequestError(
                  "Unknown broadcast control operation",
                  404,
                );
            }
          },
          admission,
        );
        ws.on("close", () => {
          if (connected === ws) {
            connected = undefined;
            peer = undefined;
          }
        });
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Broadcast control did not listen");
    await ownership.ready(address.port);
    return {
      close: () => close(releaseBroadcast),
      descriptor: { ...ownership.descriptor, port: address.port },
    };
  } catch (error) {
    await runtime.dispose();
    throw error;
  }
}
