import { emptyDeveloperDiagnostics } from "@stream3/contracts";
import { developerService } from "@stream3/live/developer/service";
import { developerServer } from "@stream3/live/developer/server";
import { forkLiveConsumer } from "@stream3/live/activation";
import { EventResources } from "@stream3/live/event-resources";
import { serialWorkflow } from "@stream3/live/operations";
import type { EffectApiHandlersFor } from "@stream3/live/api-router";
import { workflow, external } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Schedule from "effect/Schedule";
import * as Layer from "effect/Layer";
import { FeedDemand, LiveIntegrations } from "./event-services.ts";
import { LiveDevices } from "./devices.ts";
import { LiveCommunity } from "./community.ts";
import { LiveAutomation } from "./automations.ts";
import type { RunBoundary } from "./options.ts";

// Retire sockets with intake, before closing the accounts and database they use.
const makeLiveDeveloper = Effect.fn(function* (
  run: RunBoundary,
  maintenance: () => boolean,
) {
  const { orm } = yield* EventResources;
  const { automations, scheduleCommand } = yield* LiveAutomation;
  const { obsConnections, obs } = yield* LiveDevices;
  const { communitySettings } = yield* LiveCommunity;
  const integrations = yield* LiveIntegrations;
  const demand = yield* FeedDemand;
  const developer = developerService(orm, automations.invokeInTransaction, {
    values: automations.values,
    connections: integrations.list.pipe(
      Effect.map(({ connections }) => [
        ...connections,
        {
          provider: "obs",
          id: "native",
          status: obs.state.connected
            ? ("connected" as const)
            : ("disconnected" as const),
        },
        ...obsConnections.snapshot().map(({ id, connected }) => ({
          provider: "obs",
          id,
          status: connected
            ? ("connected" as const)
            : ("disconnected" as const),
        })),
      ]),
    ),
    actionIdentity: communitySettings.actionIdentity,
    invokeOperationInTransaction: automations.invokeOperationInTransaction,
    cancelInTransaction: automations.cancelInTransaction,
    demand: (interests) => demand.replace("developer", interests),
  });
  yield* developer.refreshDemand;
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => demand.replace("developer", [])),
  );
  yield* Effect.repeat(
    developer.refreshDemand,
    Schedule.spaced("1 second"),
  ).pipe(forkLiveConsumer("Developer demand"));
  let developerListener:
    | Awaited<ReturnType<typeof developerServer>>
    | undefined;
  let developerConfiguration = yield* developer.configuration;
  let developerError: string | null = null;
  const openDeveloper = (configuration: typeof developerConfiguration) =>
    developerServer(configuration, {
      eventHead: () => run(developer.eventHead),
      onCommit: developer.onCommit,
      readEvents: (token, types, cursor, capacity) =>
        run(developer.readEvents(token, types, cursor, capacity)),
      authenticate: (token, externalRequest) =>
        run(developer.authenticate(token, externalRequest)),
      dispatch: (raw, token, transport) =>
        run(scheduleCommand(developer.dispatch(raw, token, transport))),
    });
  const developerChanges = serialWorkflow();
  const bind = (configuration: typeof developerConfiguration) =>
    configuration.enabled
      ? external(() => openDeveloper(configuration)).pipe(
          Effect.mapError((error) => new RequestError(error.message, 409)),
        )
      : Effect.succeed(undefined);
  const release = (listener: typeof developerListener) =>
    Effect.promise(async () => {
      await listener?.close();
    });
  const unbind = Effect.suspend(() => {
    const previous = developerListener;
    developerListener = undefined;
    return release(previous);
  });
  const restore = Effect.suspend(() => bind(developerConfiguration)).pipe(
    Effect.match({
      onSuccess: (listener) => {
        developerListener = listener;
        developerError = null;
      },
      onFailure: (error) => {
        developerError = error.message;
      },
    }),
  );
  // Wait for an admitted rebind (including rollback) before releasing its listener.
  yield* Effect.acquireRelease(restore, () => developerChanges(unbind));
  return {
    ...developer.handlers,
    "/api/developer/status": () =>
      Effect.sync(() => ({
        configuration: developerConfiguration,
        url: developerListener?.url ?? null,
        udpPort: developerListener?.udpPort ?? null,
        error: developerError,
        ...(developerListener?.diagnostics() ?? emptyDeveloperDiagnostics),
      })),
    "/api/developer/configure": (input) =>
      developerChanges(
        workflow(
          Effect.gen(function* () {
            // An HTTP request can finish reading its body after ingress closed.
            if (maintenance())
              return yield* Effect.fail(
                new RequestError("Live maintenance is in progress", 503),
              );
            if (
              JSON.stringify(input) ===
                JSON.stringify(developerConfiguration) &&
              (!input.enabled || developerListener)
            )
              return { ok: true as const };
            yield* unbind;
            developerListener = yield* Effect.gen(function* () {
              const next = yield* bind(input);
              yield* developer
                .saveConfiguration(input)
                .pipe(Effect.onError(() => release(next)));
              return next;
            }).pipe(Effect.onError(() => restore));
            developerConfiguration = input;
            developerError = null;
            return { ok: true as const };
          }).pipe(Effect.uninterruptible),
        ),
      ),
  } satisfies EffectApiHandlersFor<"/api/developer/">;
});
export const LiveDeveloper = Context.Service<
  Effect.Success<ReturnType<typeof makeLiveDeveloper>>
>("stream3/LiveDeveloper");
export const developerLayer = (...args: Parameters<typeof makeLiveDeveloper>) =>
  Layer.effect(LiveDeveloper, makeLiveDeveloper(...args));
