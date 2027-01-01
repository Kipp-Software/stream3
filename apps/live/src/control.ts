import { remoteBroadcast, reviewedRemoteCommand } from "./remote-broadcast.ts";
import { LiveBroadcast } from "./broadcast.ts";
import { LiveViews } from "./views.ts";
import { EventResources } from "@stream3/live/event-resources";
import type { LiveStopRequest } from "@stream3/live/installation";
import { releaseBroadcast as releaseOwnedMedia } from "@stream3/live/broadcast/control-protocol";
import {
  authorizeHost,
  authorizeControlTransport,
  entitled,
} from "@stream3/live/remote/access";
import { automationControls } from "@stream3/live/automation/controls";
import { workflow, external } from "@stream3/workflows";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as Effect from "effect/Effect";
import { createHash } from "node:crypto";
import { RequestError } from "@stream3/workflows/errors";
import {
  AppVersion,
  DocumentFormatVersion,
  ProtocolVersion,
  decodeInput,
  decodeOutput,
  type ApiPath,
  api,
  isApiPath,
  type RemoteState,
} from "@stream3/contracts";
import type { LiveOptions, RunBoundary } from "./options.ts";
import { LiveDevices } from "./devices.ts";
import { LiveAutomation } from "./automations.ts";
import { LiveRemote } from "./remote.ts";

const makeLiveControl = Effect.fn(function* (
  options: Pick<LiveOptions, "hostId">,
  run: RunBoundary,
  maintenance: () => boolean,
) {
  const { orm, events } = yield* EventResources;
  const { remote, remoteOwner, relay } = yield* LiveRemote;
  const { obs, engine, ensureProduction } = yield* LiveDevices;
  const views = yield* LiveViews;
  const { remote: remoteSubscriptions } = views;
  const { broadcast } = yield* LiveBroadcast;
  const { automations, drainCommands, executeCommand } = yield* LiveAutomation;
  const controls = automationControls(
    { orm, isAdministrator: remoteOwner.isAdministrator },
    automations.invoke,
    (token) => authorizeHost(remoteOwner, token),
    automations.elgato.streamDeck,
  );

  // New attempts are fenced by the lifecycle. An admitted handshake owns
  // its lease until it settles, even if the HTTP caller has gone away.
  const stopBroadcast = ({ intent }: LiveStopRequest) =>
    drainCommands(
      Effect.suspend(() => {
        if (engine.connecting)
          return Effect.fail(
            new RequestError(
              "The production engine is starting. Wait for it to finish, then try again.",
              409,
            ),
          );
        return broadcast
          .stop({
            intent,
            expectedAddress: obs.connectionSettings().address,
          })
          .pipe(Effect.andThen(engine.retire));
      }),
    );
  const releaseBroadcast = drainCommands(broadcast.stop(releaseOwnedMedia));
  const descriptor = {
    protocolVersion: ProtocolVersion,
    documentVersion: DocumentFormatVersion,
    appVersion: AppVersion,
    hostId: options.hostId,
    capabilities: ["output-subscriptions", "remote-subscriptions"],
  };
  const phoneBroadcast = () =>
    remoteBroadcast(broadcast.snapshot(), obs.state, broadcast.recovery);
  const remoteSnapshot = (): RemoteState => {
    const licensed = entitled(remoteOwner);
    return {
      hostId: options.hostId,
      hostName: remoteOwner.state.hostName,
      broadcast: phoneBroadcast().status,
      obs: obs.state,
      activity: [...events.recent],
      remote: {
        enabled: remoteOwner.state.remoteEnabled,
        entitled: licensed,
        mode:
          process.env.STREAM3_DEMO_BILLING === "1"
            ? "test"
            : licensed
              ? "licensed"
              : "disabled",
        ...relay.status(),
      },
    };
  };
  const control = (
    path: ApiPath,
    input: unknown,
    token: string,
    viaRemote: boolean,
  ) =>
    workflow(
      Effect.gen(function* () {
        if (maintenance())
          return yield* Effect.fail(
            new RequestError("Live maintenance is in progress", 503),
          );
        if (path === "/api/pair")
          return yield* remote.accept(decodeInput(path, input));
        if (isApiPath(path) && api[path].owner === "device") {
          yield* authorizeControlTransport(remoteOwner, token, viaRemote);
          return yield* controls.request(path, input, token);
        }
        yield* authorizeHost(remoteOwner, token, viaRemote);
        if (path === "/api/host/descriptor") return descriptor;
        if (path === "/api/remote/state") {
          decodeInput(path, input);
          return remoteSnapshot();
        }
        if (path === "/api/remote/sync") {
          const request = decodeInput(path, input);
          const packet = yield* external((signal) =>
            remoteSubscriptions.poll(
              `${viaRemote ? "relay" : "local"}:${createHash("sha256").update(token).digest("hex")}`,
              async (signal) => {
                await run(authorizeHost(remoteOwner, token, viaRemote), {
                  signal,
                });
                return remoteSnapshot();
              },
              request.cursor,
              request.waitMs,
              signal,
            ),
          );
          yield* authorizeHost(remoteOwner, token, viaRemote);
          return packet;
        }
        if (path !== "/api/command")
          return yield* Effect.fail(
            new RequestError("Live control operation unavailable", 404),
          );
        const command = decodeInput(path, input);
        const receipt = yield* executeCommand(
          command,
          (command) =>
            workflow(
              Effect.gen(function* () {
                if (
                  command.type === "stream" &&
                  (!remoteOwner.isAdministrator(token) ||
                    command.expectedBroadcast !== undefined)
                ) {
                  const reviewed = reviewedRemoteCommand(
                    phoneBroadcast(),
                    command,
                  );
                  if (!reviewed)
                    return yield* Effect.fail(
                      new RequestError(
                        "The broadcast changed. Check stream3 on your computer before trying again.",
                        409,
                      ),
                    );
                  yield* broadcast.handlers["/api/multistream/command"](
                    reviewed,
                  );
                  return { ok: true as const };
                }
                if (command.type === "stream" && command.expectedStream) {
                  // An observed output is scoped to this engine session.
                  // Never redirect a delayed stop to a managed broadcast.
                  const { session } = broadcast.snapshot();
                  // A failed lease can leave an output running. Only the reviewed
                  // output can be stopped before the operator retries recovery.
                  const recovering =
                    session.state === "failed" && obs.state.streaming;
                  if (
                    command.value ||
                    (!recovering &&
                      (broadcast.recovery ||
                        (session.state !== "idle" &&
                          session.state !== "observed"))) ||
                    (!command.expectedStream.observationId &&
                      !command.expectedStream.sessionId)
                  )
                    return yield* Effect.fail(
                      new RequestError(
                        "The broadcast changed. Review the stream again.",
                        409,
                      ),
                    );
                  yield* external((signal) => obs.command(command, signal));
                  return { ok: true as const };
                }
                if (command.type === "stream") {
                  yield* broadcast.streaming(command.value);
                  return { ok: true as const };
                }
                if (command.type === "alert") {
                  const type = command.alertType ?? "follow";
                  yield* events.append({
                    id: command.id,
                    type,
                    name: command.name?.slice(0, 80) || "Alex",
                    detail: {
                      subscription: "Just subscribed!",
                      tip: "Sent a tip",
                      follow: "Joined the community",
                    }[type],
                    createdAt: new Date().toISOString(),
                    test: true,
                  });
                } else {
                  yield* external(ensureProduction);
                  yield* external((signal) => obs.command(command, signal));
                }
                return { ok: true as const };
              }),
            ),
          (value) => decodeOutput("/api/command", value),
        );
        return {
          ...receipt.result,
          ...(receipt.duplicate ? { duplicate: true } : {}),
        };
      }),
    );
  return {
    broadcast,
    descriptor,
    control,
    controls,
    stopBroadcast,
    releaseBroadcast,
  };
});
export const LiveControl = Context.Service<
  Effect.Success<ReturnType<typeof makeLiveControl>>
>("stream3/LiveControl");
export const controlLayer = (...args: Parameters<typeof makeLiveControl>) =>
  Layer.effect(LiveControl, makeLiveControl(...args));
