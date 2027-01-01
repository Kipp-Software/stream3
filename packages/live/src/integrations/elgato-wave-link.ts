import { observationLoop } from "../observation-loop.ts";
import { forkLiveConsumer } from "../activation.ts";
import { providerEndpoint } from "@stream3/providers/testing-transport";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import * as Schema from "effect/Schema";
import WebSocket from "ws";
import {
  WaveLinkConfigurationSchema,
  isAutomationValue,
  type WaveLinkConfiguration,
  type WaveLinkOperation,
  type AutomationInput,
  type AutomationRuntimeFields,
  type AutomationValue,
} from "@stream3/contracts";
import { workflow, external, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
export const waveLinkConfiguration = sqliteTable(
  "elgato_wave_link_configuration",
  {
    id: text().primaryKey(),
    revision: integer().notNull(),
    json: text({ mode: "json" }).$type<WaveLinkConfiguration>().notNull(),
  },
);
const problem = (message: string) => new RequestError(message, 409);
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw problem("Wave Link returned an invalid object");
  return value as Record<string, unknown>;
};
const list = (value: unknown) => {
  if (!Array.isArray(value) || value.length > 32)
    throw problem("Wave Link collections are limited to 32 entries");
  return value.map(record);
};
const string = (value: unknown) => {
  if (typeof value !== "string" || value.length > 512)
    throw problem("Wave Link returned invalid text");
  return value;
};
const number = (value: unknown, min = 0, max = 100) => {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    throw problem("Wave Link returned an invalid number");
  return value;
};
const boolean = (value: unknown) => {
  if (typeof value !== "boolean")
    throw problem("Wave Link returned an invalid state");
  return value;
};
const select = (
  values: Record<string, unknown>[],
  id: string,
  key = "identifier",
) => {
  const found = values.filter((value) => value[key] === id);
  if (found.length !== 1)
    throw problem("Select an available, unambiguous Wave Link resource ID");
  return found[0]!;
};
const tuple = (value: unknown) => {
  if (!Array.isArray(value) || value.length < 2 || value.length > 3)
    throw problem("Wave Link returned an invalid mixer");
  return [
    boolean(value[0]),
    number(value[1]),
    value.length === 3 ? boolean(value[2]) : false,
  ] as const;
};
const toggle = (state: "on" | "off" | "toggle", current: unknown) =>
  state === "toggle" ? !boolean(current) : state === "on";
const keys = new Set([
  "identifier",
  "name",
  "inputType",
  "isAvailable",
  "localMixer",
  "streamMixer",
  "filters",
  "filterID",
  "isActive",
  "pluginID",
  "outputs",
  "selectedOutput",
  "selectedLocalOutput",
  "selectedStreamOutput",
  "gain",
  "outputVolume",
  "balance",
  "isMicMuted",
  "isGainLocked",
  "isLowCutOn",
  "isClipGuardOn",
  "lowCutType",
  "isWaveLink",
  "isWaveXLR",
  "value",
  "property",
  "mixerID",
  "levelLeft",
  "levelRight",
]);
function project(value: unknown, depth = 0): unknown {
  if (depth > 6) throw problem("Wave Link data exceeds nesting bound");
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "string") return string(value);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) {
    if (value.length > 32)
      throw problem("Wave Link collection exceeds 32 entries");
    return value.map((item) => project(item, depth + 1));
  }
  return Object.fromEntries(
    Object.entries(record(value))
      .filter(([key]) => keys.has(key))
      .map(([key, item]) => [key, project(item, depth + 1)]),
  );
}
const publicValue = (value: unknown): AutomationValue => {
  const result = project(value);
  if (!isAutomationValue(result))
    throw problem(
      "Wave Link data exceeds automation payload bounds; select one resource",
    );
  return result;
};
type Pending = {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  clean: () => void;
};
/** Legacy Wave Link JSON-RPC owner. One local connection; no mutation replay. */
export const makeWaveLink = Effect.fn(function* (options: {
  orm: EffectSQLiteNodeDatabase;
  emit: (inputs: readonly AutomationInput[]) => Workflow<void>;
  socket?: (port: number) => WebSocket;
}) {
  const lock = Semaphore.makeUnsafe(1);
  let configuration: WaveLinkConfiguration = {
    enabled: false,
    port: 1824,
    meters: false,
  };
  let revision = 0;
  let socket: WebSocket | undefined;
  let connected = false;
  let closed = false;
  let halted = false;
  let retryAt = 0;
  let lastError = "";
  let sequence = 0;
  const pending = new Map<number, Pending>();
  const inputs: AutomationInput[] = [];
  const enqueue = (
    name: string,
    identifier: string,
    mixerId: string,
    value: AutomationValue,
  ) => {
    if (inputs.length >= 128) {
      halt(
        "Wave Link intake exceeded 128 events; reconfigure after intake recovers",
      );
      return;
    }
    inputs.push({
      id: randomUUID(),
      type: "event",
      source: "elgato",
      event: `wave-link.${name}`,
      userId: "",
      fields: { identifier, mixerId, value },
    });
  };
  const disconnect = () => {
    const current = socket;
    socket = undefined;
    connected = false;
    for (const p of pending.values()) {
      p.clean();
      p.reject(
        problem(
          "Wave Link disconnected; a dispatched write may have an unknown outcome",
        ),
      );
    }
    pending.clear();
    current?.terminate();
  };
  function halt(message: string) {
    if (halted || closed) return;
    halted = true;
    lastError = message.slice(0, 1000);
    disconnect();
    inputs.push({
      id: randomUUID(),
      type: "event",
      source: "elgato",
      event: "wave-link.error",
      userId: "",
      fields: { identifier: "", mixerId: "", value: lastError },
    });
  }
  const rpc = (
    method: string,
    params: Record<string, unknown>,
    signal: AbortSignal,
  ) =>
    new Promise<unknown>((resolve, reject) => {
      const current = socket;
      if (
        !current ||
        current.readyState !== WebSocket.OPEN ||
        pending.size >= 16 ||
        current.bufferedAmount > 65536
      ) {
        reject(
          problem("Wave Link is disconnected or its request buffer is full"),
        );
        return;
      }
      if (signal.aborted) {
        reject(problem("Wave Link request cancelled before dispatch"));
        return;
      }
      const id = ++sequence;
      const finish = (error: Error) => {
        const p = pending.get(id);
        if (!p) return;
        pending.delete(id);
        p.clean();
        reject(error);
      };
      const abort = () =>
        finish(
          problem(
            "Wave Link request cancelled; a dispatched write may have an unknown outcome",
          ),
        );
      const timer = setTimeout(
        () =>
          finish(
            problem(
              "Wave Link response timed out; a dispatched write may have an unknown outcome",
            ),
          ),
        5000,
      );
      pending.set(id, {
        resolve,
        reject,
        clean: () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", abort);
        },
      });
      signal.addEventListener("abort", abort, { once: true });
      current.send(
        JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        (error) => {
          if (error)
            finish(problem("Wave Link send failed; outcome may be unknown"));
        },
      );
    });
  const event = (method: string, params: unknown) => {
    if (
      ![
        "inputMuteChanged",
        "inputNameChanged",
        "inputVolumeChanged",
        "outputMuteChanged",
        "outputVolumeChanged",
        "filterBypassStateChanged",
        "filterChanged",
        "filterAdded",
        "filterRemoved",
        "selectedOutputChanged",
        "outputSwitched",
        "microphoneConfigChanged",
        "realTimeChanges",
      ].includes(method)
    )
      return;
    const p = record(params);
    const id = typeof p.identifier === "string" ? string(p.identifier) : "";
    const mixer = typeof p.mixerID === "string" ? string(p.mixerID) : "";
    switch (method) {
      case "inputMuteChanged":
        enqueue("input-mute-changed", id, mixer, boolean(p.value));
        break;
      case "inputNameChanged":
        enqueue("input-name-changed", id, mixer, string(p.value));
        break;
      case "inputVolumeChanged":
        enqueue("input-volume-changed", id, mixer, number(p.value));
        break;
      case "outputMuteChanged":
        enqueue("output-mute-changed", id, mixer, boolean(p.value));
        break;
      case "outputVolumeChanged":
        enqueue("output-volume-changed", id, mixer, number(p.value));
        break;
      case "filterBypassStateChanged":
        enqueue("filter-bypass-changed", id, mixer, boolean(p.value));
        break;
      case "filterChanged":
        enqueue("filter-changed", id, mixer, {
          filterId: string(p.filterID),
          active: boolean(p.value),
        });
        break;
      case "filterAdded":
        enqueue("filter-added", id, mixer, publicValue(p.filter));
        break;
      case "filterRemoved":
        enqueue("filter-deleted", id, mixer, { filterId: string(p.filterID) });
        break;
      case "selectedOutputChanged":
        enqueue(
          "selected-output-changed",
          id,
          mixer,
          string(p.value ?? p.identifier),
        );
        break;
      case "outputSwitched":
        enqueue("output-switched", id, mixer, publicValue(p.value));
        break;
      case "microphoneConfigChanged": {
        const property = string(p.property);
        // The identity-based API reports normalized numeric state even though
        // its balance command accepts percentage points.
        const specialized = (() => {
          switch (property) {
            case "Microphone Mute":
              return {
                name: "microphone-mute-changed",
                value: boolean(p.value),
              };
            case "Microphone Gain":
              return {
                name: "microphone-gain-changed",
                value: number(p.value, 0, 1),
              };
            case "Microphone Output Volume":
              return {
                name: "microphone-output-volume-changed",
                value: number(p.value, 0, 1),
              };
            case "Microphone DirectMonitor Volume":
              return {
                name: "microphone-balance-changed",
                value: number(p.value, 0, 1) * 100,
              };
          }
        })();
        enqueue("microphone-setting-changed", id, mixer, {
          property,
          value: publicValue(p.value),
        });
        if (specialized)
          enqueue(specialized.name, id, mixer, specialized.value);
        break;
      }
      case "realTimeChanges":
        if (configuration.meters) {
          for (const input of list(p.MixerList))
            enqueue("input-level-changed", string(input.identifier), "", {
              left: number(input.levelLeft, 0, 1),
              right: number(input.levelRight, 0, 1),
            });
          for (const [key, mixerId] of [
            ["localMixer", "com.elgato.mix.local"],
            ["streamMixer", "com.elgato.mix.stream"],
          ] as const) {
            const v = record(p[key]);
            enqueue("output-level-changed", id, mixerId, {
              left: number(v.levelLeft, 0, 1),
              right: number(v.levelRight, 0, 1),
            });
          }
        }
        break;
    }
  };
  const connect = () => {
    if (
      socket ||
      closed ||
      halted ||
      !configuration.enabled ||
      retryAt > Date.now()
    )
      return;
    const current =
      options.socket?.(configuration.port) ??
      new WebSocket(
        providerEndpoint(`ws://127.0.0.1:${configuration.port}`, "wave-link"),
        {
          maxPayload: 262144,
          handshakeTimeout: 5000,
        },
      );
    socket = current;
    current.on("message", (data, isBinary) => {
      if (socket !== current || closed) return;
      try {
        const bytes = Array.isArray(data)
          ? Buffer.concat(data)
          : Buffer.isBuffer(data)
            ? data
            : Buffer.from(data);
        if (isBinary || bytes.length > 262144)
          throw problem("Wave Link sent an unsupported or oversized message");
        const message = record(JSON.parse(bytes.toString()));
        if (message.jsonrpc !== "2.0")
          throw problem("Wave Link sent an invalid JSON-RPC message");
        if (typeof message.id === "number") {
          const p = pending.get(message.id);
          if (!p) return;
          pending.delete(message.id);
          p.clean();
          if (message.error !== undefined)
            p.reject(problem("Wave Link rejected the request"));
          else if (!Object.hasOwn(message, "result"))
            p.reject(problem("Wave Link response has no result"));
          else p.resolve(message.result);
        } else if (typeof message.method === "string" && connected)
          event(message.method, message.params);
      } catch (error) {
        halt(
          error instanceof Error ? error.message : "Invalid Wave Link message",
        );
      }
    });
    current.on("error", (error) => {
      if (socket === current) lastError = error.message.slice(0, 1000);
    });
    current.on("close", () => {
      if (socket !== current) return;
      const wasConnected = connected;
      disconnect();
      retryAt = Date.now() + 3000;
      if (wasConnected) enqueue("disconnected", "", "", null);
    });
  };
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      closed = true;
      disconnect();
    }),
  );
  const row = (yield* options.orm.select().from(waveLinkConfiguration))[0];
  if (row) {
    try {
      configuration = Schema.decodeUnknownSync(WaveLinkConfigurationSchema)(
        row.json,
      );
    } catch {
      throw problem("Invalid saved Wave Link configuration");
    }
    revision = row.revision;
  }
  const flush = workflow(
    Effect.gen(function* () {
      if (inputs.length) {
        const batch = inputs.slice();
        yield* options.emit(batch);
        inputs.splice(0, batch.length);
      }
    }),
  );
  const { runObservers, wakeObservers } = observationLoop(
    () => configuration.enabled || inputs.length > 0,
  );
  yield* runObservers(
    lock
      .withPermits(1)(
        workflow(
          Effect.gen(function* () {
            yield* flush;
            connect();
            if (socket?.readyState === WebSocket.OPEN && !connected) {
              const current = socket;
              const info = record(
                yield* external((signal) =>
                  rpc("getApplicationInfo", {}, signal),
                ),
              );
              if (socket !== current) return;
              if (info.appID !== "egwl")
                throw problem("The endpoint is not legacy Elgato Wave Link");
              connected = true;
              lastError = "";
              enqueue("connected", "", "", null);
            }
          }),
        ),
      )
      .pipe(
        Effect.catch((error) =>
          Effect.sync(() => {
            lastError = error.message.slice(0, 1000);
            if (!inputs.length) {
              disconnect();
              retryAt = Date.now() + 3000;
            }
          }),
        ),
        Effect.andThen(Effect.sleep(100)),
      ),
  ).pipe(forkLiveConsumer("Wave Link observations"));
  const execute = (
    operation: WaveLinkOperation,
  ): Workflow<AutomationRuntimeFields> =>
    workflow(
      lock.withPermits(1)(
        Effect.gen(function* () {
          if (closed) throw problem("Wave Link owner is closed");
          if (operation.type === "wave-link-configure") {
            if (inputs.length)
              throw problem(
                "Wait for Wave Link events to drain before reconfiguring",
              );
            return yield* Effect.uninterruptible(
              workflow(
                Effect.gen(function* () {
                  const next = yield* options.orm.transaction((tx) =>
                    workflow(
                      Effect.gen(function* () {
                        const current = (yield* tx
                          .select()
                          .from(waveLinkConfiguration)
                          .where(eq(waveLinkConfiguration.id, "primary")))[0];
                        if (
                          (current?.revision ?? 0) !==
                          operation.expectedRevision
                        )
                          throw problem(
                            "Wave Link configuration changed; refresh the revision",
                          );
                        const next = operation.expectedRevision + 1;
                        yield* tx
                          .insert(waveLinkConfiguration)
                          .values({
                            id: "primary",
                            revision: next,
                            json: operation.configuration,
                          })
                          .onConflictDoUpdate({
                            target: waveLinkConfiguration.id,
                            set: {
                              revision: next,
                              json: operation.configuration,
                            },
                          });
                        return next;
                      }),
                    ),
                  );
                  const wasConnected = connected;
                  disconnect();
                  configuration = operation.configuration;
                  revision = next;
                  halted = false;
                  lastError = "";
                  retryAt = 0;
                  if (wasConnected) enqueue("disconnected", "", "", null);
                  wakeObservers();
                  return { revision } as AutomationRuntimeFields;
                }),
              ),
            );
          }
          if (operation.type === "wave-link-status")
            return {
              revision,
              status: !configuration.enabled
                ? "disabled"
                : halted
                  ? "halted"
                  : connected
                    ? "connected"
                    : "disconnected",
              error: lastError,
              pending: inputs.length,
            } as AutomationRuntimeFields;
          if (!connected || halted)
            throw problem(
              "Connect legacy Wave Link before executing this action",
            );
          const current = socket;
          const call = (method: string, params: Record<string, unknown> = {}) =>
            external((signal) => {
              if (current !== socket || !connected)
                throw problem("Wave Link connection changed before dispatch");
              return rpc(method, params, signal);
            });
          const input = () =>
            workflow(
              Effect.gen(function* () {
                return select(
                  list(yield* call("getInputConfigs")),
                  "identifier" in operation ? operation.identifier : "",
                );
              }),
            );
          const output = () =>
            workflow(
              Effect.gen(function* () {
                return record(yield* call("getOutputConfig"));
              }),
            );
          const response = (value: unknown): AutomationRuntimeFields => ({
            result: publicValue(value),
          });
          const set = (method: string, params: Record<string, unknown>) =>
            workflow(
              Effect.gen(function* () {
                const result = yield* call(method, params);
                if (result === false)
                  throw problem("Wave Link did not acknowledge the mutation");
                return { acknowledged: true } as AutomationRuntimeFields;
              }),
            );
          switch (operation.type) {
            case "wave-link-input-info":
            case "wave-link-microphone-info": {
              const values = list(
                yield* call(
                  operation.type === "wave-link-input-info"
                    ? "getInputConfigs"
                    : "getMicrophoneConfig",
                ),
              );
              return response(
                operation.identifier
                  ? select(values, operation.identifier)
                  : values,
              );
            }
            case "wave-link-microphone-mute":
            case "wave-link-microphone-gain":
            case "wave-link-microphone-balance":
            case "wave-link-microphone-output-volume": {
              const microphone = select(
                list(yield* call("getMicrophoneConfig")),
                operation.identifier,
              );
              if (operation.type === "wave-link-microphone-mute")
                return yield* set("setMicrophoneConfig", {
                  identifier: operation.identifier,
                  property: "Microphone Mute",
                  boolValue: toggle(operation.state, microphone.isMicMuted),
                });
              let value = operation.value;
              let property: string;
              switch (operation.type) {
                case "wave-link-microphone-gain":
                  property = "gain";
                  number(microphone.gain, 0, 1);
                  break;
                case "wave-link-microphone-balance":
                  property = "balance";
                  number(microphone.balance, 0, 1);
                  break;
                case "wave-link-microphone-output-volume":
                  property = "outputVolume";
                  if (!operation.adjustment && value < 0)
                    throw problem(
                      "Absolute microphone output volume cannot be negative",
                    );
                  value = Math.min(
                    1,
                    Math.max(
                      0,
                      (operation.adjustment
                        ? number(microphone.outputVolume, 0, 1)
                        : 0) + value,
                    ),
                  );
                  break;
              }
              return yield* set("setMicrophoneConfig", {
                identifier: operation.identifier,
                property,
                value,
              });
            }
            case "wave-link-output-volumes":
              return response(yield* output());
            case "wave-link-selected-output":
              return response(
                yield* call("getOutputs", { mixerID: "com.elgato.mix.local" }),
              );
            case "wave-link-filter-state": {
              const selected = yield* input();
              return response(
                select(list(selected.filters), operation.filterId, "filterID"),
              );
            }
            case "wave-link-filter-set": {
              const selected = yield* input();
              const filter = select(
                list(selected.filters),
                operation.filterId,
                "filterID",
              );
              return yield* set("setFilter", {
                identifier: operation.identifier,
                filterID: operation.filterId,
                value: toggle(operation.state, filter.isActive),
              });
            }
            case "wave-link-filter-bypass":
            case "wave-link-input-mute":
            case "wave-link-input-volume": {
              const selected = yield* input();
              if (selected.isAvailable === false)
                throw problem("Wave Link input is unavailable");
              const mix = tuple(
                selected[
                  operation.mixer === "com.elgato.mix.local"
                    ? "localMixer"
                    : "streamMixer"
                ],
              );
              if (operation.type === "wave-link-filter-bypass") {
                const rawMix =
                  selected[
                    operation.mixer === "com.elgato.mix.local"
                      ? "localMixer"
                      : "streamMixer"
                  ];
                if (!Array.isArray(rawMix) || rawMix.length !== 3)
                  throw problem(
                    "Wave Link does not report this input filter bypass state",
                  );
                return yield* set("setFilterBypass", {
                  identifier: operation.identifier,
                  mixerID: operation.mixer,
                  value: toggle(operation.state, mix[2]),
                });
              }
              if (operation.type === "wave-link-input-mute")
                return yield* set("setInputConfig", {
                  identifier: operation.identifier,
                  mixerID: operation.mixer,
                  property: "Mute",
                  forceLink: false,
                  value: toggle(operation.state, mix[0]),
                });
              if (!operation.adjustment && operation.volume < 0)
                throw problem("Absolute volume cannot be negative");
              return yield* set("setInputConfig", {
                identifier: operation.identifier,
                mixerID: operation.mixer,
                property: "Volume",
                forceLink: false,
                value: Math.min(
                  100,
                  Math.max(
                    0,
                    (operation.adjustment ? mix[1] : 0) + operation.volume,
                  ),
                ),
              });
            }
            case "wave-link-output-mute":
            case "wave-link-output-volume": {
              const selected = yield* output();
              const mix = tuple(
                selected[
                  operation.mixer === "com.elgato.mix.local"
                    ? "localMixer"
                    : "streamMixer"
                ],
              );
              if (operation.type === "wave-link-output-mute")
                return yield* set("setOutputConfig", {
                  mixerID: operation.mixer,
                  property: "Output Mute",
                  forceLink: false,
                  value: toggle(operation.state, mix[0]),
                });
              if (!operation.adjustment && operation.volume < 0)
                throw problem("Absolute volume cannot be negative");
              return yield* set("setOutputConfig", {
                mixerID: operation.mixer,
                property: "Output Level",
                forceLink: false,
                value: Math.min(
                  100,
                  Math.max(
                    0,
                    (operation.adjustment ? mix[1] : 0) + operation.volume,
                  ),
                ),
              });
            }
            case "wave-link-monitor-device": {
              const result = record(
                yield* call("getOutputs", { mixerID: "com.elgato.mix.local" }),
              );
              const outputs = Array.isArray(result.outputs)
                ? result.outputs
                : record(result.outputs).localMixer;
              const selected = select(list(outputs), operation.identifier);
              return yield* set("setSelectedOutput", {
                identifier: operation.identifier,
                mixerID: "com.elgato.mix.local",
                name: string(selected.name),
              });
            }
          }
        }),
      ),
    );
  return {
    execute,
    settings: () => ({
      configuration: { ...configuration },
      revision,
      connected,
      error: lastError,
    }),
  };
});
