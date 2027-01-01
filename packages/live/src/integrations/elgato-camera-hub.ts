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
  CameraHubConfigurationSchema,
  isAutomationValue,
  type CameraHubConfiguration,
  type CameraHubOperation,
  type AutomationInput,
  type AutomationRuntimeFields,
  type AutomationValue,
} from "@stream3/contracts";
import { workflow, external, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
export const cameraHubConfiguration = sqliteTable(
  "elgato_camera_hub_configuration",
  {
    id: text().primaryKey(),
    revision: integer().notNull(),
    json: text({ mode: "json" }).$type<CameraHubConfiguration>().notNull(),
  },
);
const problem = (message: string) => new RequestError(message, 409);
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw problem("Camera Hub returned an invalid object");
  return value as Record<string, unknown>;
};
const list = (value: unknown) => {
  if (!Array.isArray(value) || value.length > 100)
    throw problem("Camera Hub collections are limited to 100 entries");
  return value.map(record);
};
const string = (value: unknown) => {
  if (typeof value !== "string" || value.length > 512)
    throw problem("Camera Hub returned invalid text");
  return value;
};
const number = (value: unknown, min = 0, max = 100) => {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    throw problem("Camera Hub returned an invalid number");
  return value;
};
/** Native lists contain device-specific label subsets, not enum-index arrays. */
function requireNativeOption(
  property: Record<string, unknown>,
  name: "anti-flicker" | "noise-reduction",
  value: number,
) {
  const labels =
    name === "anti-flicker"
      ? ["Off", "Hz 50", "Hz 60"]
      : ["Off", "On", "Light", "Medium", "High"];
  const max = labels.length - 1;
  number(value, 0, max);
  if (
    !Array.isArray(property.stringList) ||
    property.stringList.length > 100 ||
    !property.stringList.every((item) => typeof item === "string") ||
    !property.stringList.includes(labels[value])
  )
    throw problem(
      "Camera Hub does not advertise this option for the selected device",
    );
  if (
    property.minRange !== undefined &&
    value < number(property.minRange, 0, max)
  )
    throw problem("Camera Hub does not support this option");
  if (
    property.maxRange !== undefined &&
    value > number(property.maxRange, 0, max)
  )
    throw problem("Camera Hub does not support this option");
}
const webcamIds = {
  brightness: 0,
  contrast: 1,
  saturation: 2,
  "white-balance": 4,
  "auto-white-balance": 5,
  sharpness: 14,
  "anti-flicker": 13,
  "noise-reduction": 15,
  zoom: 16,
  pan: 17,
  tilt: 18,
  focus: 19,
  camera: 23,
  bitrate: 24,
  flash: 26,
  "ar-lens": 27,
  "white-balance-tint": 28,
} as const;
const prompterIds = {
  brightness: 0,
  mode: 1,
  "auto-scroll": 2,
  font: 5,
  "font-size": 6,
  opacity: 9,
  "horizontal-margin": 10,
  "vertical-margin": 11,
  "line-spacing": 12,
  crosshair: 15,
  "crosshair-image": 16,
} as const;
const readMethods = {
  devices: "getAvailableDevices",
  "selected-device": "getSelectedDevice",
  "webcam-properties": "getSupportedWebcamProperties",
  prompter: "getAvailablePrompter",
  "prompter-properties": "getSupportedPrompterProperties",
  scripts: "getPrompterTextSources",
  "selected-script": "getPrompterSelectedTextSource",
  channels: "getPrompterChannels",
  "selected-channel": "getPrompterSelectedChannel",
  chapter: "getPrompterDisplayedChapter",
} as const;
const stateValue = (value: unknown) => {
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  throw problem("Camera Hub returned an invalid state");
};
const interpolate = (
  value: number,
  min: number,
  max: number,
  outMin: number,
  outMax: number,
) => {
  if (max === min) return outMin;
  return outMin + ((outMax - outMin) * (value - min)) / (max - min);
};
const hasPrompter = (value: unknown) =>
  value != null &&
  (Array.isArray(value)
    ? value.length > 0
    : typeof value === "object" && Object.keys(value).length > 0);
const keys = new Set([
  "deviceID",
  "deviceType",
  "friendlyName",
  "isInUse",
  "propertyID",
  "value",
  "default",
  "minRange",
  "maxRange",
  "stepSize",
  "isSupported",
  "isAutoLocked",
  "stringList",
  "optionsList",
  "uniqueId",
  "name",
  "title",
  "scriptName",
  "channelName",
  "isEnabled",
  "isAvailable",
]);
function project(value: unknown, depth = 0): unknown {
  if (depth > 6) throw problem("Camera Hub data exceeds nesting bound");
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "string") return string(value);
  if (typeof value === "number") return number(value, -1e12, 1e12);
  if (Array.isArray(value)) {
    if (value.length > 100)
      throw problem("Camera Hub data exceeds 100 entries");
    return value.map((item) => project(item, depth + 1));
  }
  return Object.fromEntries(
    Object.entries(record(value))
      .filter(([key]) => keys.has(key))
      .map(([key, item]) => [key, project(item, depth + 1)]),
  );
}
const publicValue = (value: unknown): AutomationValue => {
  const projected = project(value);
  if (!isAutomationValue(projected))
    throw problem("Camera Hub result exceeds automation value bounds");
  return projected;
};

type Pending = {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  clean: () => void;
};
/** Camera Hub JSON-RPC owner. One local connection; no mutation replay. */
export const makeCameraHub = Effect.fn(function* (options: {
  orm: EffectSQLiteNodeDatabase;
  emit: (inputs: readonly AutomationInput[]) => Workflow<void>;
  socket?: (port: number) => WebSocket;
}) {
  const lock = Semaphore.makeUnsafe(1);
  let configuration: CameraHubConfiguration = {
    enabled: false,
    port: 1834,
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
    value: AutomationValue,
  ) => {
    if (inputs.length + notifications.length >= 128) {
      halt(
        "Camera Hub intake exceeded 128 events; reconfigure after intake recovers",
      );
      return;
    }
    inputs.push({
      id: randomUUID(),
      type: "event",
      source: "elgato",
      event: `camera-hub.${name}`,
      userId: "",
      fields: { deviceId: identifier, value },
    });
  };
  const disconnect = () => {
    selectedDevice = undefined;
    webcamProperties = [];
    prompterPresent = false;
    const current = socket;
    socket = undefined;
    connected = false;
    for (const p of pending.values()) {
      p.clean();
      p.reject(
        problem(
          "Camera Hub disconnected; a dispatched write may have an unknown outcome",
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
    notifications.length = 0;
    disconnect();
    inputs.push({
      id: randomUUID(),
      type: "event",
      source: "elgato",
      event: "camera-hub.error",
      userId: "",
      fields: { deviceId: "", value: lastError },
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
          problem("Camera Hub is disconnected or its request buffer is full"),
        );
        return;
      }
      if (signal.aborted) {
        reject(problem("Camera Hub request cancelled before dispatch"));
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
            "Camera Hub request cancelled; a dispatched write may have an unknown outcome",
          ),
        );
      const timer = setTimeout(
        () =>
          finish(
            problem(
              "Camera Hub response timed out; a dispatched write may have an unknown outcome",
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
            finish(problem("Camera Hub send failed; outcome may be unknown"));
        },
      );
    });
  const notifications: { method: string; params: unknown }[] = [];
  let selectedDevice: Record<string, unknown> | undefined;
  let webcamProperties: Record<string, unknown>[] = [];
  let prompterPresent = false;
  const acceptedNotifications = new Set([
    "webcamPropertyValueChanged",
    "webcamPropertyChanged",
    "supportedWebcamPropertiesChanged",
    "autoLockChanged",
    "liveISOChanged",
    "liveShutterSpeedChanged",
    "liveWhiteBalanceChanged",
    "liveWhiteBalanceTintChanged",
    "deviceOutputMirrorChanged",
    "deviceOutputFliphanged",
    "selectedDeviceChanged",
    "deviceListChanged",
    "deviceInUseChanged",
    "deviceReadyForUse",
    "snapshotTaken",
    "prompterDeviceListChanged",
    "prompterPropertyValueChanged",
    "prompterPropertyChanged",
    "prompterPropertiesLoaded",
    "prompterChapterSelectedChanged",
    "prompterTextSourceSelectedChanged",
    "prompterTextSourcesChanged",
    "prompterChannelSelectedChanged",
    "prompterChannelsChanged",
  ]);
  const event = (method: string, params: unknown) => {
    if (!acceptedNotifications.has(method)) return;
    if (inputs.length + notifications.length >= 128) {
      halt(
        "Camera Hub intake exceeded 128 events; reconfigure after intake recovers",
      );
      return;
    }
    notifications.push({ method, params });
  };
  const processNotification = async (
    notification: { method: string; params: unknown },
    signal: AbortSignal,
  ) => {
    const { method } = notification;
    const params =
      notification.params == null ? {} : record(notification.params);

    const send = (name: string, value: unknown) =>
      enqueue(
        name,
        typeof selectedDevice?.deviceID === "string"
          ? string(selectedDevice.deviceID)
          : "",
        publicValue(value),
      );
    const emitProperty = (
      kind: "webcam" | "prompter",
      propertyID: number,
      value: unknown,
    ) => {
      const numeric = () => number(value, -1e12, 1e12);
      const states: Record<number, string> =
        kind === "webcam"
          ? {
              5: "auto-white-balance",
              7: "auto-exposure",
              20: "auto-focus",
              26: "flash",
            }
          : { 2: "auto-scroll", 3: "auto-scroll-chapter", 15: "crosshair" };
      if (kind === "webcam" && propertyID === 15) {
        const strength = number(value, 0, 4);
        send(
          `webcam.noise-reduction-${strength === 0 ? "disabled" : "enabled"}`,
          strength,
        );
        return;
      }
      const state = states[propertyID];
      if (state) {
        send(
          `${kind}.${state}-${stateValue(value) ? "enabled" : "disabled"}`,
          stateValue(value),
        );
        return;
      }
      const names: Record<number, string> =
        kind === "webcam"
          ? {
              0: selectedDevice?.deviceType === 2 ? "iso" : "brightness",
              1: "contrast",
              2: "saturation",
              4: "white-balance",
              6:
                selectedDevice?.deviceType === 12
                  ? "shutter-speed"
                  : "exposure",
              11: "iso",
              12: "shutter-speed",
              13: "anti-flicker",
              14: "sharpness",
              16: "zoom",
              17: "pan",
              18: "tilt",
              19: "focus",
              22: "overscan",
              23: "lens",
              24: "bitrate",
              27: "ar-lens",
              28: "white-balance-tint",
            }
          : {
              0: "brightness",
              1: "mode",
              4: "scroll-speed",
              5: "font",
              6: "font-size",
              7: "font-color",
              8: "background-color",
              9: "opacity",
              10: "horizontal-margin",
              11: "vertical-margin",
              12: "line-spacing",
              14: "crosshair-color",
              16: "crosshair-image",
              19: "contrast",
            };
      const name = names[propertyID];
      if (name && name !== "exposure")
        send(
          `${kind}.${name}-changed`,
          kind === "prompter" && [7, 8, 14].includes(propertyID)
            ? value
            : numeric(),
        );
    };
    switch (method) {
      case "webcamPropertyValueChanged": {
        if (!selectedDevice)
          selectedDevice = record(await rpc("getSelectedDevice", {}, signal));
        const propertyID = number(params.propertyID, 0, 1000);
        const property = webcamProperties.find(
          (p) => p.propertyID === propertyID,
        );
        if (property) property.value = params.value;
        emitProperty("webcam", propertyID, params.value);
        break;
      }
      case "prompterPropertyValueChanged":
        emitProperty(
          "prompter",
          number(params.propertyID, 0, 1000),
          params.value,
        );
        break;
      case "webcamPropertyChanged": {
        const propertyID = number(params.propertyID, 0, 1000);
        const property = record(
          await rpc("getWebcamProperty", { propertyID }, signal),
        );
        webcamProperties = webcamProperties
          .filter((p) => p.propertyID !== propertyID)
          .concat(property);
        if (webcamProperties.length > 100)
          throw problem("Camera Hub property list exceeds its bound");
        emitProperty("webcam", propertyID, property.value);
        break;
      }
      case "supportedWebcamPropertiesChanged":
        webcamProperties = list(
          await rpc("getSupportedWebcamProperties", {}, signal),
        );
        break;
      case "autoLockChanged": {
        const before = webcamProperties.find(
          (p) => p.propertyID === 7,
        )?.isAutoLocked;
        webcamProperties = list(
          await rpc("getSupportedWebcamProperties", {}, signal),
        );
        const after = webcamProperties.find(
          (p) => p.propertyID === 7,
        )?.isAutoLocked;
        if (after !== undefined && after !== before)
          send(
            `webcam.exposure-auto-lock-${stateValue(after) ? "enabled" : "disabled"}`,
            stateValue(after),
          );
        break;
      }
      case "liveISOChanged":
        send("webcam.live-iso-changed", number(params.value, -1e12, 1e12));
        break;
      case "liveShutterSpeedChanged":
        send(
          "webcam.live-shutter-speed-changed",
          number(params.value, -1e12, 1e12),
        );
        break;
      case "liveWhiteBalanceChanged":
        send(
          "webcam.live-white-balance-changed",
          number(params.value, -1e12, 1e12),
        );
        break;
      case "liveWhiteBalanceTintChanged":
        send(
          "webcam.live-white-balance-tint-changed",
          number(params.value, -1e12, 1e12),
        );
        break;
      case "deviceOutputMirrorChanged":
        send("webcam.mirrored", stateValue(params.value));
        break;
      // The official plugin's wire constant contains this spelling.
      case "deviceOutputFliphanged":
        send("webcam.flipped", stateValue(params.value));
        break;
      case "selectedDeviceChanged":
      case "deviceReadyForUse": {
        selectedDevice = record(await rpc("getSelectedDevice", {}, signal));
        webcamProperties = list(
          await rpc("getSupportedWebcamProperties", {}, signal),
        );
        send("webcam.selected-webcam-changed", selectedDevice);
        break;
      }
      case "deviceListChanged":
        await rpc("getAvailableDevices", {}, signal);
        break;
      case "deviceInUseChanged":
        send(
          `webcam.${stateValue(params.value) ? "activated" : "deactivated"}`,
          stateValue(params.value),
        );
        break;
      case "snapshotTaken":
        send("webcam.snapshot-taken", params.value);
        break;
      case "prompterDeviceListChanged": {
        const next = hasPrompter(await rpc("getAvailablePrompter", {}, signal));
        if (next !== prompterPresent)
          send(`prompter.${next ? "connected" : "disconnected"}`, null);
        prompterPresent = next;
        break;
      }
      case "prompterPropertiesLoaded":
        await rpc("getSupportedPrompterProperties", {}, signal);
        break;
      case "prompterPropertyChanged": {
        const id = number(params.propertyID, 0, 1000);
        const properties = list(
          await rpc("getSupportedPrompterProperties", {}, signal),
        );
        const property = properties.find((p) => p.propertyID === id);
        if (property) emitProperty("prompter", id, property.value);
        break;
      }
      case "prompterChapterSelectedChanged":
        send(
          "prompter.selected-chapter-changed",
          record(await rpc("getPrompterDisplayedChapter", {}, signal)).value,
        );
        break;
      case "prompterTextSourceSelectedChanged":
        send(
          "prompter.selected-script-changed",
          await rpc("getPrompterSelectedTextSource", {}, signal),
        );
        break;
      case "prompterTextSourcesChanged":
        await rpc("getPrompterTextSources", {}, signal);
        break;
      case "prompterChannelSelectedChanged":
        send(
          "prompter.selected-channel-changed",
          await rpc("getPrompterSelectedChannel", {}, signal),
        );
        break;
      case "prompterChannelsChanged":
        send(
          "prompter.channels-changed",
          await rpc("getPrompterChannels", {}, signal),
        );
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
        providerEndpoint(`ws://127.0.0.1:${configuration.port}`, "camera-hub"),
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
          throw problem("Camera Hub sent an unsupported or oversized message");
        const message = record(JSON.parse(bytes.toString()));
        if (message.jsonrpc !== "2.0")
          throw problem("Camera Hub sent an invalid JSON-RPC message");
        if (typeof message.id === "number") {
          const p = pending.get(message.id);
          if (!p) return;
          pending.delete(message.id);
          p.clean();
          if (message.error !== undefined)
            p.reject(problem("Camera Hub rejected the request"));
          else if (!Object.hasOwn(message, "result"))
            p.reject(problem("Camera Hub response has no result"));
          else p.resolve(message.result);
        } else if (typeof message.method === "string" && connected)
          event(message.method, message.params);
      } catch (error) {
        halt(
          error instanceof Error ? error.message : "Invalid Camera Hub message",
        );
      }
    });
    current.on("error", (error) => {
      if (socket === current) lastError = error.message.slice(0, 1000);
    });
    current.on("close", () => {
      if (socket !== current) return;
      const wasConnected = connected;
      if (notifications.length)
        halt(
          "Camera Hub disconnected before queued notifications could be resolved",
        );
      disconnect();
      retryAt = Date.now() + 3000;
      if (wasConnected) enqueue("disconnected", "", null);
    });
  };
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      closed = true;
      disconnect();
    }),
  );
  const row = (yield* options.orm.select().from(cameraHubConfiguration))[0];
  if (row) {
    try {
      configuration = Schema.decodeUnknownSync(CameraHubConfigurationSchema)(
        row.json,
      );
    } catch {
      throw problem("Invalid saved Camera Hub configuration");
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
    () =>
      configuration.enabled || inputs.length > 0 || notifications.length > 0,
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
              if (
                !["Camera Hub", "Elgato Camera Hub"].includes(
                  string(info.appName),
                ) ||
                number(Number(info.interfaceRevision), 7, 100000) < 7
              )
                throw problem(
                  "The endpoint is not compatible Camera Hub interface revision 7 or newer",
                );
              prompterPresent = hasPrompter(
                yield* external((signal) =>
                  rpc("getAvailablePrompter", {}, signal),
                ),
              );
              if (socket !== current) return;
              connected = true;
              lastError = "";
              enqueue("connected", "", null);
              if (prompterPresent) enqueue("prompter.connected", "", null);
            }
            if (connected && notifications.length) {
              const notification = notifications.shift()!;
              yield* external((signal) =>
                processNotification(notification, signal),
              ).pipe(
                Effect.catch((error) => Effect.sync(() => halt(error.message))),
              );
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
  ).pipe(forkLiveConsumer("Camera Hub observations"));
  const execute = (
    operation: CameraHubOperation,
  ): Workflow<AutomationRuntimeFields> =>
    workflow(
      lock.withPermits(1)(
        Effect.gen(function* () {
          if (closed) throw problem("Camera Hub owner is closed");
          if (operation.type === "camera-hub-configure") {
            if (inputs.length || notifications.length)
              throw problem(
                "Wait for Camera Hub events to drain before reconfiguring",
              );
            return yield* Effect.uninterruptible(
              workflow(
                Effect.gen(function* () {
                  const next = yield* options.orm.transaction((tx) =>
                    workflow(
                      Effect.gen(function* () {
                        const current = (yield* tx
                          .select()
                          .from(cameraHubConfiguration)
                          .where(eq(cameraHubConfiguration.id, "primary")))[0];
                        if (
                          (current?.revision ?? 0) !==
                          operation.expectedRevision
                        )
                          throw problem(
                            "Camera Hub configuration changed; refresh the revision",
                          );
                        const next = operation.expectedRevision + 1;
                        yield* tx
                          .insert(cameraHubConfiguration)
                          .values({
                            id: "primary",
                            revision: next,
                            json: operation.configuration,
                          })
                          .onConflictDoUpdate({
                            target: cameraHubConfiguration.id,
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
                  if (wasConnected) enqueue("disconnected", "", null);
                  wakeObservers();
                  return { revision } as AutomationRuntimeFields;
                }),
              ),
            );
          }
          if (operation.type === "camera-hub-status")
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
              pending: inputs.length + notifications.length,
            } as AutomationRuntimeFields;
          if (!connected || halted)
            throw problem("Connect Camera Hub before executing this action");
          const current = socket;
          const call = (method: string, params: Record<string, unknown> = {}) =>
            external((signal) => {
              if (current !== socket || !connected)
                throw problem("Camera Hub connection changed before dispatch");
              return rpc(method, params, signal);
            });
          const response = (value: unknown): AutomationRuntimeFields => ({
            result: publicValue(value),
          });
          const set = (method: string, params: Record<string, unknown>) =>
            workflow(
              Effect.gen(function* () {
                const result = yield* call(method, params);
                if (
                  result === false ||
                  (result &&
                    typeof result === "object" &&
                    !Array.isArray(result) &&
                    (result as Record<string, unknown>).value === false)
                )
                  throw problem("Camera Hub rejected the change");
                return { acknowledged: true };
              }),
            );
          switch (operation.type) {
            case "camera-hub-read":
              return response(yield* call(readMethods[operation.resource]));
            case "camera-hub-prompter-script": {
              const scripts = list(yield* call("getPrompterTextSources"));
              if (
                !scripts.some(
                  (script) => script.uniqueId === operation.uniqueId,
                )
              )
                throw problem("Select an available Prompter script ID");
              return yield* set("setPrompterTextSource", {
                uniqueId: operation.uniqueId,
              });
            }
            case "camera-hub-prompter-chapter": {
              const count = number(
                record(yield* call("getPrompterChapterCount")).value,
                0,
                10000,
              );
              if (operation.value >= count)
                throw problem(
                  "Select an available zero-based Prompter chapter",
                );
              return yield* set("setPrompterChapter", {
                value: operation.value,
              });
            }
            case "camera-hub-prompter-chapter-skip":
              return yield* set(
                operation.direction === "forward"
                  ? "fastForwardPrompterChapter"
                  : "rewindPrompterChapter",
                {},
              );
            case "camera-hub-webcam-number":
            case "camera-hub-webcam-choice":
            case "camera-hub-webcam-state":
            case "camera-hub-prompter-number":
            case "camera-hub-prompter-choice":
            case "camera-hub-prompter-state": {
              const isWebcam = operation.type.startsWith("camera-hub-webcam");
              const selected = isWebcam
                ? record(yield* call("getSelectedDevice"))
                : undefined;
              const deviceId = selected ? string(selected.deviceID) : "";
              const properties = list(
                yield* call(
                  isWebcam
                    ? "getSupportedWebcamProperties"
                    : "getSupportedPrompterProperties",
                ),
              );
              if (isWebcam && selected) {
                const type = number(selected.deviceType, 0, 100);
                const excluded: Record<number, readonly string[]> = {
                  2: [
                    "brightness",
                    "focus",
                    "pan",
                    "tilt",
                    "white-balance-tint",
                  ],
                  4: ["brightness", "sharpness"],
                  15: ["brightness", "focus", "white-balance-tint"],
                  16: ["brightness", "focus", "white-balance-tint"],
                  17: ["brightness", "white-balance-tint"],
                  12: ["focus", "pan", "tilt", "zoom", "white-balance-tint"],
                };
                if (
                  excluded[type]?.includes(operation.property) ||
                  (["camera", "bitrate", "flash", "ar-lens"].includes(
                    operation.property,
                  ) &&
                    type !== 13)
                )
                  throw problem(
                    "The selected webcam does not expose this Camera Hub property",
                  );
              }
              const propertyID = isWebcam
                ? webcamIds[operation.property as keyof typeof webcamIds]
                : prompterIds[operation.property as keyof typeof prompterIds];
              const property = properties.find(
                (p) => p.propertyID === propertyID,
              );
              if (!property || property.isSupported === false)
                throw problem(
                  "This Camera Hub device does not support the selected property",
                );
              let value: number;
              if ("state" in operation) {
                if (
                  operation.property === "noise-reduction" &&
                  operation.state === "toggle"
                ) {
                  requireNativeOption(property, "noise-reduction", 0);
                  requireNativeOption(property, "noise-reduction", 1);
                }
                value =
                  operation.state === "toggle"
                    ? stateValue(property.value)
                      ? 0
                      : 1
                    : operation.state === "on"
                      ? 1
                      : 0;
                if (operation.property === "noise-reduction")
                  requireNativeOption(property, "noise-reduction", value);
              } else if (operation.type.endsWith("-choice")) {
                value = operation.value;
                if (
                  operation.property === "anti-flicker" ||
                  operation.property === "noise-reduction"
                ) {
                  requireNativeOption(property, operation.property, value);
                } else if (operation.property === "mode") {
                  if (value < 1 || value > 3)
                    throw problem(
                      "Prompter mode must be Text (1), Chat (2), or Display (3)",
                    );
                } else {
                  if (
                    !Array.isArray(property.stringList) ||
                    property.stringList.length > 100 ||
                    value >= property.stringList.length
                  )
                    throw problem(
                      "Select a reported option index from Camera Hub properties",
                    );
                }
              } else {
                const raw = number(property.value, -1e9, 1e9);
                const minimum = number(property.minRange, -1e9, 1e9);
                const maximum = number(property.maxRange, minimum, 1e9);
                const type = selected ? number(selected.deviceType, 0, 100) : 0;
                let range: readonly [number, number] | undefined;
                if (isWebcam) {
                  if (
                    ["brightness", "contrast", "saturation"].includes(
                      operation.property,
                    ) ||
                    (operation.property === "sharpness" &&
                      [15, 16].includes(type))
                  )
                    range = [0, 100];
                  if (["pan", "tilt"].includes(operation.property))
                    range = [-100, 100];
                  if (operation.property === "zoom")
                    range = [
                      100,
                      number(
                        record(yield* call("getMaximumZoomValue")).value,
                        100,
                        10000,
                      ),
                    ];
                }
                const currentValue = range
                  ? interpolate(raw, minimum, maximum, range[0], range[1])
                  : raw;
                const adjusted =
                  operation.value +
                  ("adjustment" in operation && operation.adjustment
                    ? currentValue
                    : 0);
                const bounded = Math.min(
                  range?.[1] ?? maximum,
                  Math.max(range?.[0] ?? minimum, adjusted),
                );
                value = range
                  ? Math.round(
                      interpolate(
                        bounded,
                        range[0],
                        range[1],
                        minimum,
                        maximum,
                      ),
                    )
                  : bounded;
              }
              if (isWebcam) {
                const latest = record(yield* call("getSelectedDevice"));
                if (latest.deviceID !== deviceId)
                  throw problem(
                    "Camera Hub selected device changed before dispatch",
                  );
              }
              return yield* set(
                isWebcam ? "setWebcamProperty" : "setPrompterProperty",
                { propertyID, value },
              );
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
