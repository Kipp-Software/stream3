import {
  obsProtocolDemandKey,
  type AutomationRuntimeFields,
  obsProtocolEventNames,
} from "@stream3/contracts";
import { makeTwitchOperationalIntake } from "@stream3/live/accounts/operational-intake";
import {
  automationEventInterests,
  eventDemand,
} from "@stream3/live/automation/event-demand";
import { chatResourcesLayer } from "@stream3/live/chat/resources";
import { automationDefinitions } from "@stream3/live/event-schema";
import { makeIntegrations } from "@stream3/live/integrations/service";
import { Metrics, metricsLayer } from "@stream3/live/metrics/service";
import { forkLiveStartup } from "@stream3/live/activation";
import { makeObsAutomationIntake } from "@stream3/live/obs/automation-intake";
import type { ObsConnections } from "@stream3/live/obs/connections";
import type {
  ObsController,
  ObsConditionTransition,
} from "@stream3/live/obs/controller";
import { workflow, external } from "@stream3/workflows";
import * as Deferred from "effect/Deferred";
import * as Clock from "effect/Clock";
import { automationDeployment } from "./automation-deployment.ts";
import { activityHandlersLayer } from "@stream3/live/activity-handlers";
import { makeActivityJournal } from "@stream3/live/activity-journal";
import { EventResources } from "@stream3/live/event-resources";
import { adapterLayer, sharedHttpLayer } from "@stream3/live/metrics/adapters";
import { repositoryLayer } from "@stream3/live/metrics/repository";
import {
  providerReads,
  type ProviderReads,
} from "@stream3/providers/shared-reads";
import { DatabaseConnection } from "@stream3/workflows/database";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type { makePublications } from "./publications.ts";
import { LiveViews } from "./views.ts";

export const SharedReads = Context.Service<ProviderReads>(
  "stream3/SharedReads",
);

// The journal remains open through the last provider acknowledgement. Its
// session closes before the process releases the database.
export const eventResourcesLayer = (options: {
  list: Effect.Success<ReturnType<typeof makePublications>>["list"];
  publicationIdentity: EventResources["publicationIdentity"];
  conditions: (transition?: ObsConditionTransition) => AutomationRuntimeFields;
  observe: () => { live?: boolean; sessionId?: string };
  session: string;
}) =>
  Layer.effect(
    EventResources,
    Effect.gen(function* () {
      const orm = yield* DatabaseConnection;
      const events = yield* makeActivityJournal(
        options.list,
        options.conditions,
        () => options.observe().live,
        () => {
          const observed = options.observe();
          return observed.live === false ? null : observed.sessionId;
        },
      );
      yield* Effect.acquireRelease(
        events.startFirstWords(options.session),
        () => events.stopFirstWords(options.session).pipe(Effect.orDie),
      );
      return { orm, events, publicationIdentity: options.publicationIdentity };
    }),
  ).pipe(Layer.provide(activityHandlersLayer));

function providerServicesLayer(
  options: Parameters<typeof providerReads>[0],
  refreshWebhooks: () => void,
) {
  // Both Accounts and polling adapters borrow this exact instance.
  const reads = Layer.effect(
    SharedReads,
    Effect.acquireRelease(
      Effect.sync(() => providerReads(options)),
      (service) => Effect.sync(() => service.close()),
    ),
  );
  const adapters = adapterLayer().pipe(
    Layer.provide(
      Layer.unwrap(
        Effect.map(SharedReads, (shared) => sharedHttpLayer(shared)),
      ),
    ),
  );
  const repository = Layer.unwrap(
    Effect.gen(function* () {
      const store = yield* EventResources;
      const views = yield* LiveViews;
      return repositoryLayer(store, views.metrics, Date.now, refreshWebhooks);
    }),
  );
  return metricsLayer.pipe(
    Layer.provide(adapters),
    Layer.provideMerge(repository),
    Layer.provideMerge(reads),
  );
}

export const FeedDemand =
  Context.Service<ReturnType<typeof eventDemand>>("stream3/FeedDemand");
export const TwitchIntake = Context.Service<
  Effect.Success<ReturnType<typeof makeTwitchOperationalIntake>>
>("stream3/TwitchIntake");

const demandLayer = Layer.effect(
  FeedDemand,
  Effect.gen(function* () {
    const { orm } = yield* EventResources;
    const demand = eventDemand();
    const deployment = yield* orm.select().from(automationDeployment).get();
    const definitions = yield* orm.select().from(automationDefinitions);
    demand.replace(
      "automations",
      automationEventInterests(definitions.map((row) => row.json)),
      deployment?.receipt.generation ?? 0,
    );
    return demand;
  }),
);

const twitchLayer = (clock?: Clock.Clock) =>
  Layer.effect(
    TwitchIntake,
    Effect.gen(function* () {
      const { orm, events } = yield* EventResources;
      return yield* makeTwitchOperationalIntake({
        accept: events.acceptUniqueInputs,
        acceptWhisperRoutes: events.acceptWhisperRoutes,
        orm,
      }).pipe(Effect.updateService(Clock.Clock, (current) => clock ?? current));
    }),
  );

export function liveIntakeLayer(options: {
  directory: string;
  emoteFetcher?: typeof fetch;
  reads: Parameters<typeof providerReads>[0];
  refreshWebhooks: () => void;
  clock?: Clock.Clock;
}) {
  const chat = Layer.unwrap(
    Effect.map(LiveViews, (views) =>
      chatResourcesLayer({
        directory: options.directory,
        emoteFetcher: options.emoteFetcher,
        invalidate: views.chat,
      }),
    ),
  );
  return Layer.mergeAll(
    providerServicesLayer(options.reads, options.refreshWebhooks),
    chat,
    twitchLayer(options.clock),
    demandLayer,
  );
}

const makeLiveIntegrations = Effect.fn(function* (hostId: string) {
  const { orm, events } = yield* EventResources;
  const metrics = yield* Metrics;
  return yield* makeIntegrations(
    { orm, hostId },
    {
      ingest: (event, supporter) => workflow(metrics.event(event, supporter)),
      acceptInputs: events.acceptUniqueInputs,
      configureSource: (source, restoreTypes, restoreFields) =>
        workflow(
          metrics.configureWebhookSource(source, restoreTypes, restoreFields),
        ),
    },
  );
});

export const LiveIntegrations = Context.Service<
  Effect.Success<ReturnType<typeof makeLiveIntegrations>>
>("stream3/LiveIntegrations");
export const integrationsLayer = (hostId: string) =>
  Layer.effect(LiveIntegrations, makeLiveIntegrations(hostId));

export const makeObsIntake = Effect.fn(function* (
  obs: Pick<ObsController, "subscribeAutomation" | "setProtocolEventDemand">,
  connections: Pick<
    ObsConnections,
    "subscribeAutomation" | "setProtocolEventDemand"
  >,
  ensureProduction: () => Promise<void>,
) {
  const { orm, events } = yield* EventResources;
  const demand = yield* FeedDemand;
  const intake = yield* makeObsAutomationIntake({
    accept: events.acceptObsInputs,
    orm,
  });
  for (const source of [obs, connections])
    yield* Effect.acquireRelease(
      Effect.sync(() => source.subscribeAutomation(intake.offer)),
      (unsubscribe) => Effect.sync(unsubscribe),
    );
  const observation = yield* Deferred.make<void>();
  yield* Deferred.await(observation).pipe(
    Effect.andThen(() => external(ensureProduction)),
    forkLiveStartup("Production automation observations"),
  );
  const selectedEvents = (connectionId: string) => {
    const interest = demand.events("obs", "", connectionId);
    if (
      connectionId === "native" &&
      (interest.type === "all" || interest.events.size)
    )
      Deferred.doneUnsafe(observation, Effect.void);
    return obsProtocolEventNames.filter(
      (name) =>
        interest.type === "all" ||
        interest.events.has("obs.protocol") ||
        interest.events.has(obsProtocolDemandKey(name)),
    );
  };
  const reconcileObsDemand = () => {
    obs.setProtocolEventDemand(selectedEvents("native"));
    connections.setProtocolEventDemand(selectedEvents);
  };
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      reconcileObsDemand();
      return demand.subscribe(reconcileObsDemand);
    }),
    (unsubscribe) =>
      Effect.sync(() => {
        unsubscribe();
        obs.setProtocolEventDemand([]);
        connections.setProtocolEventDemand(() => []);
      }),
  );
  return intake;
});
