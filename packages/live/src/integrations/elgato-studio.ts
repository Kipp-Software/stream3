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
  ElgatoStudioConfigurationSchema,
  isAutomationValue,
  type ElgatoStudioConfiguration,
  type ElgatoStudioOperation,
  type AutomationInput,
  type AutomationRuntimeFields,
  type AutomationValue,
} from "@stream3/contracts";
import { workflow, external, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
export const elgatoStudioConfiguration = sqliteTable(
  "elgato_studio_configuration",
  {
    id: text().primaryKey(),
    revision: integer().notNull(),
    json: text({ mode: "json" }).$type<ElgatoStudioConfiguration>().notNull(),
  },
);
const problem = (message: string) => new RequestError(message, 409);
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw problem("Elgato Studio returned an invalid object");
  return value as Record<string, unknown>;
};
const string = (value: unknown) => {
  if (typeof value !== "string" || value.length > 2048)
    throw problem("Elgato Studio returned invalid text");
  return value;
};
const number = (value: unknown, min = 0, max = 100) => {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    throw problem("Elgato Studio returned an invalid number");
  return value;
};
const boolean = (value: unknown) => {
  if (typeof value !== "boolean")
    throw problem("Elgato Studio returned an invalid state");
  return value;
};
const toggle = (state: "on" | "off" | "toggle", current: unknown) =>
  state === "toggle" ? !boolean(current) : state === "on";
const preview = (value: unknown) => {
  const p = record(value);
  const result: Record<string, AutomationValue> = {};
  if (p.volumePercentage !== undefined)
    result.volumePercentage = number(p.volumePercentage);
  if (p.isMuted !== undefined) result.isMuted = boolean(p.isMuted);
  if (p.isFullscreen !== undefined)
    result.isFullscreen = boolean(p.isFullscreen);
  if (p.audio !== undefined) {
    const a = record(p.audio);
    result.audio = {
      levelLeftPercentage: number(a.levelLeftPercentage),
      levelRightPercentage: number(a.levelRightPercentage),
    };
  }
  return result;
};
const recording = (value: unknown) => {
  const p = record(value);
  const result: Record<string, AutomationValue> = {};
  if (p.isRecording !== undefined) result.isRecording = boolean(p.isRecording);
  if (p.isRecordingAllowed !== undefined)
    result.isRecordingAllowed = boolean(p.isRecordingAllowed);
  if (p.recordingDurationSec !== undefined)
    result.recordingDurationSec = number(
      p.recordingDurationSec,
      0,
      Number.MAX_SAFE_INTEGER,
    );
  if (p.recordingSizeBytes !== undefined)
    result.recordingSizeBytes = number(
      p.recordingSizeBytes,
      0,
      Number.MAX_SAFE_INTEGER,
    );
  if (p.usedDiskPercentage !== undefined)
    result.usedDiskPercentage = number(p.usedDiskPercentage);
  return result;
};
const lastRecording = (value: unknown) => {
  const p = record(value);
  const result: Record<string, AutomationValue> = {};
  if (p.recordingItemName !== undefined)
    result.recordingItemName = string(p.recordingItemName);
  if (p.recordingItemType !== undefined) {
    if (p.recordingItemType !== 0 && p.recordingItemType !== 1)
      throw problem("Elgato Studio returned an invalid recording type");
    result.recordingItemType = p.recordingItemType;
  }
  // Thumbnail bytes never enter automation state/history.
  return result;
};
const publicValue = (value: unknown): AutomationValue => {
  if (!isAutomationValue(value))
    throw problem("Elgato Studio data exceeds automation payload bounds");
  return value;
};
type Pending = {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  clean: () => void;
};
/** Elgato Studio JSON-RPC owner. One local connection; no mutation replay. */
export const makeElgatoStudio = Effect.fn(function* (options: {
  orm: EffectSQLiteNodeDatabase;
  emit: (inputs: readonly AutomationInput[]) => Workflow<void>;
  socket?: (port: number) => WebSocket;
}) {
  const lock = Semaphore.makeUnsafe(1);
  let configuration: ElgatoStudioConfiguration = {
    enabled: false,
    port: 1864,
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
  const enqueue = (name: string, value: AutomationValue) => {
    if (inputs.length >= 128) {
      halt(
        "Elgato Studio intake exceeded 128 events; reconfigure after intake recovers",
      );
      return;
    }
    inputs.push({
      id: randomUUID(),
      type: "event",
      source: "elgato",
      event: `studio.${name}`,
      userId: "",
      fields: { value },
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
          "Elgato Studio disconnected; a dispatched write may have an unknown outcome",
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
      event: "studio.error",
      userId: "",
      fields: { value: lastError },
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
          problem(
            "Elgato Studio is disconnected or its request buffer is full",
          ),
        );
        return;
      }
      if (signal.aborted) {
        reject(problem("Elgato Studio request cancelled before dispatch"));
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
            "Elgato Studio request cancelled; a dispatched write may have an unknown outcome",
          ),
        );
      const timer = setTimeout(
        () =>
          finish(
            problem(
              "Elgato Studio response timed out; a dispatched write may have an unknown outcome",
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
            finish(
              problem("Elgato Studio send failed; outcome may be unknown"),
            );
        },
      );
    });
  const event = (method: string, params: unknown) => {
    switch (method) {
      case "previewInformationChanged": {
        const p = preview(params);
        if (p.volumePercentage !== undefined)
          enqueue("preview-volume-changed", {
            volumePercentage: p.volumePercentage,
          });
        if (p.isMuted !== undefined)
          enqueue("preview-mute-changed", { isMuted: p.isMuted });
        if (p.isFullscreen !== undefined)
          enqueue("preview-fullscreen-changed", {
            isFullscreen: p.isFullscreen,
          });
        if (configuration.meters && p.audio !== undefined)
          enqueue("level-changed", p.audio);
        break;
      }
      case "recordingInformationChanged": {
        const p = recording(params);
        enqueue("recording-changed", p);
        break;
      }
      case "lastRecordingItemInformationChanged": {
        const p = lastRecording(params);
        if (p.recordingItemType === 0) enqueue("snapshot-taken", p);
        else if (p.recordingItemType === 1) enqueue("recording-finished", p);
        break;
      }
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
        providerEndpoint(
          `ws://127.0.0.1:${configuration.port}`,
          "elgato-studio",
        ),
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
          throw problem(
            "Elgato Studio sent an unsupported or oversized message",
          );
        const message = record(JSON.parse(bytes.toString()));
        if (message.jsonrpc !== "2.0")
          throw problem("Elgato Studio sent an invalid JSON-RPC message");
        if (typeof message.id === "number") {
          const p = pending.get(message.id);
          if (!p) return;
          pending.delete(message.id);
          p.clean();
          if (message.error !== undefined)
            p.reject(problem("Elgato Studio rejected the request"));
          else if (!Object.hasOwn(message, "result"))
            p.reject(problem("Elgato Studio response has no result"));
          else p.resolve(message.result);
        } else if (typeof message.method === "string" && connected)
          event(message.method, message.params);
      } catch (error) {
        halt(
          error instanceof Error
            ? error.message
            : "Invalid Elgato Studio message",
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
      if (wasConnected) enqueue("disconnected", null);
    });
  };
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      closed = true;
      disconnect();
    }),
  );
  const row = (yield* options.orm.select().from(elgatoStudioConfiguration))[0];
  if (row) {
    try {
      configuration = Schema.decodeUnknownSync(ElgatoStudioConfigurationSchema)(
        row.json,
      );
    } catch {
      throw problem("Invalid saved Elgato Studio configuration");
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
              if (info.appID !== "EST")
                throw problem("The endpoint is not Elgato Studio");
              connected = true;
              lastError = "";
              enqueue("connected", null);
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
  ).pipe(forkLiveConsumer("Elgato Studio observations"));
  const execute = (
    operation: ElgatoStudioOperation,
  ): Workflow<AutomationRuntimeFields> =>
    workflow(
      lock.withPermits(1)(
        Effect.gen(function* () {
          if (closed) throw problem("Elgato Studio owner is closed");
          if (operation.type === "studio-configure") {
            if (inputs.length)
              throw problem(
                "Wait for Elgato Studio events to drain before reconfiguring",
              );
            return yield* Effect.uninterruptible(
              workflow(
                Effect.gen(function* () {
                  const next = yield* options.orm.transaction((tx) =>
                    workflow(
                      Effect.gen(function* () {
                        const current = (yield* tx
                          .select()
                          .from(elgatoStudioConfiguration)
                          .where(
                            eq(elgatoStudioConfiguration.id, "primary"),
                          ))[0];
                        if (
                          (current?.revision ?? 0) !==
                          operation.expectedRevision
                        )
                          throw problem(
                            "Elgato Studio configuration changed; refresh the revision",
                          );
                        const next = operation.expectedRevision + 1;
                        yield* tx
                          .insert(elgatoStudioConfiguration)
                          .values({
                            id: "primary",
                            revision: next,
                            json: operation.configuration,
                          })
                          .onConflictDoUpdate({
                            target: elgatoStudioConfiguration.id,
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
                  if (wasConnected) enqueue("disconnected", null);
                  wakeObservers();
                  return { revision } as AutomationRuntimeFields;
                }),
              ),
            );
          }
          if (operation.type === "studio-status")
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
            throw problem("Connect Elgato Studio before executing this action");
          const current = socket;
          const call = (method: string, params: Record<string, unknown> = {}) =>
            external((signal) => {
              if (current !== socket || !connected)
                throw problem(
                  "Elgato Studio connection changed before dispatch",
                );
              return rpc(method, params, signal);
            });
          const response = (value: unknown): AutomationRuntimeFields => ({
            result: publicValue(value),
          });
          switch (operation.type) {
            case "studio-preview-info":
              return response(preview(yield* call("getPreviewInformation")));
            case "studio-recording-info":
              return response(
                recording(yield* call("getRecordingInformation")),
              );
            case "studio-last-recording-info":
              return response(
                lastRecording(yield* call("getLastRecordingItemInformation")),
              );
            case "studio-open-storage":
              record(yield* call("openStorageLocation"));
              return response({});
            case "studio-snapshot":
              return response({
                snapshotName: string(
                  record(yield* call("takeSnapshot")).snapshotName,
                ),
              });
            case "studio-recording-state": {
              const state =
                operation.state === "toggle"
                  ? recording(yield* call("getRecordingInformation"))
                      .isRecording
                  : false;
              const result = recording(
                yield* call("setIsRecording", {
                  isRecording: toggle(operation.state, state),
                }),
              );
              boolean(result.isRecording);
              return response(result);
            }
            case "studio-preview-fullscreen":
            case "studio-preview-mute": {
              const key =
                operation.type === "studio-preview-fullscreen"
                  ? "isFullscreen"
                  : "isMuted";
              const state =
                operation.state === "toggle"
                  ? preview(yield* call("getPreviewInformation"))[key]
                  : false;
              const result = preview(
                yield* call("setPreviewInformation", {
                  [key]: toggle(operation.state, state),
                }),
              );
              boolean(result[key]);
              return response(result);
            }
            case "studio-preview-volume": {
              if (!operation.adjustment && operation.volume < 0)
                throw problem("Absolute preview volume cannot be negative");
              const previous = operation.adjustment
                ? number(
                    preview(yield* call("getPreviewInformation"))
                      .volumePercentage,
                  )
                : 0;
              const result = preview(
                yield* call("setPreviewInformation", {
                  volumePercentage: Math.min(
                    100,
                    Math.max(0, previous + operation.volume),
                  ),
                }),
              );
              number(result.volumePercentage);
              return response(result);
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
