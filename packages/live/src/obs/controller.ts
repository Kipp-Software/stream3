import { ObsItemPropertiesRead } from "./item-properties.ts";
import { ObsSourceCommands } from "./source-commands.ts";
import { ObsImageStore, ObsImageStoreError } from "./image-store.ts";
import { executeReviewedObsRequest } from "./reviewed-request.ts";
import { ObsCustomRequests } from "./custom-request.ts";
import { projectObsPublicEvent } from "./public-events.ts";
import { ObsAutomationError } from "./automation-command.ts";
import { ObsMediaCommands } from "./media-commands.ts";
import {
  ExternalObsClient,
  ExternalConnectionError,
} from "./external-client.ts";
import { ProgramPreview } from "./program-preview.ts";
import { ObsProduction } from "./production.ts";
import { engineProtocol, isEngineToken } from "../engine/transport.ts";
import type { EngineEvents, EngineResults } from "@stream3/contracts";
import { prepareMediaFrame } from "./source-bridge.ts";
import { sourcePreviewDimensions } from "./source-preview.ts";
import { randomUUID } from "node:crypto";
import * as Schema from "effect/Schema";
import { serialExecutor } from "../operations.ts";
import {
  sourceBindings,
  compositionMarker,
  reconcileComposition,
  removeDirectComposition,
  pruneDirectComposition,
  directPlacementProjection,
} from "./composition.ts";
import {
  EngineAddressSchema,
  EngineRequestError,
  ObsClient,
  beforeEachObsMutation,
  beforeFirstObsMutation,
  type ObsRequests,
  type ObsTransport,
} from "./client.ts";
import {
  isLoopback,
  productionLimits,
  visualSourceKind,
  type NativeAutomationEventName,
  emptyObs,
  ObsStreamClockSchema,
  type ObsState,
  type ObsConnectionDefinition,
  type ApiInput,
  type ObsManagedImages,
  type ObsManagedImageDelete,
  type ObsManagedImageAbort,
  type ObsPreparedPlan,
  type ObsOperation,
  type AutomationObsOperation,
  type AutomationObsRead,
  type AutomationObsRequest,
  type AutomationFields,
  type AutomationRuntimeFields,
  obsPublicEventNames,
  decodeMeterInputs,
  obsProtocolEvents,
  obsProtocolSubscriptions,
  projectObsProtocolEvent,
  type ObsProtocolEventName,
  obsLifecycleSchemas,
  type obsConnectionFields,
  isCustomObsRequest,
  ObsCustomRequestSchema,
  unreachable,
  type Overlay,
  overlayHasObsSources,
  type ObsOverlaySource,
  type ObsPlacement,
} from "@stream3/contracts";
const obsName = Schema.decodeUnknownSync(Schema.String);
const obsEventText = obsLifecycleSchemas.scene.fields.sceneName;
const obsBoolean = Schema.decodeUnknownSync(Schema.Boolean);
const readTransform = Schema.decodeUnknownSync(
  Schema.Struct({
    positionX: Schema.Number.check(Schema.isFinite()),
    positionY: Schema.Number.check(Schema.isFinite()),
    scaleX: Schema.Number.check(Schema.isFinite()),
    scaleY: Schema.Number.check(Schema.isFinite()),
    rotation: Schema.Number.check(Schema.isFinite()),
    width: Schema.Number.check(Schema.isFinite()),
    height: Schema.Number.check(Schema.isFinite()),
  }),
);
type SceneItem = {
  sourceName?: string;
  isGroup?: boolean;
  sceneItemId: number;
};
export type OverlayInstall = {
  url: string;
  overlay: Overlay;
  sceneName: string;
  createScene: boolean;
};
const localHost = (url: URL) =>
  isLoopback(url) && ["http:", "https:"].includes(url.protocol);
function sameOverlayUrl(value: unknown, target: string) {
  if (typeof value !== "string") return false;
  try {
    const current = new URL(value),
      expected = new URL(target);
    if (
      !localHost(current) ||
      current.pathname !== "/overlay" ||
      current.searchParams.get("obs-band")
    )
      return false;
    return (
      Boolean(
        expected.searchParams.get("overlay") &&
        expected.searchParams.get("host"),
      ) &&
      current.searchParams.get("overlay") ===
        expected.searchParams.get("overlay") &&
      current.searchParams.get("host") === expected.searchParams.get("host")
    );
  } catch {
    return false;
  }
}
/** Each mixer channel needs two reads and browser sources can fan out to
 * scene reads. Leave capacity on the shared socket for live controls. */
async function readInventory<T, R>(
  items: readonly T[],
  read: (item: T) => Promise<R>,
) {
  const values: R[] = [];
  const batch = 16;
  for (let start = 0; start < items.length; start += batch) {
    values.push(
      ...(await Promise.all(items.slice(start, start + batch).map(read))),
    );
  }
  return values;
}

// Only the validated lifecycle callback can supply trusted condition state.
// Keep it outside the public event fields and pinned to the actual connection.
export type ObsConditionTransition = {
  connectionId: string;
  fields: {
    "obs.scene"?: string;
    "obs.streaming"?: boolean;
    "obs.recording"?: boolean;
  };
};

export type ObsAutomationEvent =
  | {
      id: string;
      observedAt: number;
      type: NativeAutomationEventName<"obs">;
      fields: AutomationRuntimeFields;
      transition?: ObsConditionTransition;
    }
  | {
      id: string;
      observedAt: number;
      type: "invalid";
      eventName: NativeAutomationEventName<"obs">;
    };
export class ObsController {
  static forExternal(
    this: void,
    definition: ObsConnectionDefinition,
    changed: () => void,
    readRequestSecret: ((name: string) => Promise<string | null>) | undefined,
    canReconnect: () => boolean,
  ) {
    return new ObsController(changed, readRequestSecret, undefined, {
      ...definition,
      canReconnect,
    });
  }
  // The executor owns outputs. Scene, source and audio inventory belong to
  // Live and must never delay connecting or stopping a broadcast.
  static forBroadcast(this: void) {
    const controller = new ObsController(() => {});
    controller.outputOnly = true;
    return controller;
  }
  private outputOnly = false;
  readonly client: ObsTransport;
  private observedOutput = false;
  private outputRevision = 0;
  private outputRead = 0;
  private appliedOutputRead = 0;
  // OBS Studio has no verified session clock. Keep a logical identity
  // across transport loss for show features only, never for output control.
  private externalShowId?: string;
  private externalReconnecting = false;
  get broadcastObservation() {
    if (this.external && (this.externalReconnecting || this.state.error))
      return {};
    return this.state.connected && this.observedOutput
      ? {
          live: this.state.streaming,
          sessionId: this.external
            ? this.externalShowId
            : this.state.streamSessionId,
        }
      : {};
  }
  private customRequests: ObsCustomRequests;
  private protocolDemand = new Set<ObsProtocolEventName>();
  private subscriptionUpdate?: Promise<void>;
  private subscriptionMask = obsProtocolSubscriptions([]);
  private desiredSubscriptions() {
    // Filter at the sender so a broadcast never receives or decodes a
    // second copy of the mixer's high-frequency meter stream.
    if (this.outputOnly)
      return (
        obsProtocolEvents.StreamStateChanged.subscription |
        obsProtocolEvents.RecordStateChanged.subscription |
        obsProtocolEvents.ReplayBufferStateChanged.subscription
      );
    return (
      obsProtocolSubscriptions(this.protocolDemand) |
      (this.awaitingExternalMeter
        ? obsProtocolEvents.InputVolumeMeters.subscription
        : 0)
    );
  }
  // Named engine callbacks are synchronous. A wire event has one immutable
  // observation even when both a specialized and protocol trigger consume it.
  private wireObservation?: {
    fields?: AutomationRuntimeFields;
    emitted: boolean;
  };
  setProtocolEventDemand(names: readonly ObsProtocolEventName[]) {
    const next = new Set(names);
    if (
      next.size === this.protocolDemand.size &&
      [...next].every((name) => this.protocolDemand.has(name))
    )
      return;
    this.protocolDemand = next;
    if (this.closing) return;
    this.installAutomationEvents();
    this.updateEventSubscriptions();
  }
  private updateEventSubscriptions() {
    if (this.subscriptionUpdate || !this.state.connected || this.closing)
      return;
    const generation = this.connectionAttempt;
    const epoch = this.connectionEpoch;
    const current = () =>
      !this.closing &&
      this.state.connected &&
      generation === this.connectionAttempt &&
      epoch === this.connectionEpoch;
    const update = async () => {
      while (current()) {
        const mask = this.desiredSubscriptions();
        if (mask === this.subscriptionMask) return;
        await this.client.reidentify({ eventSubscriptions: mask });
        if (!current()) return;
        this.subscriptionMask = mask;
      }
    };
    let failed = false;
    this.subscriptionUpdate = update()
      .catch(() => {
        failed = true;
        if (current()) this.invalidAutomation("obs.protocol");
      })
      .finally(() => {
        this.subscriptionUpdate = undefined;
        if (
          !this.closing &&
          this.state.connected &&
          this.subscriptionMask !== this.desiredSubscriptions()
        ) {
          if (failed && current())
            // A failed update pauses intake. Reconnect is required before retry.
            void this.client.disconnect().catch(() => {});
          else this.updateEventSubscriptions();
        }
      });
  }
  private currentProduction?: ObsProduction;
  get production() {
    if (!this.currentProduction || !this.state.connected)
      throw new Error(
        "The production engine is offline. Retry the connection.",
      );
    return this.currentProduction;
  }
  // Each mixer sample covers 50ms. Share one read across clients and
  // automation reads. Only a protocol trigger needs continuous meter events.
  private meterRead?: {
    renewAt: number;
    sample: ReturnType<ObsController["readMeters"]>;
  };
  private awaitingExternalMeter = false;
  private async sampleExternalMeter() {
    // OBS Studio has no one-shot meter request. Subscribe only until a
    // sample arrives, leaving any independent protocol trigger subscribed.
    return new Promise<EngineEvents["InputVolumeMeters"]>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.client.off("InputVolumeMeters", sample);
        this.client.off("ConnectionClosed", failed);
        this.awaitingExternalMeter = false;
        this.updateEventSubscriptions();
      };
      const sample = (event: EngineEvents["InputVolumeMeters"]) => {
        cleanup();
        resolve(event);
      };
      const failed = () => {
        cleanup();
        reject(
          new Error(
            "OBS did not provide an audio sample. Check the OBS connection.",
          ),
        );
      };
      const timer = setTimeout(failed, 2000);
      this.client.once("InputVolumeMeters", sample);
      this.client.once("ConnectionClosed", failed);
      this.awaitingExternalMeter = true;
      this.updateEventSubscriptions();
    });
  }
  private async readMeters() {
    const current = this.captureConnection();
    const { inputs } = this.external
      ? await this.sampleExternalMeter()
      : await this.client.call("GetInputVolumeMeters");
    current();
    const peaks = new Map<string, number>();
    const levels = decodeMeterInputs(inputs.slice(0, 256)).map((input) => {
      const peak = input.inputLevelsMul.reduce(
        (max, channel) => Math.max(max, channel[1]),
        0,
      );
      if (input.inputName && input.inputLevelsMul.length)
        peaks.set(input.inputName, peak);
      return { inputUuid: input.inputUuid, peak };
    });
    return { peaks, levels, observedAt: Date.now() };
  }
  private meters() {
    const now = performance.now();
    if (!this.meterRead || now >= this.meterRead.renewAt) {
      // Keep one operation in flight even if the engine is delayed.
      const read = { renewAt: Infinity, sample: this.readMeters() };
      read.sample = read.sample.finally(() => {
        read.renewAt = now + 50;
      });
      this.meterRead = read;
    }
    return this.meterRead.sample;
  }
  async audioLevels() {
    if (!this.state.connected) return [];
    const current = this.captureConnection();
    const { levels } = await this.meters();
    current();
    return levels;
  }
  state: ObsState = structuredClone(emptyObs);
  private address = "";
  private password: string | undefined;
  private refreshing: Promise<void> | undefined;
  private refreshRequested = false;
  private initialRevision = 0;
  private timer: ReturnType<typeof setInterval>;
  private readonly lifetime = new AbortController();
  private get closing() {
    return this.lifetime.signal.aborted;
  }
  private connectionAttempt = 0;
  private connectionEpoch = 0;
  private lifecycle?: {
    generation: number;
    fields: Record<keyof typeof obsConnectionFields, string>;
    scene?: Schema.Schema.Type<typeof obsLifecycleSchemas.scene>;
    streaming: boolean;
    recording: boolean;
    conditionRevision: number;
  };
  private connectionTail: Promise<unknown> = Promise.resolve();
  private connecting = 0;
  private installationQueue = serialExecutor();
  private scheduleInstallation<T>(run: (client: ObsRequests) => Promise<T>) {
    if (!this.state.connected)
      throw new Error(
        "Reconnect the production engine before changing overlay placements.",
      );
    const production = this.production;
    const current = this.captureConnection();
    return this.installationQueue(() => {
      current();
      return production.mutate(run);
    });
  }
  private overlayHostId = "";
  private automationListeners = new Set<(event: ObsAutomationEvent) => void>();
  private itemProperties: ObsItemPropertiesRead;
  private connectionIdentity = { generation: -1, token: randomUUID() };
  private images: ObsImageStore;
  private sourceCommands: ObsSourceCommands;
  private captureConnection() {
    const generation = this.connectionAttempt;
    const current = () => {
      if (
        this.closing ||
        !this.state.connected ||
        this.connectionAttempt !== generation
      )
        throw new Error("Engine connection changed.");
    };
    current();
    return current;
  }
  private connectionToken() {
    if (this.connectionIdentity.generation !== this.connectionAttempt)
      this.connectionIdentity = {
        generation: this.connectionAttempt,
        token: randomUUID(),
      };
    return this.connectionIdentity.token;
  }
  async imageStoreSnapshot(signal?: AbortSignal): Promise<ObsManagedImages> {
    if (this.closing || !this.state.connected)
      return { status: "disconnected" };
    const token = this.connectionToken();
    try {
      const current = this.captureConnection();
      const snapshot = await this.images.snapshot(signal);
      current();
      return {
        status: "ready",
        hostToken: token,
        assets: snapshot.assets.map(({ digest, format, size }) => ({
          digest,
          format,
          size,
        })),
        transfer: snapshot.transfer,
        limits: snapshot.limits,
      };
    } catch (error) {
      return {
        status: "unavailable",
        message:
          error instanceof ObsImageStoreError
            ? error.message
            : "Image storage is unavailable. Reconnect the production engine and refresh.",
      };
    }
  }
  deleteImage(input: ObsManagedImageDelete, signal?: AbortSignal) {
    return this.sourceCommands.manageImageStore<{ deleted: boolean }>(
      async (owned, confirmed) => {
        this.captureConnection();
        if (!input.confirmed || input.hostToken !== this.connectionToken())
          throw new ObsImageStoreError(
            "conflict",
            "The engine connection changed. Refresh managed images before deleting.",
          );
        return {
          deleted: await this.images.delete(
            input.digest,
            owned,
            "settled",
            (deleted) => confirmed({ deleted }),
          ),
        };
      },
      signal,
    );
  }
  abortImageTransfer(input: ObsManagedImageAbort, signal?: AbortSignal) {
    return this.sourceCommands.manageImageStore<{ aborted: boolean }>(
      async (owned, confirmed) => {
        this.captureConnection();
        if (input.hostToken !== this.connectionToken())
          throw new ObsImageStoreError(
            "conflict",
            "The engine connection changed. Refresh the transfer before aborting.",
          );
        return {
          aborted: await this.images.abort(
            input.transferId,
            owned,
            "settled",
            (aborted) => confirmed({ aborted }),
          ),
        };
      },
      signal,
    );
  }
  private mediaCommands: ObsMediaCommands;
  private managedStreaming = false;
  private connectionFields() {
    return {
      obs_connection_id: this.external?.id ?? "native",
      obs_connection_name: this.external?.name ?? "stream3",
      obs_studio_version: this.state.version,
      engine_protocol_version: String(
        this.client instanceof ExternalObsClient
          ? this.client.rpcVersion
          : engineProtocol,
      ),
    };
  }
  // Live's worker owns native stream changes, even if the engine control
  // socket is down. Never feed these observations back into output control.
  followBroadcast() {
    this.managedStreaming = true;
    return (active: boolean) => {
      if (this.closing) return;
      const event: ObsAutomationEvent = {
        id: randomUUID(),
        observedAt: Date.now(),
        type: "obs.stream",
        fields: {
          ...this.connectionFields(),
          active,
          state: active ? "started" : "stopped",
        },
        transition: {
          connectionId: "native",
          fields: { "obs.streaming": active },
        },
      };
      for (const listener of this.automationListeners) listener(event);
    };
  }
  subscribeAutomation(listener: (event: ObsAutomationEvent) => void) {
    this.automationListeners.add(listener);
    return () => {
      this.automationListeners.delete(listener);
    };
  }
  private emitAutomation(
    type: Exclude<ObsAutomationEvent["type"], "invalid">,
    fields: AutomationRuntimeFields,
  ) {
    if (!this.state.connected || this.closing) return;
    const observation = this.wireObservation;
    if (observation?.emitted) return;
    if (observation) observation.emitted = true;
    // Pin the validated readings before the next wire event or inventory can
    // change them. Native scene and record events cannot speak for all routes.
    const connection = this.lifecycle;
    const event = {
      id: randomUUID(),
      observedAt: Date.now(),
      type,
      fields: { ...fields, ...connection?.fields, ...observation?.fields },
      ...(connection &&
        observation && {
          transition: {
            connectionId: this.external?.id ?? "native",
            fields: {
              ...(connection.scene && {
                "obs.scene": connection.scene.sceneName,
              }),
              "obs.recording": connection.recording,
              ...((this.external || type === "obs.stream") && {
                "obs.streaming": connection.streaming,
              }),
            },
          },
        }),
    };
    for (const listener of this.automationListeners) listener(event);
  }
  private endLifecycle() {
    this.state.connectionToken = null;
    this.browserPreviews.clear();
    this.sourcePreviewJob = undefined;
    this.observedOutput = false;
    this.meterRead = undefined;
    const connection = this.lifecycle;
    this.lifecycle = undefined;
    if (connection)
      this.emitAutomation("obs.disconnected", { ...connection.fields });
  }
  private invalidAutomation(eventName: NativeAutomationEventName<"obs">) {
    if (!this.state.connected || this.closing) return;
    if (this.wireObservation?.emitted) return;
    if (this.wireObservation) this.wireObservation.emitted = true;
    const event: ObsAutomationEvent = {
      id: randomUUID(),
      observedAt: Date.now(),
      type: "invalid",
      eventName,
    };
    for (const listener of this.automationListeners) listener(event);
  }
  private decodeLifecycle<
    S extends Schema.Top & { readonly DecodingServices: never },
  >(
    schema: S,
    payload: unknown,
    eventName: NativeAutomationEventName<"obs">,
  ): S["Type"] | undefined {
    try {
      return Schema.decodeUnknownSync(schema)(payload);
    } catch {
      if (eventName === "obs.scene" && this.lifecycle) {
        this.lifecycle.scene = undefined;
        this.lifecycle.conditionRevision++;
      }
      this.invalidAutomation(eventName);
      return undefined;
    }
  }
  configureOverlaySources(hostId: string) {
    this.overlayHostId = hostId;
  }
  /** Read only the resources requested by the inspector, never every scene/filter. */
  async automationCatalog(input: { scene?: string; source?: string }) {
    const empty = {
      connected: this.state.connected,
      error: null as string | null,
      scenes: this.state.connected ? this.state.scenes : [],
      inputs: [] as string[],
      groups: [] as string[],
      sources: [] as { scene: string; name: string; isGroup?: boolean }[],
      filters: [] as { source: string; name: string }[],
    };
    if (!this.state.connected) return empty;
    const attempt = this.connectionAttempt;
    try {
      const [inputs, groups, filters] = await Promise.all([
        this.client.call("GetInputList"),
        this.client.call("GetGroupList"),
        input.source
          ? this.client.call("GetSourceFilterList", {
              sourceName: input.source,
            })
          : undefined,
      ]);
      if (groups.groups.length > 1000)
        throw new Error("Group discovery exceeds 1,000 containers.");
      const scene = input.scene
        ? await this.client.call(
            groups.groups.includes(input.scene)
              ? "GetGroupSceneItemList"
              : "GetSceneItemList",
            { sceneName: input.scene },
          )
        : undefined;
      if (scene && scene.sceneItems.length > 256)
        throw new Error("Source discovery exceeds 256 direct placements.");
      if (!this.state.connected || attempt !== this.connectionAttempt)
        return {
          ...empty,
          connected: false,
          scenes: [],
          error: "Engine connection changed. Refresh available resources.",
        };
      return {
        ...empty,
        inputs: inputs.inputs.map((item) => obsName(item.inputName)),
        groups: groups.groups,
        sources:
          scene?.sceneItems.map((item) => ({
            scene: input.scene!,
            name: obsName(item.sourceName),
            ...(item.isGroup === true ? { isGroup: true } : {}),
          })) ?? [],
        filters:
          filters?.filters.map((item) => ({
            source: input.source!,
            name: obsName(item.filterName),
          })) ?? [],
      };
    } catch (error) {
      return {
        ...empty,
        connected: this.state.connected,
        error:
          error instanceof Error
            ? error.message
            : "Could not read production resources",
      };
    }
  }
  private identifySource(value: unknown) {
    if (typeof value !== "string") return null;
    try {
      const url = new URL(value);
      if (
        !localHost(url) ||
        url.pathname !== "/overlay" ||
        url.searchParams.get("obs-band")
      )
        return null;
      const overlayId = url.searchParams.get("overlay"),
        hostId = url.searchParams.get("host");
      if (overlayId && hostId === this.overlayHostId)
        return { overlayId, hostId };
    } catch {}
    return null;
  }
  private scenePlacements(
    sceneNames: string[],
    client: ObsRequests = this.client,
  ) {
    const cache = new Map<string, Promise<SceneItem[]>>();
    const find = async (
      sceneName: string,
      sourceName: string,
      containerName = sceneName,
      group = false,
      path: string[] = [],
      visited = new Set<string>(),
    ): Promise<Omit<ObsPlacement, "removable">[]> => {
      const key = `${group ? "group" : "scene"}:${containerName}`;
      if (visited.has(key)) return [];
      const nextVisited = new Set(visited).add(key);
      if (!cache.has(key))
        cache.set(
          key,
          client
            .call(group ? "GetGroupSceneItemList" : "GetSceneItemList", {
              sceneName: containerName,
            })
            .then((response) => response.sceneItems as SceneItem[])
            .catch((error: unknown) => {
              // OBS can briefly enumerate a removed scene before its frontend
              // list catches up. A confirmed missing container has no placements.
              if (error instanceof EngineRequestError && error.code === 600)
                return [];
              throw error;
            }),
        );
      const placements: Omit<ObsPlacement, "removable">[] = [];
      for (const item of await cache.get(key)!) {
        if (item.sourceName === sourceName)
          placements.push({
            sceneName,
            containerName,
            sceneItemId: item.sceneItemId,
            path,
          });
        else if (
          item.sourceName &&
          (item.isGroup || sceneNames.includes(item.sourceName))
        )
          placements.push(
            ...(await find(
              sceneName,
              sourceName,
              item.sourceName,
              Boolean(item.isGroup),
              [...path, item.sourceName],
              nextVisited,
            )),
          );
      }
      return placements;
    };
    return find;
  }
  private async placements(
    sceneNames: string[],
    inputName: string,
    find = this.scenePlacements(sceneNames),
  ): Promise<ObsPlacement[]> {
    const found = (
      await Promise.all(sceneNames.map((name) => find(name, inputName)))
    ).flat();
    return found.map((placement) => ({
      ...placement,
      removable: !found.some(
        (other) =>
          other.containerName === placement.containerName &&
          other.sceneItemId === placement.sceneItemId &&
          other.sceneName !== placement.sceneName,
      ),
    }));
  }
  private automationSubscriptions: (() => void)[] = [];
  private installAutomationEvents() {
    for (const remove of this.automationSubscriptions) remove();
    this.automationSubscriptions = [];
    const generation = this.connectionAttempt;
    const names = new Set<string>();
    const listen = <Type extends keyof EngineEvents>(
      name: Type,
      callback: (event: EngineEvents[Type]) => void,
    ) => {
      names.add(name);
      let active = true;
      const listener = (event: EngineEvents[Type]) => {
        if (!active || this.closing || generation !== this.connectionAttempt)
          return;
        const previous = this.wireObservation;
        const observation = { emitted: false } as {
          emitted: boolean;
          fields?: AutomationRuntimeFields;
        };
        this.wireObservation = observation;
        try {
          if (this.protocolDemand.has(name)) {
            try {
              observation.fields = projectObsProtocolEvent(name, event);
            } catch {
              this.invalidAutomation("obs.protocol");
            }
          }
          callback(event);
          if (!observation.emitted && observation.fields)
            this.emitAutomation("obs.protocol", {});
        } catch {
          this.invalidAutomation("obs.protocol");
        } finally {
          this.wireObservation = previous;
        }
      };
      this.client.on(name, listener as never);
      this.automationSubscriptions.push(() => {
        active = false;
        this.client.off(name, listener as never);
      });
    };
    listen("CurrentProgramSceneChanged", (event) => {
      const connection = this.lifecycle;
      if (!connection || connection.generation !== generation) return;
      const scene = this.decodeLifecycle(
        obsLifecycleSchemas.scene,
        event,
        "obs.scene",
      );
      if (!scene) return;
      const previous = connection.scene;
      connection.scene = scene;
      connection.conditionRevision++;
      this.emitAutomation("obs.scene", {
        ...connection.fields,
        scene: scene.sceneName,
        previous_scene: previous?.sceneName ?? null,
        scene_uuid: scene.sceneUuid,
        ...(previous?.sceneUuid === undefined
          ? {}
          : { previous_scene_uuid: previous.sceneUuid }),
      });
    });
    listen("SceneNameChanged", (event) => {
      const connection = this.lifecycle;
      if (!connection || connection.generation !== generation) return;
      const renamed = this.decodeLifecycle(
        obsLifecycleSchemas.sceneRename,
        event,
        "obs.scene",
      );
      if (!renamed) return;
      const scene = connection.scene;
      if (scene?.sceneUuid === renamed.sceneUuid) {
        connection.scene = {
          sceneUuid: renamed.sceneUuid,
          sceneName: renamed.sceneName,
        };
        connection.conditionRevision++;
      }
    });
    listen("StreamStateChanged", (event) => {
      const connection = this.lifecycle;
      if (!connection || connection.generation !== generation) return;
      const output = this.decodeLifecycle(
        obsLifecycleSchemas.stream,
        event,
        "obs.stream",
      );
      if (!output) return;
      // The primary is only one route. Raw protocol subscribers still get
      // this wire observation through the enclosing listener.
      if (this.managedStreaming) return;
      // Stop and restart events can both arrive before the next inventory.
      if (this.external && output.outputState === "stopped")
        this.externalShowId = undefined;
      connection.streaming = output.outputActive;
      connection.conditionRevision++;
      this.emitAutomation("obs.stream", {
        ...connection.fields,
        active: output.outputActive,
        state: output.outputState,
      });
    });
    listen("RecordStateChanged", (event) => {
      const connection = this.lifecycle;
      if (!connection || connection.generation !== generation) return;
      const output = this.decodeLifecycle(
        obsLifecycleSchemas.record,
        event,
        "obs.record",
      );
      if (!output) return;
      connection.recording = output.outputActive;
      connection.conditionRevision++;
      this.emitAutomation("obs.record", {
        ...connection.fields,
        active: output.outputActive,
        state: output.outputState,
        ...(output.outputPath === undefined
          ? {}
          : { output_path: output.outputPath }),
      });
    });
    listen("ReplayBufferStateChanged", (event) => {
      const output = this.decodeLifecycle(
        obsLifecycleSchemas.stream,
        event,
        "obs.replay",
      );
      if (output)
        this.emitAutomation("obs.replay", {
          active: output.outputActive,
          state: output.outputState,
        });
    });
    listen("ReplayBufferSaved", (event) => {
      const path = this.decodeLifecycle(
        obsEventText,
        event?.savedReplayPath,
        "obs.replay",
      );
      if (path)
        this.emitAutomation("obs.replay", {
          state: "saved",
          output_path: path,
        });
    });
    for (const [name, state] of [
      ["MediaInputPlaybackStarted", "started"],
      ["MediaInputPlaybackEnded", "ended"],
    ] as const)
      listen(name, (event) => {
        const input = this.decodeLifecycle(
          obsEventText,
          event?.inputName,
          "obs.media",
        );
        if (input) this.emitAutomation("obs.media", { name: input, state });
      });
    for (const name of obsPublicEventNames) {
      listen(name, (payload) => {
        let fields: AutomationRuntimeFields;
        try {
          fields = projectObsPublicEvent(name, payload);
        } catch {
          // Admission owns the visible invalid gap; never forward rejected raw data.
          this.invalidAutomation(`obs.${name}`);
          return;
        }
        this.emitAutomation(`obs.${name}`, fields);
      });
    }
    for (const name of this.protocolDemand)
      if (!names.has(name)) listen(name, () => {});
  }
  constructor(
    private changed: () => void,
    readRequestSecret: (name: string) => Promise<string | null> = async () =>
      null,
    imageFetcher?: typeof fetch,
    private readonly external?: ObsConnectionDefinition & {
      canReconnect: () => boolean;
    },
  ) {
    const client = external ? new ExternalObsClient() : new ObsClient();
    this.client = client;
    this.itemProperties = new ObsItemPropertiesRead(client);
    this.images = new ObsImageStore(client, () => this.captureConnection());
    this.mediaCommands = new ObsMediaCommands(
      client,
      client instanceof ExternalObsClient
        ? {
            startStreaming: (attempt) =>
              client.callRaw("StartStream", {}, attempt),
          }
        : undefined,
    );
    this.sourceCommands = new ObsSourceCommands(
      this.client,
      external ? undefined : this.images,
      imageFetcher,
      external ? "external" : "native",
    );
    this.customRequests = new ObsCustomRequests(this.client, readRequestSecret);
    this.installAutomationEvents();
    this.client.on("ConnectionClosed", () => {
      this.connectionEpoch++;
      this.endLifecycle();
      this.state.connected = false;
      this.state.connectionToken = null;
      this.programFrames = undefined;
      delete this.state.sourceCount;
      this.state.overlaySources = [];
      this.changed();
    });
    this.client.on("ConnectionError", () => {
      this.state.error = this.external
        ? "OBS disconnected. Check the WebSocket server in OBS and reconnect."
        : "The production engine stopped responding. Retry the connection.";
      this.changed();
    });
    for (const event of [
      "CurrentProgramSceneChanged",
      "InputMuteStateChanged",
      "InputVolumeChanged",
      "StreamStateChanged",
      "RecordStateChanged",
      "ReplayBufferStateChanged",
      "SceneCreated",
      "SceneRemoved",
      "InputCreated",
      "InputRemoved",
      "InputNameChanged",
      "InputSettingsChanged",
      "SceneNameChanged",
      "SceneItemCreated",
      "SceneItemRemoved",
    ] as const)
      this.client.on(event, () => {
        if (event === "StreamStateChanged") {
          this.observedOutput = false;
          this.outputRevision++;
        } else if (
          this.outputOnly &&
          event !== "RecordStateChanged" &&
          event !== "ReplayBufferStateChanged"
        )
          return;
        if (!this.state.connected && this.connecting) {
          // Continuous mixer changes must not starve startup. Reconcile them
          // once ready. A scene or output change invalidates the first read.
          if (
            event === "InputVolumeChanged" ||
            event === "InputMuteStateChanged" ||
            event === "InputSettingsChanged"
          )
            this.refreshRequested = true;
          else this.initialRevision++;
          return;
        }
        void this.refresh();
      });
    this.timer = setInterval(() => {
      if (this.state.connected) void this.refresh();
      else if (
        (this.outputOnly || this.external?.canReconnect()) &&
        this.password !== undefined &&
        !this.closing &&
        !this.connecting
      )
        void this.connect(this.address, this.password).catch(() => {});
    }, 5000);
  }
  async connect(address: string, password: string) {
    if (this.external) {
      if (address !== this.external.address)
        throw new Error(
          "This OBS address does not match the selected connection.",
        );
    } else {
      if (!Schema.is(EngineAddressSchema)(address))
        throw new Error("Invalid local production endpoint.");
      if (!isEngineToken(password))
        throw new Error("Invalid production engine credentials.");
    }
    const generation = ++this.connectionAttempt;
    this.programFrames = undefined;
    this.connecting++;
    const task = this.connectionTail.then(() =>
      this.connectNow(address, password, generation),
    );
    this.connectionTail = task.catch(() => {});
    try {
      await task;
    } finally {
      this.connecting--;
    }
  }
  private async connectNow(
    address: string,
    password: string,
    generation: number,
  ) {
    if (generation !== this.connectionAttempt)
      throw new Error("Engine connection request was superseded.");
    if (this.closing) throw new Error("Engine connection closed");
    this.address = address;
    this.password = password;
    this.endLifecycle();
    this.state.connected = false;
    // Clear even a socket whose authentication/version setup never became ready.
    await this.client.disconnect();
    if (generation !== this.connectionAttempt)
      throw new Error("Engine connection request was superseded.");
    if (this.closing) throw new Error("Engine connection closed");
    this.installAutomationEvents();
    const epoch = this.connectionEpoch;
    const current = () => {
      if (
        this.closing ||
        generation !== this.connectionAttempt ||
        epoch !== this.connectionEpoch
      )
        throw new Error(
          "Engine connection request was superseded or disconnected.",
        );
    };
    try {
      await this.client.connect(address, password, {
        eventSubscriptions: (this.subscriptionMask =
          this.desiredSubscriptions()),
      });
      current();
      const v = Schema.decodeUnknownSync(obsLifecycleSchemas.version)(
        await this.client.call("GetVersion"),
      );
      current();
      // A successful version handshake is not a usable production snapshot.
      // Stage the observation privately, including the current program scene,
      // before exposing any control, token or automation lifecycle event.
      this.refreshRequested = false;
      const client = beforeEachObsMutation(this.client, {
        checkConnection: current,
      });
      let revision = this.initialRevision;
      let snapshot = await this.readSnapshot(client, v.availableRequests);
      current();
      for (let retries = 0; revision !== this.initialRevision; retries++) {
        if (retries >= 2)
          throw new Error(
            "The production engine changed during setup. Retry the connection.",
          );
        revision = this.initialRevision;
        snapshot = await this.readSnapshot(client, v.availableRequests);
        current();
      }
      this.state = {
        ...structuredClone(emptyObs),
        connected: true,
        connectionToken: this.connectionToken(),
        version: v.obsVersion,
        availableRequests: [...v.availableRequests],
      };
      // Scope pending reads and every nested production mutation to this session.
      this.currentProduction = new ObsProduction(
        beforeEachObsMutation(this.client, {
          checkConnection: this.captureConnection(),
        }),
      );
      this.lifecycle = {
        generation,
        conditionRevision: 0,
        streaming: snapshot.output.streaming,
        recording: snapshot.output.recording,
        fields: this.connectionFields(),
      };
      this.applySnapshot(snapshot, true, 0);
      this.emitAutomation("obs.connected", { ...this.lifecycle.fields });
      this.updateEventSubscriptions();
      this.changed();
      if (this.refreshRequested) void this.refresh();
    } catch (e) {
      const failure = this.external
        ? e instanceof ExternalConnectionError
          ? e
          : new ExternalConnectionError(
              "Could not connect to OBS. Check the address and WebSocket Server Settings in OBS.",
            )
        : undefined;
      if (generation === this.connectionAttempt && !this.closing) {
        this.endLifecycle();
        this.state.connected = false;
        if (failure && !failure.retry) this.password = undefined;
        this.state.error =
          failure?.message ??
          "The production engine could not connect. Retry the connection.";
        this.changed();
      }
      await this.client.disconnect().catch(() => {});
      throw failure ?? e;
    }
  }
  /** Private executor handoff. Never include credentials or a socket in snapshots. */
  connectionSettings() {
    if (this.external)
      throw new Error(
        "External OBS connections cannot control native broadcasts.",
      );
    return { address: this.address, password: this.password ?? "" };
  }
  failedStartup(message: string) {
    if (this.closing || this.state.connected || this.state.error === message)
      return;
    this.state.error = message;
    this.changed();
  }
  // Browser inputs can be checked in Sources, but never offered as overlay
  // layers. Keep their identifiers private to the current engine session.
  private browserPreviews = new Set<string>();
  private sourcePreviewJob?: {
    inputUuid: string;
    promise: Promise<{ image: string; width: number; height: number }>;
  };
  sourcePreview(inputUuid: string) {
    if (!this.state.connected)
      return Promise.reject(
        new Error("Reconnect the production engine to preview sources."),
      );
    const browser = this.browserPreviews.has(inputUuid);
    if (
      !browser &&
      !this.state.sources?.some((source) => source.inputUuid === inputUuid)
    )
      return Promise.reject(new Error("This source is unavailable."));
    if (this.sourcePreviewJob) {
      if (this.sourcePreviewJob.inputUuid === inputUuid)
        return this.sourcePreviewJob.promise;
      return Promise.reject(new Error("Source preview is busy. Retrying…"));
    }
    const current = this.captureConnection();
    const client = this.production.client;
    const capture = () =>
      client.call("GetSourceScreenshot", {
        sourceUuid: inputUuid,
        imageFormat: "jpg",
        imageCompressionQuality: 60,
      });
    const promise = capture()
      .catch(async (error: unknown) => {
        if (
          browser ||
          !(error instanceof EngineRequestError) ||
          !/failed to render screenshot/i.test(error.message) ||
          !(await prepareMediaFrame(client, inputUuid))
        )
          throw error;
        return capture();
      })
      .then(({ imageData }) => {
        current();
        const dimensions = sourcePreviewDimensions(imageData);
        return { image: imageData, ...dimensions };
      })
      .finally(() => {
        if (this.sourcePreviewJob?.promise === promise)
          this.sourcePreviewJob = undefined;
      });
    this.sourcePreviewJob = { inputUuid, promise };
    return promise;
  }
  async captureAppImage(sourceName?: string) {
    if (
      !this.state.connected ||
      !this.state.availableRequests.includes("GetSourceScreenshot")
    )
      throw new Error("Program capture unavailable.");
    const scene = sourceName ?? this.state.currentScene;
    if (!scene?.trim()) throw new Error("Choose a source.");
    const result = await this.client.call("GetSourceScreenshot", {
      sourceName: scene,
      imageFormat: "jpg",
      imageWidth: 1920,
      imageCompressionQuality: 90,
    });
    if (
      !/^data:image\/jpe?g;base64,/.test(result.imageData) ||
      result.imageData.length > 16 * 1024 * 1024
    )
      throw new Error("Invalid image.");
    return Buffer.from(
      result.imageData.slice(result.imageData.indexOf(",") + 1),
      "base64",
    );
  }
  private programFrames?: ProgramPreview;
  async preview() {
    if (!this.state.connected)
      throw new Error(
        "Reconnect the production engine to see the program preview.",
      );
    if (!this.state.availableRequests.includes("GetProgramFrame"))
      throw new Error("Program preview is unavailable. Update stream3.");
    const current = this.captureConnection();
    const image = await (this.programFrames ??= new ProgramPreview(
      this.client,
    )).read();
    current();
    return { image, scene: this.state.currentScene };
  }
  refresh(): Promise<void> {
    if (!this.state.connected) return Promise.resolve();
    this.refreshRequested = true;
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      do {
        this.refreshRequested = false;
        await this.readState();
      } while (this.refreshRequested && this.state.connected && !this.closing);
    })().finally(() => {
      this.refreshing = undefined;
    });
    return this.refreshing;
  }
  private async streamClock(
    client: ObsRequests = this.client,
    requests: readonly string[] = this.state.availableRequests,
  ) {
    if (this.external || !requests.includes("streamClock")) return;
    try {
      return Schema.decodeUnknownSync(ObsStreamClockSchema)(
        await client.call("streamClock"),
      );
    } catch {
      // Unavailable clock: show unknown, never the
      // frame-derived OBS duration (inflated by Enhanced Broadcasting tracks).
      return undefined;
    }
  }
  // A pending inventory must neither block nor overwrite a newer status.
  // Stream events invalidate in-flight reads even before the next status arrives.
  private beginOutputRead() {
    const attempt = this.connectionAttempt;
    const revision = this.outputRevision;
    const read = ++this.outputRead;
    return () => {
      if (
        this.closing ||
        !this.state.connected ||
        attempt !== this.connectionAttempt ||
        revision !== this.outputRevision ||
        read < this.appliedOutputRead
      )
        return false;
      this.appliedOutputRead = read;
      return true;
    };
  }
  /** A reviewed command must not wait for the scene/audio refresh loop to drain. */
  async refreshOutput() {
    if (this.closing || !this.state.connected) return;
    const accept = this.beginOutputRead();
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        Promise.all([
          this.client.call("GetStreamStatus"),
          this.streamClock(),
        ]).catch(() => undefined),
        new Promise<undefined>((resolve) => {
          deadline = setTimeout(() => resolve(undefined), 2000);
        }),
      ]);
      if (!accept()) return;
      const [stream, clock] = result ?? [];
      const live = stream?.outputActive;
      if (typeof live !== "boolean" || (clock && live !== clock.active)) {
        this.observedOutput = false;
        this.state.streamObservationId = undefined;
        this.changed();
        return;
      }
      this.observeStream(live, clock, stream?.outputReconnecting);
      const observation = {
        live,
        sessionId: this.state.streamSessionId,
        observationId: this.state.streamObservationId,
      };
      this.changed();
      return observation;
    } finally {
      clearTimeout(deadline);
    }
  }
  private observeStream(
    streaming: boolean,
    clock: typeof ObsStreamClockSchema.Type | undefined,
    reconnecting = false,
  ) {
    if (this.external) {
      this.externalReconnecting = reconnecting;
      if (!reconnecting)
        this.externalShowId = streaming
          ? (this.externalShowId ?? randomUUID())
          : undefined;
    }
    // Without a bridge clock, continuity is only known while this controller
    // keeps observing one connected output without stream events or errors.
    this.state.streamObservationId =
      streaming && clock?.active !== false
        ? (this.observedOutput &&
            !this.state.error &&
            this.state.streamObservationId) ||
          randomUUID()
        : undefined;
    this.state.streaming = streaming;
    this.state.streamSessionId =
      streaming && clock?.active ? clock.sessionId : undefined;
    this.state.streamDurationMs = !streaming
      ? 0
      : clock?.active
        ? clock.durationMs
        : undefined;
    this.observedOutput = true;
  }
  private async readSnapshot(client: ObsRequests, requests: readonly string[]) {
    const outputs = Promise.all([
      client.call("GetStreamStatus"),
      client.call("GetRecordStatus"),
      this.streamClock(client, requests),
      // OBS Studio advertises this even when replay is disabled and then
      // rejects the read. External replay commands perform their own preflight.
      !this.external && requests.includes("GetReplayBufferStatus")
        ? client.call("GetReplayBufferStatus")
        : undefined,
    ]).then(([stream, record, clock, replay]) => ({
      streaming: obsBoolean(stream.outputActive),
      reconnecting: stream.outputReconnecting === true,
      recording: obsBoolean(record.outputActive),
      recordingPaused: record.outputPaused === true,
      replayActive: replay?.outputActive === true,
      droppedFrames: Number.isFinite(stream.outputSkippedFrames)
        ? stream.outputSkippedFrames
        : undefined,
      totalFrames: Number.isFinite(stream.outputTotalFrames)
        ? stream.outputTotalFrames
        : undefined,
      clock,
    }));
    if (this.outputOnly) return { output: await outputs };
    const [scenes, inputs, output, stats] = await Promise.all([
      client.call("GetSceneList"),
      this.external ? undefined : client.call("GetInputList"),
      outputs,
      client.call("GetStats"),
    ]);
    if (this.external && !scenes.currentProgramSceneUuid)
      throw new ExternalConnectionError(
        "OBS did not provide scene IDs. Update OBS Studio and reconnect.",
        false,
      );
    const program = Schema.decodeUnknownSync(obsLifecycleSchemas.sceneSnapshot)(
      scenes,
    );
    if (
      !scenes.scenes.some(
        (scene) =>
          scene.sceneName === program.currentProgramSceneName &&
          scene.sceneUuid === program.currentProgramSceneUuid,
      )
    )
      throw new Error(
        "The current program scene is unavailable. Refresh the scene list.",
      );
    const sceneNames = scenes.scenes.map((scene) => obsName(scene.sceneName));
    const scene = {
      sceneName: program.currentProgramSceneName,
      sceneUuid: program.currentProgramSceneUuid,
    };
    // Only native production owns the live mixer, overlays and preview.
    // The external automation catalog reads selected resources on demand.
    if (this.external) {
      if (!Number.isFinite(stats.activeFps) || !Number.isFinite(stats.cpuUsage))
        throw new ExternalConnectionError(
          "OBS did not return valid production statistics.",
        );
      return {
        output,
        scene,
        inventory: {
          scenes: sceneNames,
          currentScene: scene.sceneName,
          fps: stats.activeFps,
          cpu: stats.cpuUsage,
        },
      };
    }
    if (!inputs)
      throw new Error("The production engine did not return its inputs.");
    const audio = await readInventory(inputs.inputs, async (input) => {
      const name = obsName(input.inputName);
      const [mute, volume] = await Promise.allSettled([
        client.call("GetInputMute", { inputName: name }),
        client.call("GetInputVolume", { inputName: name }),
      ]);
      // Video-only inputs reject these reads. Settle both before the next batch.
      if (mute.status !== "fulfilled" || volume.status !== "fulfilled") return;
      return {
        name,
        muted: mute.value.inputMuted,
        volume: volume.value.inputVolumeMul,
      };
    });
    const find = this.scenePlacements(sceneNames, client);
    const browsers = inputs.inputs.filter(
      (input) => input.inputKind === "browser_source",
    );
    const overlaySources = await readInventory(
      browsers,
      async (input): Promise<ObsOverlaySource | undefined> => {
        const inputName = obsName(input.inputName);
        const settings = await client.call("GetInputSettings", { inputName });
        const identity = this.identifySource(settings.inputSettings.url);
        if (!identity) return;
        const placements = await this.placements(sceneNames, inputName, find);
        return {
          inputName,
          ...identity,
          scenes: [
            ...new Set(placements.map((placement) => placement.sceneName)),
          ],
          placements,
        };
      },
    );
    return {
      output,
      browserPreviews: new Set(
        browsers
          .map((input) => input.inputUuid)
          .filter((uuid): uuid is string => typeof uuid === "string" && !!uuid),
      ),
      scene,
      inventory: {
        scenes: sceneNames,
        currentScene: program.currentProgramSceneName,
        inputs: audio.filter((input) => input !== undefined),
        sceneSaveFailed: stats.sceneSaveFailed === true,
        sourceCount: inputs.inputs.length,
        sources: inputs.inputs
          .filter(
            (input) =>
              visualSourceKind(input.inputKind) &&
              typeof input.inputUuid === "string" &&
              typeof input.inputName === "string",
          )
          .map((input) => ({
            inputUuid: input.inputUuid,
            inputName: input.inputName,
          })),
        fps: stats.activeFps,
        cpu: stats.cpuUsage,
        overlaySources: overlaySources.filter((source) => source !== undefined),
      },
    };
  }

  private applySnapshot(
    snapshot: Awaited<ReturnType<ObsController["readSnapshot"]>>,
    acceptOutput: boolean,
    conditionRevision: number | undefined,
  ) {
    const { output, inventory, scene } = snapshot;
    if (snapshot.browserPreviews)
      this.browserPreviews = snapshot.browserPreviews;
    // A refresh started before a cue cannot overwrite its guard readings.
    if (
      this.lifecycle &&
      this.lifecycle.conditionRevision === conditionRevision
    ) {
      if (scene) this.lifecycle.scene = scene;
      if (acceptOutput) this.lifecycle.streaming = output.streaming;
      this.lifecycle.recording = output.recording;
    }
    if (acceptOutput)
      this.observeStream(output.streaming, output.clock, output.reconnecting);
    Object.assign(this.state, inventory, {
      recording: output.recording,
      recordingPaused: output.recordingPaused,
      replayActive: output.replayActive,
      droppedFrames: output.droppedFrames,
      totalFrames: output.totalFrames,
      error: null,
    });
  }

  private async readState() {
    const attempt = this.connectionAttempt;
    const conditionRevision = this.lifecycle?.conditionRevision;
    const acceptOutput = this.beginOutputRead();
    try {
      const current = this.captureConnection();
      const client = beforeEachObsMutation(this.client, {
        checkConnection: current,
      });
      const snapshot = await this.readSnapshot(
        client,
        this.state.availableRequests,
      );
      current();
      const accepted = acceptOutput();
      if (!accepted && this.outputOnly) return;
      this.applySnapshot(snapshot, accepted, conditionRevision);
      this.changed();
    } catch (e) {
      if (
        attempt === this.connectionAttempt &&
        !this.closing &&
        this.state.connected
      ) {
        this.state.error = this.external
          ? "Could not refresh OBS. Check the connection and retry."
          : (e as Error).message;
        this.changed();
      }
    }
  }
  async overlayReferences(overlayId: string, hostId: string) {
    if (!this.state.connected)
      throw new Error("The production engine is offline");
    const current = this.captureConnection();
    const client = this.production.client;
    const inputs = await client.call("GetInputList");
    const matches = await Promise.all(
      inputs.inputs
        .filter((input) => input.inputKind === "browser_source")
        .map(async (input) => {
          const inputName = obsName(input.inputName);
          // A failed lookup must block retirement instead of silently reporting no references.
          const settings = await client.call("GetInputSettings", {
            inputName,
          });
          const source = this.identifySource(settings.inputSettings.url);
          return source?.hostId === hostId && source.overlayId === overlayId
            ? inputName
            : null;
        }),
    );
    current();
    return matches.filter((name): name is string => name !== null);
  }
  private async overlayRemoval(
    input: ApiInput<"/api/obs/remove-placement"> | ApiInput<"/api/obs/detach">,
    hostId: string,
  ) {
    const checkConnection = () => {
      if (
        this.closing ||
        !this.state.connected ||
        input.connectionToken !== this.connectionToken()
      )
        throw new Error(
          "The engine connection changed. Refresh scenes and review this removal again.",
        );
    };
    checkConnection();
    const references = await this.overlayReferences(input.overlayId, hostId);
    checkConnection();
    if (!references.includes(input.inputName))
      throw new Error(
        "This source no longer belongs to this overlay. Refresh its references.",
      );
    const checkProgram =
      "expectedCurrent" in input
        ? async () => {
            checkConnection();
            const program = await this.client.call("GetCurrentProgramScene");
            if (
              (obsName(program.sceneName) === input.sceneName) !==
              input.expectedCurrent
            )
              throw new Error(
                "The current scene changed. Refresh scenes and review this placement again.",
              );
          }
        : undefined;
    return beforeEachObsMutation(this.client, {
      checkConnection,
      beforeMutation: checkProgram,
    });
  }
  async detachOverlay(input: ApiInput<"/api/obs/detach">, hostId: string) {
    return this.scheduleInstallation(async () => {
      const client = await this.overlayRemoval(input, hostId);
      const { inputName } = input;
      if (input.unusedOnly) {
        const scenes = await client.call("GetSceneList");
        if (
          (
            await this.placements(
              scenes.scenes.map((scene) => obsName(scene.sceneName)),
              inputName,
            )
          ).length
        )
          throw new Error(
            "This source is now used by a scene. Refresh its placements before removing it.",
          );
      }
      await removeDirectComposition(client, inputName);
      await client.call("RemoveInput", { inputName });
      await this.refresh();
    });
  }
  async removePlacement(
    input: ApiInput<"/api/obs/remove-placement">,
    hostId: string,
  ) {
    return this.scheduleInstallation(async () => {
      if (!Number.isSafeInteger(input.sceneItemId) || input.sceneItemId < 0)
        throw new Error("Invalid placement");
      const client = await this.overlayRemoval(input, hostId);
      const scenes = await client.call("GetSceneList");
      const placements = await this.placements(
        scenes.scenes.map((scene) => obsName(scene.sceneName)),
        input.inputName,
      );
      const placement = placements.find(
        (item) =>
          item.sceneName === input.sceneName &&
          item.containerName === input.containerName &&
          item.sceneItemId === input.sceneItemId,
      );
      if (!placement)
        throw new Error(
          "This placement changed. Refresh its scenes and try again.",
        );
      if (!placement.removable)
        throw new Error(
          `This placement is shared through ${placement.containerName}. Edit the nested scene or group to change its shared contents.`,
        );
      const scene = scenes.scenes.find(
        (scene) => scene.sceneName === placement.containerName,
      );
      // Only scenes own direct compositions. For a unique group placement
      // use the reviewed group name and leave the parent scene untouched.
      if (scene) {
        if (typeof scene.sceneUuid !== "string")
          throw new Error(
            "This scene changed. Refresh its placements before removing it.",
          );
        await removeDirectComposition(client, input.inputName, {
          sceneName: placement.containerName,
          sceneUuid: scene.sceneUuid,
          sceneItemId: placement.sceneItemId,
        });
      }
      await client.call("RemoveSceneItem", {
        sceneName: placement.containerName,
        sceneItemId: placement.sceneItemId,
      });
      await this.refresh();
    });
  }
  automationRequest(request: AutomationObsRequest, signal?: AbortSignal) {
    const generation = this.connectionAttempt;
    const requestType = request.requestType;
    const check = () => {
      if (
        this.closing ||
        !this.state.connected ||
        generation !== this.connectionAttempt
      )
        throw new ObsAutomationError(
          "failure",
          "This request is unavailable because the engine connection changed. Retry the connection first.",
        );
      if (!this.state.availableRequests.includes(requestType))
        throw new ObsAutomationError(
          "failure",
          "This request is unavailable. Refresh or update stream3.",
        );
    };
    return isCustomObsRequest(request)
      ? this.customRequests.execute(
          Schema.decodeUnknownSync(ObsCustomRequestSchema)(request),
          check,
          signal,
        )
      : executeReviewedObsRequest(this.client, request, check, signal);
  }
  /** A fresh request-scoped read, fenced to one production engine session. No settings/cache mutations. */
  async automationRead(
    operation: AutomationObsRead,
    signal?: AbortSignal,
  ): Promise<AutomationRuntimeFields> {
    const attempt = this.connectionAttempt;
    const check = () => {
      if (signal?.aborted) throw new Error("Production read cancelled.");
      if (!this.state.connected || this.connectionAttempt !== attempt)
        throw new Error(
          "Engine connection changed. Run the read again for fresh state.",
        );
    };
    if (signal?.aborted) throw new Error("Production read cancelled.");
    if (!this.state.connected) {
      if (operation.type === "status")
        return {
          connected: false,
          streaming: null,
          recording: null,
          recording_paused: null,
          observed_at: Date.now(),
        };
      throw new Error(
        "The production engine is offline. Retry the connection before reading its state.",
      );
    }
    if (operation.type === "item-properties") {
      const result = await this.itemProperties.execute(
        operation.scene,
        operation.name,
        () => {
          check();
          if (this.closing)
            throw new Error("The production engine is closing.");
        },
        (request) => this.state.availableRequests.includes(request),
        signal,
      );
      return {
        ...result,
        group_children: result.group_children.map((child) => ({ ...child })),
      };
    }
    let fields: AutomationFields;
    switch (operation.type) {
      case "input-meter": {
        if (!operation.name.trim()) throw Error("Choose an input to read.");
        const { peaks, observedAt } = await this.meters();
        check();
        const peak = peaks.get(operation.name);
        return {
          name: operation.name,
          peak: peak ?? null,
          observed_at: peak === undefined ? null : observedAt,
        };
      }
      case "video-settings": {
        const video = await this.client.call("GetVideoSettings");
        if (
          !Number.isFinite(video.baseWidth) ||
          !Number.isFinite(video.baseHeight) ||
          video.baseWidth <= 0 ||
          video.baseHeight <= 0
        )
          throw new Error(
            "The production engine returned invalid canvas dimensions",
          );
        fields = { width: video.baseWidth, height: video.baseHeight };
        break;
      }
      case "status": {
        const [stream, recording] = await Promise.all([
          this.client.call("GetStreamStatus"),
          this.client.call("GetRecordStatus"),
        ]);
        fields = {
          connected: true,
          streaming: obsBoolean(stream.outputActive),
          recording: obsBoolean(recording.outputActive),
          recording_paused: obsBoolean(recording.outputPaused),
        };
        break;
      }
      case "scene": {
        const scene = await this.client.call("GetCurrentProgramScene");
        fields = { scene: obsName(scene.sceneName) };
        break;
      }
      case "mute": {
        if (!operation.name.trim()) throw new Error("Choose an input to read.");
        const input = await this.client.call("GetInputMute", {
          inputName: operation.name,
        });
        fields = { name: operation.name, muted: obsBoolean(input.inputMuted) };
        break;
      }
      case "visibility":
      case "transform": {
        if (!operation.scene.trim() || !operation.name.trim())
          throw new Error("Choose a scene and source to read.");
        const item = await this.client.call("GetSceneItemId", {
          sceneName: operation.scene,
          sourceName: operation.name,
        });
        check();
        const request = {
          sceneName: operation.scene,
          sceneItemId: item.sceneItemId,
        };
        if (operation.type === "visibility") {
          const visibility = await this.client.call(
            "GetSceneItemEnabled",
            request,
          );
          fields = {
            scene: operation.scene,
            name: operation.name,
            visible: obsBoolean(visibility.sceneItemEnabled),
          };
        } else {
          const { sceneItemTransform } = await this.client.call(
            "GetSceneItemTransform",
            request,
          );
          const transform = readTransform(sceneItemTransform);
          fields = {
            scene: operation.scene,
            name: operation.name,
            x: transform.positionX,
            y: transform.positionY,
            scale_x: transform.scaleX,
            scale_y: transform.scaleY,
            rotation: transform.rotation,
            width: transform.width,
            height: transform.height,
          };
        }
        break;
      }
      default:
        return unreachable(operation);
    }
    check();
    return { ...fields, observed_at: Date.now() };
  }
  async automationCommand(
    operation: AutomationObsOperation,
    signal?: AbortSignal,
    prepare?: (plan: ObsPreparedPlan) => Promise<void>,
    selectionDraw?: number,
  ): Promise<AutomationFields | void> {
    if (
      this.external &&
      operation.type === "input-file" &&
      /^(?![a-z]:[\\/])[a-z][a-z0-9+.-]*:/i.test(operation.path.trim())
    )
      throw new ObsAutomationError(
        "failure",
        "Use a file path on the OBS computer. URL imports require the built-in production engine.",
      );
    if (
      operation.type === "mute" ||
      operation.type === "source" ||
      operation.type === "input-text" ||
      operation.type === "input-url" ||
      operation.type === "input-file"
    ) {
      return this.sourceStateCommand(operation, signal, prepare);
    }
    if (
      operation.type === "transform" ||
      operation.type === "flip" ||
      operation.type === "rotate" ||
      operation.type === "color-source" ||
      operation.type === "hide-sources" ||
      operation.type === "random-source-visible" ||
      operation.type === "filter" ||
      operation.type === "filter-state" ||
      operation.type === "hide-filters" ||
      operation.type === "random-filter-state"
    ) {
      const attempt = this.connectionAttempt;
      const requests =
        operation.type === "filter"
          ? ["SetSourceFilterEnabled"]
          : operation.type === "filter-state" ||
              operation.type === "hide-filters" ||
              operation.type === "random-filter-state"
            ? [
                "GetSceneList",
                "GetSourceFilterList",
                "GetSourceFilter",
                "SetSourceFilterEnabled",
                ...(operation.target.type === "source"
                  ? ["GetSceneItemList"]
                  : []),
              ]
            : operation.type === "hide-sources" ||
                operation.type === "random-source-visible"
              ? [
                  "GetSceneList",
                  "GetSceneItemList",
                  "GetSceneItemSource",
                  "SetSceneItemEnabled",
                  ...(operation.target.type === "group"
                    ? ["GetGroupSceneItemList"]
                    : []),
                ]
              : operation.type === "color-source"
                ? [
                    "GetSceneItemId",
                    "GetSceneItemSource",
                    "GetInputSettings",
                    "SetInputSettings",
                  ]
                : [
                    "GetSceneItemId",
                    "SetSceneItemTransform",
                    ...(operation.type === "flip" ||
                    (operation.type === "rotate" &&
                      operation.mode === "relative")
                      ? ["GetSceneItemTransform"]
                      : []),
                  ];
      return this.sourceCommands.execute(
        operation,
        () => {
          if (
            this.closing ||
            !this.state.connected ||
            this.connectionAttempt !== attempt
          )
            throw new Error("Engine connection changed.");
          if (
            requests.some(
              (request) => !this.state.availableRequests.includes(request),
            )
          )
            throw new Error(
              "The production engine does not support the required source requests.",
            );
        },
        signal,
        prepare,
        selectionDraw,
      );
    }
    if (operation.type === "stream-state" && !this.external)
      throw new ObsAutomationError(
        "failure",
        "Use the broadcast service to change streaming.",
      );
    if (
      operation.type === "stream-state" ||
      operation.type === "replay" ||
      operation.type === "scene" ||
      operation.type === "audio-track" ||
      operation.type === "record-pause" ||
      operation.type === "record-chapter" ||
      operation.type === "screenshot" ||
      operation.type === "media"
    ) {
      return this.mediaCommand(operation, signal);
    }
    if (!this.state.connected)
      throw new Error(
        "The production engine is offline. Retry the connection before running this action.",
      );
    const attempt = this.connectionAttempt;
    const check = () => {
      if (signal?.aborted)
        throw new Error(
          "Production action canceled. Check the production engine before retrying.",
        );
      if (!this.state.connected || this.connectionAttempt !== attempt)
        throw new Error(
          "Engine connection changed. Check the production engine before retrying.",
        );
    };
    check();
    switch (operation.type) {
      case "audio-balance":
        await this.client.call("SetInputAudioBalance", {
          inputName: operation.name,
          inputAudioBalance: operation.balance,
        });
        check();
        return { confirmed: true };
      case "audio-sync":
        await this.client.call("SetInputAudioSyncOffset", {
          inputName: operation.name,
          inputAudioSyncOffset: operation.milliseconds,
        });
        check();
        return { confirmed: true };
      case "studio-mode":
        await this.client.call("SetStudioModeEnabled", {
          studioModeEnabled: operation.enabled,
        });
        check();
        return { confirmed: true };
      case "browser-refresh": {
        const input = await this.client.call("GetInputSettings", {
          inputName: operation.name,
        });
        check();
        if (input.inputKind !== "browser_source")
          throw new Error("Select a browser source to refresh.");
        await this.client.call("PressInputPropertiesButton", {
          inputName: operation.name,
          propertyName: "refreshnocache",
        });
        check();
        return { confirmed: true };
      }
      default:
        return this.command(operation, signal);
    }
  }
  private sourceStateCommand(
    operation: Extract<
      AutomationObsOperation,
      { type: "mute" | "source" | "input-text" | "input-url" | "input-file" }
    >,
    signal?: AbortSignal,
    prepare?: (plan: ObsPreparedPlan) => Promise<void>,
    manualMute = false,
  ) {
    const attempt = this.connectionAttempt;
    return this.sourceCommands.execute(
      operation,
      () => {
        if (
          this.closing ||
          !this.state.connected ||
          this.connectionAttempt !== attempt
        )
          throw new Error("Engine connection changed.");
      },
      signal,
      prepare,
      undefined,
      manualMute,
    );
  }
  private async mediaCommand(
    operation: Parameters<ObsMediaCommands["execute"]>[0],
    signal?: AbortSignal,
    expectedStream?: Extract<
      ObsOperation,
      { type: "stream" }
    >["expectedStream"],
  ) {
    const attempt = this.connectionAttempt;
    const revision = this.outputRevision;
    const review =
      expectedStream &&
      (async () => {
        const clock = await this.streamClock();
        if (
          this.state.error ||
          revision !== this.outputRevision ||
          (expectedStream.observationId !== undefined &&
            (!this.observedOutput ||
              expectedStream.observationId !==
                this.state.streamObservationId)) ||
          (clock && !clock.active) ||
          (clock?.sessionId ?? null) !== expectedStream.sessionId
        )
          throw new ObsAutomationError(
            "failure",
            "The stream changed. Refresh and review the stream again.",
          );
      });
    let stream: EngineResults["GetStreamStatus"] | undefined;
    const result = await this.mediaCommands.execute(
      operation,
      () => {
        if (
          this.closing ||
          !this.state.connected ||
          this.connectionAttempt !== attempt
        )
          throw new Error(
            "The engine connection changed. Retry the connection before running this action.",
          );
        if (
          (operation.type === "stream-stop" ||
            operation.type === "stream-state") &&
          [
            "GetStreamStatus",
            operation.type === "stream-state" && operation.streaming
              ? "StartStream"
              : "StopStream",
          ].some((request) => !this.state.availableRequests.includes(request))
        )
          throw new ObsAutomationError(
            "failure",
            "The production engine does not support the required streaming requests. Refresh or update stream3.",
          );
        if (
          operation.type === "record-chapter" &&
          !this.state.availableRequests.includes("CreateRecordChapter")
        )
          throw new ObsAutomationError(
            "failure",
            "The production engine does not support recording chapters. Update stream3.",
          );
      },
      signal,
      review,
      (status) => {
        stream = status;
      },
    );
    if (
      stream &&
      !this.closing &&
      this.state.connected &&
      this.connectionAttempt === attempt
    ) {
      // A pending inventory must not overwrite a newer confirmed observation.
      this.outputRevision++;
      this.observeStream(
        stream.outputActive,
        undefined,
        stream.outputReconnecting,
      );
      this.changed();
    }
    return result;
  }
  async command(c: ObsOperation, signal?: AbortSignal) {
    if (!this.state.connected)
      throw new Error(
        "The production engine is offline. Retry the connection in Capture & devices.",
      );
    switch (c.type) {
      case "scene":
        await this.automationCommand(c, signal);
        return;
      case "mute":
        await this.sourceStateCommand(c, signal, undefined, true);
        return;
      case "volume":
        await this.client.call("SetInputVolume", {
          inputName: c.name,
          inputVolumeMul: c.value,
        });
        break;
      case "stream":
        if (c.value)
          throw new Error("Use the broadcast service to start streaming.");
        await this.mediaCommand(
          { type: "stream-stop" },
          signal,
          c.expectedStream,
        );
        return;
      case "record": {
        const check = this.captureConnection();
        const state = await this.client.call("GetRecordStatus");
        check();
        if (c.value !== state.outputActive) {
          signal?.throwIfAborted();
          await this.client.call(c.value ? "StartRecord" : "StopRecord");
          check();
        }
        await this.waitForOutput("GetRecordStatus", c.value);
        break;
      }
      default:
        return unreachable(c);
    }
    await this.refresh();
  }
  async waitForOutput(
    request: "GetRecordStatus" | "GetStreamStatus",
    active: boolean,
  ) {
    const check = this.captureConnection();
    for (let i = 0; i < 80; i++) {
      check();
      const status = await this.client.call(request);
      check();
      if (status.outputActive === active) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(
      "The production engine acknowledged the request but did not confirm the output state. Refresh before trying again.",
    );
  }
  private async checkSourceCanvas(
    overlay: Overlay,
    inputs: readonly Record<string, unknown>[],
    client: ObsRequests = this.client,
  ) {
    if (!sourceBindings(overlay, inputs).length) return;
    const video = await client.call("GetVideoSettings");
    if (
      video.baseWidth !== overlay.width ||
      video.baseHeight !== overlay.height
    )
      throw new Error(
        "Set the base canvas to 1920 × 1080 before using source layers.",
      );
  }
  async publishSources(
    overlay: Overlay,
    hostId: string,
    beforeMutation?: () => Promise<void>,
  ) {
    return this.scheduleInstallation(async (session) => {
      const client = beforeMutation
        ? beforeFirstObsMutation(session, beforeMutation)
        : session;
      // Validate bindings even before the overlay has been installed.
      const { inputs } = await client.call("GetInputList");
      await this.checkSourceCanvas(overlay, inputs, client);
      for (const inputName of await this.overlayReferences(overlay.id, hostId))
        await this.syncSourceComposition(inputName, overlay, client);
    });
  }
  private async syncSourceComposition(
    inputName: string,
    overlay: Overlay,
    client: ObsRequests = this.client,
  ) {
    const { inputSettings } = await client.call("GetInputSettings", {
      inputName,
    });
    if (!compositionMarker(inputSettings) && !overlayHasObsSources(overlay))
      return;
    const { scenes } = await client.call("GetSceneList");
    const names = scenes.map((scene) => obsName(scene.sceneName));
    const find = this.scenePlacements(names, client);
    const placements = (
      await Promise.all(names.map((name) => find(name, inputName)))
    ).flat();
    if (placements.some((item) => !names.includes(item.containerName)))
      throw new Error(
        "Move the overlay Browser Source out of groups before publishing sources. Nested scenes are supported.",
      );
    const unique = [
      ...new Map(
        placements.map((item) => [
          `${item.containerName}/${item.sceneItemId}`,
          item,
        ]),
      ).values(),
    ];
    // Check outer transforms across every destination before changing native items.
    for (const placement of unique) {
      const { sceneItemTransform } = await client.call(
        "GetSceneItemTransform",
        {
          sceneName: placement.containerName,
          sceneItemId: placement.sceneItemId,
        },
      );
      directPlacementProjection(overlay, sceneItemTransform);
    }
    for (const placement of unique) {
      const scene = scenes.find(
        (scene) => scene.sceneName === placement.containerName,
      );
      if (typeof scene?.sceneUuid !== "string")
        throw new Error(
          "The production engine did not confirm the destination scene identity.",
        );
      await reconcileComposition(client, inputName, overlay, {
        sceneName: placement.containerName,
        sceneUuid: scene.sceneUuid,
        sceneItemId: placement.sceneItemId,
      });
    }
    await pruneDirectComposition(client, inputName);
  }
  async installOverlay(options: OverlayInstall) {
    // Serialize installation so repeated clicks from different editors cannot duplicate sources.
    return this.scheduleInstallation((client) =>
      this.performInstallation(options, client),
    );
  }
  private async performInstallation(
    { url, overlay, sceneName, createScene }: OverlayInstall,
    client: ObsRequests,
  ) {
    const [scenes, inputs] = await Promise.all([
      client.call("GetSceneList"),
      client.call("GetInputList"),
    ]);
    await this.checkSourceCanvas(overlay, inputs.inputs, client);
    const sceneNames = scenes.scenes.map((scene) => obsName(scene.sceneName));
    if (!sceneNames.includes(sceneName) && !createScene)
      throw new Error("The scene no longer exists. Choose a scene again.");
    const browserSources = await Promise.all(
      inputs.inputs
        .filter((input) => input.inputKind === "browser_source")
        .map(async (input) => {
          const inputName = obsName(input.inputName);
          const { inputSettings } = await client.call("GetInputSettings", {
            inputName,
          });
          return { inputName, settings: inputSettings };
        }),
    );
    const existing = browserSources.find((source) =>
      sameOverlayUrl(source.settings.url, url),
    );
    if (!existing && inputs.inputs.length >= productionLimits.sources)
      throw new Error("Remove an unused source before adding an overlay.");
    if (!sceneNames.includes(sceneName)) {
      if (sceneNames.length >= productionLimits.scenes)
        throw new Error("Remove an unused scene before adding another.");
      await client.call("CreateScene", { sceneName });
      sceneNames.push(sceneName);
    }
    let inputName: string;
    let reused = Boolean(existing);
    const occupied = new Set([
      ...inputs.inputs.map((input) => obsName(input.inputName)),
      ...sceneNames,
    ]);
    const availableName = () => {
      const base = `stream3 | ${overlay.name}`;
      let candidate = base;
      let suffix = 2;
      while (occupied.has(candidate)) candidate = `${base} (${suffix++})`;
      return candidate;
    };
    if (existing) {
      inputName = existing.inputName;
      const settings = { url, width: overlay.width, height: overlay.height };
      if (
        Object.entries(settings).some(
          ([key, value]) => existing.settings[key] !== value,
        )
      )
        await client.call("SetInputSettings", {
          inputName,
          inputSettings: settings,
          overlay: true,
        });
      const currentScenes = await client.call("GetSceneList");
      const find = this.scenePlacements(
        currentScenes.scenes.map((scene) => obsName(scene.sceneName)),
        client,
      );
      if (!(await find(sceneName, inputName)).length)
        await client.call("CreateSceneItem", {
          sceneName,
          sourceName: inputName,
          sceneItemEnabled: true,
        });
    } else {
      inputName = availableName();
      await client.call("CreateInput", {
        sceneName,
        inputName,
        inputKind: "browser_source",
        inputSettings: {
          url,
          width: overlay.width,
          height: overlay.height,
          shutdown: false,
          reroute_audio: false,
        },
        sceneItemEnabled: true,
      });
    }
    await this.syncSourceComposition(inputName, overlay, client);
    await this.refresh();
    return { sceneName, inputName, reused };
  }
  async close() {
    this.lifetime.abort();
    this.password = undefined;
    this.lifecycle = undefined;
    for (const remove of this.automationSubscriptions) remove();
    this.automationSubscriptions = [];
    clearInterval(this.timer);
    await this.client.disconnect();
    await this.connectionTail;
  }
}
