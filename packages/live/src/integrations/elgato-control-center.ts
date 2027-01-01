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
import {
  ControlCenterDeviceSchema,
  type ControlCenterDevice,
  type ControlCenterOperation,
  type AutomationInput,
  type AutomationRuntimeFields,
} from "@stream3/contracts";
import { external, workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
export const controlCenterDevices = sqliteTable(
  "elgato_control_center_devices",
  {
    id: text().primaryKey(),
    revision: integer().notNull(),
    json: text({ mode: "json" }).$type<ControlCenterDevice>().notNull(),
  },
);
const LightSchema = Schema.Struct({
  on: Schema.Literals([0, 1]),
  brightness: Schema.Number.check(
    Schema.isBetween({ minimum: 0, maximum: 100 }),
  ),
  temperature: Schema.Number.check(
    Schema.isBetween({ minimum: 143, maximum: 344 }),
  ),
});
const LightsSchema = Schema.Struct({
  numberOfLights: Schema.Literal(1),
  lights: Schema.Tuple([LightSchema]),
});
const InfoSchema = Schema.Struct({
  serialNumber: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(200),
  ),
  displayName: Schema.String.check(Schema.isMaxLength(200)),
  productName: Schema.String.check(Schema.isMaxLength(200)),
  firmwareVersion: Schema.String.check(Schema.isMaxLength(100)),
});
type Snapshot = {
  light: typeof LightSchema.Type;
  info: typeof InfoSchema.Type;
  settings: string;
};
type State = {
  device: ControlCenterDevice;
  revision: number;
  snapshot: Snapshot | null;
  online: boolean;
  error: string;
  nextPoll: number;
  pending: AutomationInput[];
  lock: Semaphore.Semaphore;
};
const fail = (message: string) => new RequestError(message, 409);
const decode = <A>(
  schema: Schema.ConstraintDecoder<A, never>,
  value: unknown,
): A => {
  try {
    return Schema.decodeUnknownSync(schema)(value);
  } catch {
    throw fail("Invalid Control Center response or saved configuration");
  }
};
/** One bounded snapshot and ordered pending batch per configured physical light. */
export const makeControlCenter = Effect.fn(function* (options: {
  orm: EffectSQLiteNodeDatabase;
  emit: (inputs: readonly AutomationInput[]) => Workflow<void>;
  fetcher?: typeof fetch;
}) {
  const states = new Map<string, State>();
  const configurationLock = Semaphore.makeUnsafe(1);
  let closed = false;
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      closed = true;
    }),
  );
  const request = (device: ControlCenterDevice, path: string, body?: unknown) =>
    external(async (signal) => {
      const response = await (options.fetcher ?? fetch)(
        providerEndpoint(
          `http://${device.host}:${device.port}/elgato/${path}`,
          "control-center",
        ),
        {
          method: body === undefined ? "GET" : "PUT",
          headers: {
            accept: "application/json",
            ...(body === undefined
              ? {}
              : { "content-type": "application/json" }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
        },
      );
      if (!response.ok)
        throw fail(
          `Control Center device returned HTTP ${response.status}${body === undefined ? "" : "; write was not acknowledged"}`,
        );
      const reader = response.body?.getReader();
      if (!reader) throw fail("Empty Control Center response");
      let size = 0;
      const chunks: Uint8Array[] = [];
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 65536)
            throw fail("Control Center response exceeds 64 KiB");
          chunks.push(value);
        }
      } finally {
        await reader.cancel();
        reader.releaseLock();
      }
      return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    });
  const read = (state: State) =>
    workflow(
      Effect.gen(function* () {
        const light = decode(
          LightsSchema,
          yield* request(state.device, "lights"),
        ).lights[0]!;
        const info = decode(
          InfoSchema,
          yield* request(state.device, "accessory-info"),
        );
        const settings =
          JSON.stringify(yield* request(state.device, "lights/settings")) ??
          "null";
        return { light, info, settings };
      }),
    );
  const enqueue = (state: State, name: string, snapshot: Snapshot) => {
    state.pending.push({
      id: randomUUID(),
      type: "event",
      source: "elgato",
      event: `control-center.${name}`,
      userId: "",
      fields: {
        deviceId: state.device.id,
        name: snapshot.info.displayName || state.device.name,
        serialNumber: snapshot.info.serialNumber,
        power: snapshot.light.on === 1,
        brightness: snapshot.light.brightness,
        temperature: snapshot.light.temperature,
      },
    });
  };
  const observe = (state: State, next: Snapshot) => {
    const before = state.snapshot;
    if (before && before.info.serialNumber !== next.info.serialNumber)
      throw fail(
        "A different light replaced this endpoint; reconfigure before continuing",
      );
    if (!state.online) enqueue(state, "device-added", next);
    if (before) {
      if (before.light.on !== next.light.on) {
        enqueue(state, "power-changed", next);
        enqueue(state, next.light.on ? "powered-on" : "powered-off", next);
      }
      if (before.light.brightness !== next.light.brightness)
        enqueue(state, "brightness-changed", next);
      if (before.light.temperature !== next.light.temperature)
        enqueue(state, "temperature-changed", next);
      if (before.info.displayName !== next.info.displayName)
        enqueue(state, "renamed", next);
      if (
        before.settings !== next.settings ||
        before.info.firmwareVersion !== next.info.firmwareVersion
      )
        enqueue(state, "configuration-changed", next);
    }
    state.snapshot = next;
    state.online = true;
    state.error = "";
  };
  const flush = (state: State) =>
    workflow(
      Effect.gen(function* () {
        if (state.pending.length) {
          yield* options.emit(state.pending);
          state.pending = [];
        }
      }),
    );
  const poll = (state: State) =>
    workflow(
      Effect.gen(function* () {
        if (states.get(state.device.id) !== state) return;
        yield* flush(state);
        if (!state.device.enabled || state.nextPoll > Date.now()) return;
        state.nextPoll = Date.now() + state.device.pollIntervalMs;
        yield* read(state).pipe(
          Effect.flatMap((next) =>
            workflow(Effect.sync(() => observe(state, next))),
          ),
          Effect.catch((error) =>
            Effect.sync(() => {
              state.error = error.message.slice(0, 1000);
              if (state.online && state.snapshot)
                enqueue(state, "device-removed", state.snapshot);
              state.online = false;
            }),
          ),
        );
        yield* flush(state);
      }),
    );
  const create = (device: ControlCenterDevice, revision: number): State => ({
    device,
    revision,
    snapshot: null,
    online: false,
    error: "",
    nextPoll: 0,
    pending: [],
    lock: Semaphore.makeUnsafe(1),
  });
  const rows = yield* options.orm.select().from(controlCenterDevices);
  if (rows.length > 32)
    throw fail("Control Center supports at most 32 configured lights");
  for (const row of rows)
    states.set(
      row.id,
      create(decode(ControlCenterDeviceSchema, row.json), row.revision),
    );
  const { runObservers, wakeObservers } = observationLoop(() =>
    Array.from(states.values()).some(
      (state) => state.device.enabled || state.pending.length > 0,
    ),
  );
  yield* runObservers(
    Effect.gen(function* () {
      yield* Effect.forEach(
        [...states.values()],
        (state) =>
          state.lock
            .withPermits(1)(poll(state))
            .pipe(Effect.catch(() => Effect.void)),
        { concurrency: 4, discard: true },
      );
      yield* Effect.sleep(250);
    }),
  ).pipe(forkLiveConsumer("Control Center observations"));
  const execute = (
    operation: ControlCenterOperation,
  ): Workflow<AutomationRuntimeFields> =>
    workflow(
      Effect.gen(function* () {
        if (closed) throw fail("Control Center owner is closed");
        if (operation.type === "control-center-configure")
          return yield* configurationLock.withPermits(1)(
            workflow(
              Effect.gen(function* () {
                const previous = states.get(operation.device.id);
                if (
                  [...states.values()].some(
                    (state) =>
                      state.device.id !== operation.device.id &&
                      state.device.host.toLowerCase() ===
                        operation.device.host.toLowerCase() &&
                      state.device.port === operation.device.port,
                  )
                )
                  throw fail(
                    "This Control Center endpoint is already configured; reuse its device ID",
                  );
                if (!previous && states.size >= 32)
                  throw fail("Configure at most 32 Control Center lights");
                const update = workflow(
                  Effect.gen(function* () {
                    if (previous?.pending.length)
                      throw fail(
                        "Wait for Control Center events to drain before reconfiguring",
                      );
                    const revision = yield* options.orm.transaction((tx) =>
                      workflow(
                        Effect.gen(function* () {
                          const current = (yield* tx
                            .select()
                            .from(controlCenterDevices)
                            .where(
                              eq(controlCenterDevices.id, operation.device.id),
                            ))[0];
                          if (
                            (current?.revision ?? 0) !==
                            operation.expectedRevision
                          )
                            throw fail(
                              "Control Center configuration changed; refresh its revision",
                            );
                          const revision = operation.expectedRevision + 1;
                          yield* tx
                            .insert(controlCenterDevices)
                            .values({
                              id: operation.device.id,
                              revision,
                              json: operation.device,
                            })
                            .onConflictDoUpdate({
                              target: controlCenterDevices.id,
                              set: { revision, json: operation.device },
                            });
                          return revision;
                        }),
                      ),
                    );
                    states.set(
                      operation.device.id,
                      create(operation.device, revision),
                    );
                    wakeObservers();
                    return {
                      deviceId: operation.device.id,
                      revision,
                    } as AutomationRuntimeFields;
                  }),
                );
                return yield* previous
                  ? previous.lock.withPermits(1)(Effect.uninterruptible(update))
                  : Effect.uninterruptible(update);
              }),
            ),
          );
        const state = states.get(operation.deviceId);
        if (!state) throw fail("Configure this Control Center light first");
        return yield* state.lock.withPermits(1)(
          workflow(
            Effect.gen(function* () {
              if (states.get(operation.deviceId) !== state)
                throw fail("Control Center configuration changed");
              if (operation.type === "control-center-status")
                return {
                  deviceId: state.device.id,
                  revision: state.revision,
                  status: !state.device.enabled
                    ? "disabled"
                    : state.error
                      ? "degraded"
                      : state.online
                        ? "connected"
                        : "connecting",
                  error: state.error,
                } as AutomationRuntimeFields;
              if (operation.type === "control-center-remove") {
                yield* flush(state);
                return yield* Effect.uninterruptible(
                  workflow(
                    Effect.gen(function* () {
                      yield* options.orm.transaction((tx) =>
                        workflow(
                          Effect.gen(function* () {
                            const row = (yield* tx
                              .select()
                              .from(controlCenterDevices)
                              .where(
                                eq(controlCenterDevices.id, state.device.id),
                              ))[0];
                            if (row?.revision !== operation.expectedRevision)
                              throw fail(
                                "Control Center configuration changed; refresh its revision",
                              );
                            yield* tx
                              .delete(controlCenterDevices)
                              .where(
                                eq(controlCenterDevices.id, state.device.id),
                              );
                          }),
                        ),
                      );
                      state.device = { ...state.device, enabled: false };
                      states.delete(state.device.id);
                      return { removed: true } as AutomationRuntimeFields;
                    }),
                  ),
                );
              }
              if (!state.device.enabled)
                throw fail(
                  "Enable this Control Center light before changing it",
                );
              yield* flush(state);
              const before = yield* read(state);
              if (
                state.snapshot &&
                state.snapshot.info.serialNumber !== before.info.serialNumber
              )
                throw fail("The configured light identity changed");
              observe(state, before);
              yield* flush(state);
              const patch =
                operation.type === "control-center-power"
                  ? {
                      on:
                        operation.state === "toggle"
                          ? 1 - before.light.on
                          : operation.state === "on"
                            ? 1
                            : 0,
                    }
                  : operation.type === "control-center-brightness"
                    ? { brightness: operation.brightness }
                    : { temperature: operation.temperature };
              const result = decode(
                LightsSchema,
                yield* request(state.device, "lights", {
                  numberOfLights: 1,
                  lights: [patch],
                }),
              );
              for (const [key, value] of Object.entries(patch))
                if (
                  result.lights[0]![key as keyof typeof LightSchema.Type] !==
                  value
                )
                  throw fail(
                    "Light returned a different value; write outcome requires inspection",
                  );
              observe(state, { ...before, light: result.lights[0]! });
              return {
                acknowledged: true,
                deviceId: state.device.id,
              } as AutomationRuntimeFields;
            }),
          ),
        );
      }),
    );
  return {
    execute,
    settings: () =>
      [...states.values()].map((state) => ({
        device: { ...state.device },
        revision: state.revision,
        connected: state.online,
        error: state.error ?? "",
      })),
  };
});
