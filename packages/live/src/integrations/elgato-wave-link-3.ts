import { observationLoop } from "../observation-loop.ts";
import { forkLiveConsumer } from "../activation.ts";
import { providerEndpoint } from "@stream3/providers/testing-transport";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import * as Schema from "effect/Schema";
import WebSocket from "ws";
import { workflow, external, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  isAutomationValue,
  WaveLink3ConfigurationSchema,
  type AutomationInput,
  type AutomationRuntimeFields,
  type AutomationValue,
  type WaveLink3Configuration,
  type WaveLink3Operation,
} from "@stream3/contracts";
import type { WaveLink3EventName } from "@stream3/contracts";
import { waveLink3Configurations } from "./elgato-wave-link-3-schema.ts";

type RecordValue = Record<string, unknown>;
const problem = (message: string) => new RequestError(message, 409);
const record = (value: unknown): RecordValue => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw problem("Wave Link 3 returned an invalid object");
  return value as RecordValue;
};
const list = (value: unknown): RecordValue[] => {
  if (!Array.isArray(value) || value.length > 100)
    throw problem("Wave Link 3 collection must contain at most 100 entries");
  return value.map(record);
};
const identifier = (value: unknown): string => {
  if (typeof value !== "string" || !value || value.length > 512)
    throw problem("Wave Link 3 returned an invalid resource identifier");
  return value;
};
const pick = (items: RecordValue[], id: string) => {
  const matches = items.filter((item) => item.id === id);
  if (matches.length !== 1)
    throw problem("Select an available, unambiguous Wave Link 3 resource ID");
  return matches[0];
};
const level = (value: unknown): number => {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 1
  )
    throw problem("Wave Link 3 returned an invalid level");
  return value;
};
const toggle = (state: "on" | "off" | "toggle", current: unknown): boolean => {
  if (state !== "toggle") return state === "on";
  if (typeof current !== "boolean")
    throw problem("The selected Wave Link 3 control does not report its state");
  return !current;
};
const percent = (value: number, current?: unknown, adjustment = false) => {
  if (!adjustment && value < 0)
    throw problem("Use a volume between 0 and 100 percent");
  return Math.min(
    1,
    Math.max(0, (adjustment ? level(current) : 0) + value / 100),
  );
};
const fields = new Set([
  "id",
  "name",
  "type",
  "deviceType",
  "isMuted",
  "isGainLockOn",
  "level",
  "mixId",
  "value",
  "min",
  "max",
  "maxRange",
  "isEnabled",
  "isSupported",
  "appId",
  "channelId",
  "outputDeviceId",
  "outputId",
  "mixes",
  "inputs",
  "outputs",
  "effects",
  "dspEffects",
  "gain",
  "micPcMix",
  "apps",
  "mainOutput",
  "channels",
  "inputDevices",
  "outputDevices",
  "levelLeftPercentage",
  "levelRightPercentage",
  "subId",
  "deviceId",
  "channel",
  "message",
  "port",
  "version",
  "build",
  "interfaceRevision",
]);
/** Remove images and unrelated provider metadata at the boundary, retaining control state only. */
export function projectWaveLink3(value: unknown, depth = 0): unknown {
  if (depth > 8)
    throw problem("Wave Link 3 control data exceeds its nesting bound");
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "string") {
    if (value.length > 2000)
      throw problem("Wave Link 3 control text exceeds its bound");
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) {
    if (value.length > 100)
      throw problem("Wave Link 3 control list exceeds 100 entries");
    return value.map((item) => projectWaveLink3(item, depth + 1));
  }
  return Object.fromEntries(
    Object.entries(record(value))
      .filter(([key]) => fields.has(key))
      .map(([key, item]) => [key, projectWaveLink3(item, depth + 1)]),
  );
}
const publicValue = (value: unknown): AutomationValue => {
  if (!isAutomationValue(value))
    throw problem(
      "Wave Link 3 result exceeds automation payload bounds; select a smaller resource",
    );
  return value;
};
const identities = (items: RecordValue[]) =>
  items.map((item) => ({
    id: identifier(item.id),
    name: typeof item.name === "string" ? item.name : "",
  }));
const merge = (previous: RecordValue, patch: RecordValue): RecordValue =>
  Object.fromEntries(
    [...new Set([...Object.keys(previous), ...Object.keys(patch)])].map(
      (key) => {
        const value = patch[key];
        if (value === undefined) return [key, previous[key]];
        if (
          ["inputs", "outputs", "mixes"].includes(key) &&
          Array.isArray(value) &&
          Array.isArray(previous[key]) &&
          value.every(
            (item) => item && typeof item === "object" && "id" in item,
          )
        ) {
          const older = list(previous[key]);
          const changes = list(value);
          return [
            key,
            [
              ...older.map((item) => {
                const next = changes.find((change) => change.id === item.id);
                return next ? merge(item, next) : item;
              }),
              ...changes.filter(
                (item) => !older.some((old) => old.id === item.id),
              ),
            ],
          ];
        }
        if (
          value &&
          typeof value === "object" &&
          !Array.isArray(value) &&
          previous[key] &&
          typeof previous[key] === "object" &&
          !Array.isArray(previous[key])
        )
          return [key, merge(record(previous[key]), record(value))];
        return [key, value];
      },
    ),
  );

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  clean: () => void;
};
type Notification = { method: string; params: unknown };
/** One local connection, request correlation map and ordered mailbox per live host. Never replays writes. */
export const makeWaveLink3 = Effect.fn(function* (options: {
  orm: EffectSQLiteNodeDatabase;
  emit: (inputs: readonly AutomationInput[]) => Workflow<void>;
  socket?: (port: number) => WebSocket;
}) {
  const lock = Semaphore.makeUnsafe(1);
  let configuration: WaveLink3Configuration = {
    enabled: false,
    port: 1884,
    meters: false,
    focusedApp: false,
  };
  let revision = 0;
  let socket: WebSocket | undefined;
  let closed = false;
  let connected = false;
  let halted = false;
  let lastError = "";
  let intakeError: string | null = null;
  let terminalError: string | null = null;
  let terminalDisconnected = false;
  let retryAt = 0;
  let sequence = 0;
  let pingAt = 0;
  let pongAt = 0;
  const requests = new Map<number, Pending>();
  const mailbox: Notification[] = [];
  const events: AutomationInput[] = [];
  let channels: RecordValue[] = [];
  let inputs: RecordValue[] = [];
  let outputs: RecordValue[] = [];
  let mixes: RecordValue[] = [];
  let mainOutput: RecordValue = {};
  const stop = (message: string) => {
    connected = false;
    const old = socket;
    socket = undefined;
    for (const request of requests.values()) {
      clearTimeout(request.timer);
      request.clean();
      request.reject(
        problem(
          `${message}. A dispatched write may have completed; inspect Wave Link before retrying.`,
        ),
      );
    }
    requests.clear();
    old?.terminate();
  };
  const emit = (name: WaveLink3EventName, id: string, data: unknown) => {
    if (events.length >= 128)
      throw problem("Wave Link 3 event intake exceeded 128 pending events");
    events.push({
      id: randomUUID(),
      type: "event",
      source: "elgato-wave-link-3",
      event: name,
      userId: "",
      fields: { id, data: publicValue(data) },
    });
  };
  const fail = (error: unknown) => {
    lastError = error instanceof Error ? error.message : String(error);
    terminalDisconnected ||= connected;
    terminalError ??= lastError;
    halted = true;
    stop(lastError);
  };
  const rpc = (
    method: string,
    params: unknown,
    signal: AbortSignal,
  ): Promise<unknown> => {
    if (signal.aborted)
      return Promise.reject(
        problem("Wave Link 3 operation cancelled before dispatch"),
      );
    const current = socket;
    if (!current || current.readyState !== WebSocket.OPEN || closed)
      return Promise.reject(problem("Wave Link 3 is disconnected"));
    if (requests.size >= 16 || current.bufferedAmount > 65536)
      return Promise.reject(problem("Wave Link 3 request capacity reached"));
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        requests.delete(id);
        clean();
        reject(
          problem(
            "Wave Link 3 operation cancelled after dispatch; delivery outcome is unknown",
          ),
        );
      };
      const clean = () => signal.removeEventListener("abort", abort);
      const timer = setTimeout(() => {
        requests.delete(id);
        clean();
        reject(
          problem(
            `Wave Link 3 ${method} acknowledgement timed out; a dispatched write may have completed`,
          ),
        );
      }, 5000);
      requests.set(id, { resolve, reject, timer, clean });
      signal.addEventListener("abort", abort, { once: true });
      current.send(
        JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        (error) => {
          if (!error) return;
          const pending = requests.get(id);
          if (!pending) return;
          clearTimeout(pending.timer);
          pending.clean();
          requests.delete(id);
          pending.reject(
            problem("Wave Link 3 send failed; delivery outcome is unknown"),
          );
        },
      );
    });
  };
  const read = async (method: string, signal: AbortSignal) =>
    record(projectWaveLink3(await rpc(method, null, signal)));
  const connect = async (signal: AbortSignal) => {
    signal.throwIfAborted();
    const current =
      options.socket?.(configuration.port) ??
      new WebSocket(
        providerEndpoint(`ws://127.0.0.1:${configuration.port}`, "wave-link-3"),
        {
          origin: "streamdeck://",
          maxPayload: 1048576,
          handshakeTimeout: 5000,
          followRedirects: false,
        },
      );
    socket = current;
    pingAt = pongAt = Date.now();
    current.on("pong", () => {
      if (socket === current) pongAt = Date.now();
    });
    current.on("message", (data) => {
      if (socket !== current || closed) return;
      try {
        const buffer = Array.isArray(data)
          ? Buffer.concat(data)
          : Buffer.isBuffer(data)
            ? data
            : Buffer.from(data);
        const value = record(JSON.parse(buffer.toString("utf8")));
        if (value.jsonrpc !== "2.0")
          throw problem("Wave Link 3 sent an invalid JSON-RPC frame");
        if (typeof value.id === "number") {
          const pending = requests.get(value.id);
          if (!pending) return;
          requests.delete(value.id);
          clearTimeout(pending.timer);
          pending.clean();
          if (value.error !== undefined) {
            const error = record(value.error);
            pending.reject(
              problem(
                `Wave Link 3 rejected request: ${String(error.message).slice(0, 500)}`,
              ),
            );
          } else if (Object.hasOwn(value, "result"))
            pending.resolve(value.result);
          else pending.reject(problem("Wave Link 3 response omitted result"));
        } else if (typeof value.method === "string") {
          if (mailbox.length >= 128)
            throw problem(
              "Wave Link 3 notification intake exceeded 128 pending messages; reconnect after intake recovers",
            );
          mailbox.push({
            method: value.method,
            params: projectWaveLink3(value.params),
          });
        } else throw problem("Wave Link 3 sent an invalid notification");
      } catch (error) {
        fail(error);
      }
    });
    current.on("error", (error) => {
      lastError = error.message;
    });
    current.on("close", () => {
      if (socket !== current || closed) return;
      const wasConnected = connected;
      stop("Wave Link 3 disconnected");
      retryAt = Date.now() + 5000;
      if (wasConnected)
        mailbox.push({
          method: "disconnected",
          params: { message: lastError },
        });
    });
    await new Promise<void>((resolve, reject) => {
      const clean = () => {
        signal.removeEventListener("abort", abort);
        current.off("open", opened);
        current.off("error", failed);
        current.off("close", ended);
      };
      const opened = () => {
        clean();
        resolve();
      };
      const failed = (error: Error) => {
        clean();
        reject(error);
      };
      const ended = () => {
        clean();
        reject(problem("Wave Link 3 closed during connection"));
      };
      const abort = () => {
        clean();
        reject(signal.reason);
        if (socket === current) stop("Wave Link 3 cancelled during connection");
      };
      current.once("open", opened);
      current.once("error", failed);
      current.once("close", ended);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
    });
    const info = record(await rpc("getApplicationInfo", null, signal));
    if (
      info.appID !== "EWL" ||
      typeof info.interfaceRevision !== "number" ||
      info.interfaceRevision < 1
    )
      throw problem("This endpoint is not a supported Wave Link 3 application");
    channels = list((await read("getChannels", signal)).channels);
    inputs = list((await read("getInputDevices", signal)).inputDevices);
    const output = await read("getOutputDevices", signal);
    outputs = list(output.outputDevices);
    mainOutput = record(output.mainOutput);
    mixes = list((await read("getMixes", signal)).mixes);
    if (configuration.focusedApp)
      await rpc(
        "setSubscription",
        { focusedAppChanged: { isEnabled: true } },
        signal,
      );
    if (configuration.meters)
      for (const type of ["input", "output", "channel", "mix"])
        await rpc(
          "setSubscription",
          { levelMeterChanged: { isEnabled: true, type, id: "all" } },
          signal,
        );
    if (closed || socket !== current)
      throw problem("Wave Link 3 connection changed during setup");
    connected = true;
    lastError = "";
    emit("connected", "", {
      port: configuration.port,
      version: typeof info.version === "string" ? info.version : "",
    });
  };
  const changed = (before: unknown, after: unknown) =>
    JSON.stringify(before) !== JSON.stringify(after);
  const update = (items: RecordValue[], patch: RecordValue) => {
    const id = identifier(patch.id);
    const before = items.find((item) => item.id === id);
    if (!before)
      throw problem(
        "Wave Link 3 changed an unknown resource; reconnect to refresh its baseline",
      );
    const after = merge(before, patch);
    return {
      before,
      after,
      items: items.map((item) => (item === before ? after : item)),
    };
  };
  const processNotification = (notification: Notification) => {
    const data = record(notification.params);
    switch (notification.method) {
      case "disconnected":
        emit("disconnected", "", data);
        return;
      case "channelsChanged":
        channels = list(data.channels);
        emit("channels.changed", "", identities(channels));
        return;
      case "inputDevicesChanged":
        inputs = list(data.inputDevices);
        emit("input.devices.changed", "", identities(inputs));
        return;
      case "mixesChanged":
        mixes = list(data.mixes);
        emit("mixes.changed", "", identities(mixes));
        return;
      case "outputDevicesChanged": {
        outputs = list(data.outputDevices);
        if (changed(mainOutput, data.mainOutput))
          emit("output.main.changed", "", data.mainOutput);
        mainOutput = record(data.mainOutput);
        return;
      }
      case "channelChanged": {
        const updateResult = update(channels, data);
        channels = updateResult.items;
        const { before, after } = updateResult;
        const id = identifier(after.id);
        emit("channel.changed", id, data);
        emit("channel.updated", id, data);
        if (changed(before.effects, after.effects))
          emit("channel.effects.changed", id, after.effects ?? []);
        if (changed(before.isMuted, after.isMuted))
          emit("channel.mute.changed", id, { isMuted: after.isMuted });
        const previousMixes = list(before.mixes ?? []);
        const currentMixes = list(after.mixes ?? []);
        for (const mix of currentMixes) {
          const previous = previousMixes.find((item) => item.id === mix.id);
          if (previous && changed(previous.isMuted, mix.isMuted))
            emit("channel.mute.changed", id, {
              mixId: identifier(mix.id),
              isMuted: mix.isMuted,
            });
        }
        if (
          changed(before.level, after.level) ||
          currentMixes.some((mix) =>
            changed(
              previousMixes.find((item) => item.id === mix.id)?.level,
              mix.level,
            ),
          )
        )
          emit("channel.volume.changed", id, {
            level: after.level ?? null,
            mixes: after.mixes ?? [],
          });
        return;
      }
      case "inputDeviceChanged": {
        const result = update(inputs, data);
        inputs = result.items;
        for (const input of list(data.inputs ?? [])) {
          const id = identifier(input.id);
          emit("input.updated", id, {
            ...input,
            deviceId: identifier(data.id),
          });
          const before = list(result.before.inputs).find(
            (item) => item.id === id,
          );
          const after = pick(list(result.after.inputs), id);
          if (changed(before?.gain, after.gain))
            emit("input.gain.changed", id, {
              deviceId: identifier(data.id),
              gain: after.gain ?? null,
            });
          if (changed(before?.dspEffects, after.dspEffects))
            emit("input.dsp-effects.changed", id, {
              deviceId: identifier(data.id),
              effects: after.dspEffects ?? [],
            });
        }
        return;
      }
      case "mixChanged": {
        const result = update(mixes, data);
        mixes = result.items;
        emit("mix.changed", identifier(data.id), data);
        emit("mix.updated", identifier(data.id), data);
        return;
      }
      case "outputDeviceChanged": {
        const result = update(outputs, data);
        outputs = result.items;
        for (const output of list(data.outputs ?? [])) {
          const id = identifier(output.id);
          emit("output.updated", id, {
            ...output,
            deviceId: identifier(data.id),
          });
          const before = list(result.before.outputs).find(
            (item) => item.id === id,
          );
          const after = pick(list(result.after.outputs), id);
          if (changed(before?.mixId, after.mixId))
            emit("output.mix.changed", id, {
              deviceId: identifier(data.id),
              mixId: after.mixId ?? null,
            });
        }
        return;
      }
      case "createProfileRequested":
        emit("profile.requested", "", data);
        return;
      case "focusedAppChanged":
        if (configuration.focusedApp)
          emit("app.focused", typeof data.id === "string" ? data.id : "", data);
        return;
      case "levelMeterChanged":
        if (configuration.meters) emit("meter.updated", "", data);
        return;
    }
  };
  const row = (yield* options.orm.select().from(waveLink3Configurations))[0];
  if (row) {
    configuration = Schema.decodeUnknownSync(WaveLink3ConfigurationSchema)(
      row.configuration,
    );
    revision = row.revision;
  }
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      closed = true;
      stop("Wave Link 3 owner stopped");
      mailbox.length = 0;
      events.length = 0;
    }),
  );
  const worker = workflow(
    Effect.gen(function* () {
      for (let i = 0; i < 32 && events.length; i++) {
        const delivery = yield* options.emit([events[0]]).pipe(Effect.result);
        if (delivery._tag === "Failure") {
          const error = delivery.failure;
          const retryable =
            error._tag === "PersistenceError"
              ? error.retryable === true
              : error.status === 429 || error.status === 503;
          if (!retryable) return yield* Effect.fail(error);
          // Keep the head event and its identity until durable admission succeeds.
          // Continue heartbeat and bounded notification processing during backpressure.
          intakeError = error.message;
          break;
        }
        events.shift();
        intakeError = null;
      }
      if (connected && socket) {
        if (Date.now() - pongAt > 30000) {
          stop("Wave Link 3 heartbeat expired");
          mailbox.push({
            method: "disconnected",
            params: { message: "Heartbeat expired" },
          });
          retryAt = Date.now() + 5000;
        } else if (Date.now() - pingAt >= 10000) {
          pingAt = Date.now();
          socket.ping();
        }
      }
      while (mailbox.length && events.length < 96) {
        const notification = mailbox.shift()!;
        processNotification(notification);
      }
      if (!mailbox.length && events.length < 126 && terminalError !== null) {
        if (terminalDisconnected)
          emit("disconnected", "", { message: terminalError });
        emit("error", "", { message: terminalError });
        terminalError = null;
        terminalDisconnected = false;
      }
      if (
        !closed &&
        configuration.enabled &&
        !halted &&
        !socket &&
        !mailbox.length &&
        !events.length &&
        retryAt <= Date.now()
      ) {
        yield* external(connect).pipe(
          Effect.catch((error) =>
            Effect.sync(() => {
              lastError = String(error);
              stop("Wave Link 3 setup failed");
              retryAt = Date.now() + 5000;
            }),
          ),
        );
      }
    }),
  );
  const { runObservers, wakeObservers } = observationLoop(
    () =>
      configuration.enabled ||
      events.length > 0 ||
      mailbox.length > 0 ||
      terminalError !== null,
  );
  yield* runObservers(
    lock
      .withPermits(1)(worker)
      .pipe(
        Effect.catch((error) => Effect.sync(() => fail(error))),
        Effect.andThen(Effect.sleep("50 millis")),
      ),
  ).pipe(forkLiveConsumer("Wave Link 3 observations"));

  const execute = (
    operation: WaveLink3Operation,
  ): Workflow<AutomationRuntimeFields> =>
    workflow(
      lock.withPermits(1)(
        Effect.gen(function* () {
          if (closed) throw problem("Wave Link 3 owner is closed");
          if (operation.type === "wave-link-3-status")
            return {
              revision,
              enabled: configuration.enabled,
              connected,
              halted,
              error: lastError || intakeError || "",
              port: configuration.port,
              channels: publicValue(identities(channels)),
              inputs: publicValue(
                inputs.flatMap((device) =>
                  list(device.inputs).map((input) => ({
                    deviceId: identifier(device.id),
                    inputId: identifier(input.id),
                    name: typeof input.name === "string" ? input.name : "",
                  })),
                ),
              ),
              outputs: publicValue(
                outputs.flatMap((device) =>
                  list(device.outputs).map((output) => ({
                    deviceId: identifier(device.id),
                    outputId: identifier(output.id),
                    name: typeof output.name === "string" ? output.name : "",
                  })),
                ),
              ),
              mixes: publicValue(identities(mixes)),
            };
          if (
            operation.type === "wave-link-3-configure" ||
            operation.type === "wave-link-3-remove"
          ) {
            if (mailbox.length || events.length || terminalError !== null)
              throw problem(
                "Wait for accepted Wave Link 3 events to drain before reconfiguring",
              );
            const next =
              operation.type === "wave-link-3-configure"
                ? operation.configuration
                : { ...configuration, enabled: false };
            return yield* Effect.uninterruptible(
              Effect.gen(function* () {
                const nextRevision = yield* options.orm.transaction((tx) =>
                  Effect.gen(function* () {
                    const previous = (yield* tx
                      .select()
                      .from(waveLink3Configurations)
                      .where(eq(waveLink3Configurations.id, "primary")))[0];
                    if (
                      (previous?.revision ?? 0) !== operation.expectedRevision
                    )
                      throw problem(
                        "Wave Link 3 configuration changed; read its status and retry with the current revision",
                      );
                    const value = (previous?.revision ?? 0) + 1;
                    yield* tx
                      .insert(waveLink3Configurations)
                      .values({
                        id: "primary",
                        revision: value,
                        configuration: next,
                      })
                      .onConflictDoUpdate({
                        target: waveLink3Configurations.id,
                        set: { revision: value, configuration: next },
                      });
                    return value;
                  }),
                );
                const wasConnected = connected;
                stop("Wave Link 3 configuration changed");
                if (wasConnected)
                  emit("disconnected", "", {
                    message: "Configuration changed",
                  });
                configuration = next;
                revision = nextRevision;
                halted = false;
                retryAt = 0;
                lastError = "";
                channels = [];
                inputs = [];
                outputs = [];
                mixes = [];
                mainOutput = {};
                wakeObservers();
                return {
                  configured: operation.type === "wave-link-3-configure",
                  removed: operation.type === "wave-link-3-remove",
                  revision,
                };
              }),
            );
          }
          if (!connected || halted)
            throw problem(
              `Connect Wave Link 3 before running this action${lastError ? `: ${lastError}` : ""}`,
            );
          const result = yield* external(
            async (signal): Promise<AutomationRuntimeFields> => {
              const write = async (method: string, params: unknown) => {
                await rpc(method, params, signal);
                return { acknowledged: true };
              };
              switch (operation.type) {
                case "wave-link-3-channel-read":
                case "wave-link-3-channel-app":
                case "wave-link-3-channel-volume":
                case "wave-link-3-channel-mute":
                case "wave-link-3-channel-mix-mute":
                case "wave-link-3-channel-effect": {
                  const channel = pick(
                    list((await read("getChannels", signal)).channels),
                    operation.channelId,
                  );
                  if (operation.type === "wave-link-3-channel-read")
                    return { channel: publicValue(channel) };
                  if (operation.type === "wave-link-3-channel-app") {
                    identifier(operation.appId);
                    return write("addToChannel", {
                      appId: operation.appId,
                      channelId: operation.channelId,
                    });
                  }
                  if (operation.type === "wave-link-3-channel-mute")
                    return write("setChannel", {
                      id: operation.channelId,
                      isMuted: toggle(operation.state, channel.isMuted),
                    });
                  if (operation.type === "wave-link-3-channel-effect") {
                    const effect = pick(
                      list(channel.effects),
                      operation.effectId,
                    );
                    return write("setChannel", {
                      id: operation.channelId,
                      effects: [
                        {
                          id: operation.effectId,
                          isEnabled: toggle(operation.state, effect.isEnabled),
                        },
                      ],
                    });
                  }
                  const mix = pick(list(channel.mixes), operation.mixId);
                  return write("setChannel", {
                    id: operation.channelId,
                    mixes: [
                      {
                        id: operation.mixId,
                        ...(operation.type === "wave-link-3-channel-volume"
                          ? {
                              level: percent(
                                operation.value,
                                mix.level,
                                operation.adjustment,
                              ),
                            }
                          : { isMuted: toggle(operation.state, mix.isMuted) }),
                      },
                    ],
                  });
                }
                case "wave-link-3-input-read":
                case "wave-link-3-input-mute":
                case "wave-link-3-input-gain":
                case "wave-link-3-input-balance":
                case "wave-link-3-input-gain-lock":
                case "wave-link-3-input-effect": {
                  const device = pick(
                    list((await read("getInputDevices", signal)).inputDevices),
                    operation.deviceId,
                  );
                  const input = pick(list(device.inputs), operation.inputId);
                  if (operation.type === "wave-link-3-input-read")
                    return {
                      deviceId: operation.deviceId,
                      input: publicValue(input),
                    };
                  let change: RecordValue;
                  switch (operation.type) {
                    case "wave-link-3-input-mute":
                      change = {
                        isMuted: toggle(operation.state, input.isMuted),
                      };
                      break;
                    case "wave-link-3-input-gain":
                      level(record(input.gain).value);
                      change = { gain: { value: percent(operation.value) } };
                      break;
                    case "wave-link-3-input-balance":
                      level(record(input.micPcMix).value);
                      change = {
                        micPcMix: { value: percent(operation.value) },
                      };
                      break;
                    case "wave-link-3-input-gain-lock":
                      if (typeof input.isGainLockOn !== "boolean")
                        throw problem("This input does not support gain lock");
                      change = {
                        isGainLockOn: toggle(
                          operation.state,
                          input.isGainLockOn,
                        ),
                      };
                      break;
                    case "wave-link-3-input-effect": {
                      const key = operation.dsp ? "dspEffects" : "effects";
                      const effect = pick(list(input[key]), operation.effectId);
                      if (effect.isSupported === false)
                        throw problem(
                          "This input does not support the selected effect",
                        );
                      change = {
                        [key]: [
                          {
                            id: operation.effectId,
                            isEnabled: toggle(
                              operation.state,
                              effect.isEnabled,
                            ),
                          },
                        ],
                      };
                      break;
                    }
                  }
                  return write("setInputDevice", {
                    id: operation.deviceId,
                    inputs: [{ id: operation.inputId, ...change }],
                  });
                }
                case "wave-link-3-mix-read":
                case "wave-link-3-mix-volume": {
                  const mix = pick(
                    list((await read("getMixes", signal)).mixes),
                    operation.mixId,
                  );
                  if (operation.type === "wave-link-3-mix-read")
                    return { mix: publicValue(mix) };
                  return write("setMix", {
                    id: operation.mixId,
                    level: percent(
                      operation.value,
                      mix.level,
                      operation.adjustment,
                    ),
                  });
                }
                case "wave-link-3-output-read":
                case "wave-link-3-output-volume":
                case "wave-link-3-output-mix": {
                  const response = await read("getOutputDevices", signal);
                  if (operation.type === "wave-link-3-output-read") {
                    const main = record(response.mainOutput);
                    const device = pick(
                      list(response.outputDevices),
                      identifier(main.outputDeviceId),
                    );
                    const deviceOutputs = list(device.outputs);
                    const output =
                      deviceOutputs.length === 1 &&
                      (!main.outputId || main.outputId === device.id)
                        ? deviceOutputs[0]
                        : pick(deviceOutputs, identifier(main.outputId));
                    return {
                      deviceId: identifier(device.id),
                      output: publicValue(output),
                    };
                  }
                  const device = pick(
                    list(response.outputDevices),
                    operation.deviceId,
                  );
                  pick(list(device.outputs), operation.outputId);
                  if (operation.type === "wave-link-3-output-mix")
                    pick(
                      list((await read("getMixes", signal)).mixes),
                      operation.mixId,
                    );
                  return write("setOutputDevice", {
                    outputDevice: {
                      id: operation.deviceId,
                      outputs: [
                        {
                          id: operation.outputId,
                          ...(operation.type === "wave-link-3-output-volume"
                            ? { level: percent(operation.value) }
                            : { mixId: operation.mixId }),
                        },
                      ],
                    },
                  });
                }
              }
            },
          );
          return result;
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
