import { forkLiveConsumer } from "../activation.ts";
import * as Effect from "effect/Effect";
import * as Deferred from "effect/Deferred";
import * as Semaphore from "effect/Semaphore";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  resourcePage,
  resourceSnapshot,
  streamDeckPageSize,
  type StreamDeckResource,
} from "@stream3/contracts";
import type {
  AutomationInput,
  AutomationRuntimeFields,
  StreamDeckInfo,
  StreamDeckOperation,
  StreamDeckCommand,
  StreamDeckPollInput,
  StreamDeckPollOutput,
} from "@stream3/contracts";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { automationControls as controls } from "../automation/control-schema.ts";

type Session = {
  id: string;
  seen: number;
  info: StreamDeckInfo;
  fingerprint: string;
};
// A key can appear more than once on an adapter. Keep mirrored visuals
// together only when every visible instance still refers to the same action.
function visibleButton(info: StreamDeckInfo, id: string) {
  const buttons = info.buttons.filter((button) => button.buttonId === id);
  const [first] = buttons;
  return first &&
    buttons.every(
      (button) =>
        button.kind === first.kind && button.actionId === first.actionId,
    )
    ? first
    : undefined;
}
/** Profile switching is limited to device-specific profiles in the adapter manifest. */
function requireProfile(
  info: StreamDeckInfo,
  operation: Extract<StreamDeckOperation, { deviceId: string }>,
) {
  const device = info.devices.find((d) => d.id === operation.deviceId);
  if (!device)
    throw new RequestError(
      "The selected Stream Deck device is disconnected",
      409,
    );
  if (
    operation.type === "stream-deck-profile" &&
    !info.profiles?.some(
      (p) => p.name === operation.profile && p.deviceType === device.type,
    )
  )
    throw new RequestError(
      "Choose a bundled profile for the selected Stream Deck device",
      409,
    );
}
/** Exclude aliases shared by unrelated actions. Expose no automation IDs. */
function deckResources(
  info: StreamDeckInfo,
  actionIds: readonly string[],
  operation: Extract<StreamDeckOperation, { type: "stream-deck-resources" }>,
) {
  const rows: StreamDeckResource[] = [
    ...info.devices.map((d) => ({
      kind: "device" as const,
      id: d.id,
      name: d.name || d.id,
      deviceType: d.type,
    })),
    ...(info.profiles ?? []).map((p) => ({
      kind: "profile" as const,
      id: p.name,
      name: p.name,
      deviceType: p.deviceType,
    })),
    ...info.buttons
      .filter(
        (b) =>
          (!b.actionId || actionIds.includes(b.actionId)) &&
          visibleButton(info, b.buttonId) === b,
      )
      .map((b) => ({ kind: b.kind, id: b.buttonId, name: b.buttonId })),
  ];
  const result = resourcePage(
    resourceSnapshot(rows),
    operation,
    streamDeckPageSize,
  );
  if (!result)
    throw new RequestError(
      "Stream Deck resources changed. Refresh from the first page.",
      409,
    );
  return result;
}
type Job = {
  controlId: string;
  sessionId: string;
  operation: StreamDeckCommand;
  automationId: string;
  button: StreamDeckInfo["buttons"][number] | undefined;
  taken: boolean;
  done: Deferred.Deferred<AutomationRuntimeFields, RequestError>;
};
export const streamDeckLimits = {
  sessions: 32,
  commands: 32,
  leaseMs: 10000,
  commandMs: 5000,
};
/** One scoped owner per host; a claimed command is never replayed after a lost response. */
export const makeStreamDeck = Effect.fn(function* (options: {
  orm: EffectSQLiteNodeDatabase;
  emit: (inputs: readonly AutomationInput[]) => Workflow<void>;
}) {
  const sessions = new Map<string, Session>();
  const pending = new Map<string, Job>();
  const lock = Semaphore.makeUnsafe(1);
  const event = (
    controlId: string,
    session: Session,
    name: string,
  ): AutomationInput => ({
    id: randomUUID(),
    type: "event",
    source: "elgato",
    event: `stream-deck.${name}`,
    userId: "",
    fields: {
      control_id: controlId,
      session_id: session.id,
      application_version: session.info.applicationVersion,
      platform: session.info.platform,
      device_count: session.info.devices.length,
      button_count: session.info.buttons.length,
      devices_json: JSON.stringify(session.info.devices),
    },
  });
  const emit = (controlId: string, session: Session, name: string) =>
    options.emit([event(controlId, session, name)]);
  const failJobs = (controlId: string) => {
    for (const job of pending.values())
      if (job.controlId === controlId)
        Deferred.doneUnsafe(
          job.done,
          Effect.fail(
            new RequestError(
              job.taken
                ? "Stream Deck disconnected after dispatch; outcome is unknown"
                : "Stream Deck disconnected before dispatch",
              409,
            ),
          ),
        );
  };
  const expire = workflow(
    Effect.gen(function* () {
      for (const [controlId, session] of sessions) {
        if (Date.now() - session.seen <= streamDeckLimits.leaseMs) continue;
        yield* emit(controlId, session, "disconnected");
        sessions.delete(controlId);
        failJobs(controlId);
      }
    }),
  );
  yield* Effect.forever(
    lock
      .withPermits(1)(expire)
      .pipe(
        Effect.catch((error) =>
          Effect.logWarning(`Stream Deck lifecycle: ${error.message}`),
        ),
        Effect.andThen(Effect.sleep("1 second")),
      ),
  ).pipe(forkLiveConsumer("Stream Deck session expiry"));
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      for (const controlId of sessions.keys()) failJobs(controlId);
      sessions.clear();
      pending.clear();
    }),
  );
  const allowedActions = (controlId: string) =>
    workflow(
      Effect.gen(function* () {
        const grant = yield* options.orm
          .select()
          .from(controls)
          .where(eq(controls.id, controlId))
          .get();
        return grant?.actionIds ?? [];
      }),
    );
  const execute = (
    operation: StreamDeckOperation,
    automationId: string,
    requestId: string,
  ): Workflow<AutomationRuntimeFields> =>
    workflow(
      Effect.scoped(
        Effect.gen(function* () {
          const allowed = yield* allowedActions(operation.controlId);
          if (!allowed.includes(automationId))
            throw new RequestError(
              "This action is not granted access to the Stream Deck connection",
              403,
            );
          const session = sessions.get(operation.controlId);
          if (!session || Date.now() - session.seen > streamDeckLimits.leaseMs)
            throw new RequestError(
              "Connect the stream3 Stream Deck plugin before sending commands",
              409,
            );
          if (operation.type === "stream-deck-resources")
            return deckResources(session.info, allowed, operation);
          if ("deviceId" in operation) requireProfile(session.info, operation);
          const button =
            "buttonId" in operation
              ? visibleButton(session.info, operation.buttonId)
              : undefined;
          if (
            "buttonId" in operation &&
            (!button || (button.actionId && !allowed.includes(button.actionId)))
          )
            throw new RequestError(
              "No unique visible Stream Deck button has that ID",
              404,
            );
          const done = Deferred.makeUnsafe<
            AutomationRuntimeFields,
            RequestError
          >();
          const job: Job = {
            controlId: operation.controlId,
            sessionId: session.id,
            operation:
              operation.type === "stream-deck-assign"
                ? { ...operation, assignmentId: randomUUID() }
                : operation,
            button,
            automationId,
            taken: false,
            done,
          };
          yield* Effect.acquireRelease(
            Effect.sync(() => {
              if (pending.size >= streamDeckLimits.commands)
                throw new RequestError(
                  "Stream Deck command queue is full",
                  429,
                );
              if (pending.has(requestId))
                throw new RequestError(
                  "Stream Deck command already active",
                  409,
                );
              pending.set(requestId, job);
            }),
            () =>
              Effect.sync(() => {
                pending.delete(requestId);
              }),
          );
          return yield* Deferred.await(done).pipe(
            Effect.timeoutOrElse({
              duration: `${streamDeckLimits.commandMs} millis`,
              orElse: () =>
                Effect.fail(
                  new RequestError(
                    job.taken
                      ? "Stream Deck command acknowledgment timed out; outcome is unknown"
                      : "Stream Deck did not take the command before timeout",
                    504,
                  ),
                ),
            }),
          );
        }),
      ),
    );
  const poll = (
    grant: { id: string; actionIds: readonly string[] },
    input: StreamDeckPollInput,
  ): Workflow<StreamDeckPollOutput> =>
    workflow(
      lock.withPermits(1)(
        Effect.gen(function* () {
          yield* expire;
          const existing = sessions.get(grant.id);
          if (existing && existing.id !== input.sessionId)
            throw new RequestError(
              "This control connection is already used by another Stream Deck session",
              409,
            );
          if (!existing && sessions.size >= streamDeckLimits.sessions)
            throw new RequestError("Stream Deck session capacity reached", 429);
          const info: StreamDeckInfo = {
            ...input.info,
            buttons: input.info.buttons.filter(
              (button) =>
                !button.actionId || grant.actionIds.includes(button.actionId),
            ),
          };
          if (
            new Set(info.devices.map((d) => d.id)).size !==
              info.devices.length ||
            new Set(info.profiles?.map((p) => p.name)).size !==
              (info.profiles?.length ?? 0)
          )
            throw new RequestError(
              "Stream Deck device and profile IDs must be unique",
              400,
            );
          const rotations: AutomationInput[] = [];
          for (const rotation of input.rotations ?? []) {
            // Check the whole report before filtering. A second, denied
            // control with this alias still makes the turn ambiguous.
            const matches = input.info.buttons.filter(
              (button) => button.buttonId === rotation.buttonId,
            );
            const [button] = matches;
            if (
              matches.length !== 1 ||
              button?.kind !== "dial" ||
              (button.actionId && !grant.actionIds.includes(button.actionId))
            )
              throw new RequestError(
                "Choose a visible granted Stream Deck dial",
                409,
              );
            rotations.push({
              id: randomUUID(),
              type: "event",
              source: "elgato",
              event: "stream-deck.dial-rotated",
              userId: "",
              fields: {
                control_id: grant.id,
                session_id: input.sessionId,
                button_id: rotation.buttonId,
                assignment_id: rotation.assignmentId,
                ticks: rotation.ticks,
                pressed: rotation.pressed,
              },
            });
          }
          const fingerprint = JSON.stringify(info);
          const next: Session = {
            id: input.sessionId,
            seen: Date.now(),
            info,
            fingerprint,
          };
          if (!existing) {
            yield* options.emit([
              event(grant.id, next, "connected"),
              event(grant.id, next, "info"),
            ]);
          } else if (existing.fingerprint !== fingerprint)
            yield* emit(grant.id, next, "info");
          sessions.set(grant.id, next);
          if (rotations.length) yield* options.emit(rotations);
          if (input.completion) {
            const job = pending.get(input.completion.id);
            if (
              job &&
              job.controlId === grant.id &&
              job.sessionId === input.sessionId &&
              job.taken
            )
              Deferred.doneUnsafe(
                job.done,
                input.completion.error
                  ? Effect.fail(new RequestError(input.completion.error))
                  : input.completion.matched === 0
                    ? Effect.fail(
                        new RequestError(
                          "No Stream Deck command target acknowledged",
                          409,
                        ),
                      )
                    : Effect.succeed({
                        ...(job.operation.type === "stream-deck-assign"
                          ? { assignmentId: job.operation.assignmentId }
                          : {}),
                        sent: true,
                        matched: input.completion.matched,
                      }),
              );
          }
          for (const [id, job] of pending) {
            if (
              job.controlId !== grant.id ||
              job.sessionId !== input.sessionId ||
              job.taken
            )
              continue;
            const currentGrant = yield* options.orm
              .select()
              .from(controls)
              .where(eq(controls.id, grant.id))
              .get();
            if (!currentGrant?.actionIds.includes(job.automationId)) {
              Deferred.doneUnsafe(
                job.done,
                Effect.fail(
                  new RequestError(
                    "Stream Deck grant was revoked before dispatch",
                    403,
                  ),
                ),
              );
              continue;
            }
            if ("deviceId" in job.operation) {
              try {
                requireProfile(info, job.operation);
              } catch (error) {
                if (!(error instanceof RequestError)) throw error;
                Deferred.doneUnsafe(job.done, Effect.fail(error));
                continue;
              }
            }
            const visible =
              job.button && visibleButton(info, job.button.buttonId);
            if (
              job.button &&
              (!visible ||
                visible.actionId !== job.button.actionId ||
                visible.kind !== job.button.kind)
            ) {
              Deferred.doneUnsafe(
                job.done,
                Effect.fail(
                  new RequestError(
                    "Stream Deck key changed before dispatch",
                    409,
                  ),
                ),
              );
              continue;
            }
            job.taken = true;
            return {
              command: {
                id,
                actionIds: currentGrant.actionIds,
                operation: job.operation,
              },
            };
          }
          return { command: null };
        }),
      ),
    );
  const close = (controlId: string, sessionId: string) =>
    workflow(
      lock.withPermits(1)(
        Effect.gen(function* () {
          const session = sessions.get(controlId);
          if (session?.id === sessionId) {
            yield* emit(controlId, session, "disconnected");
            sessions.delete(controlId);
            failJobs(controlId);
          }
          return { ok: true as const };
        }),
      ),
    );
  return {
    execute,
    poll,
    close,
    devices(controlId: string) {
      const session = sessions.get(controlId);
      if (!session || Date.now() - session.seen > streamDeckLimits.leaseMs)
        return;
      return {
        controlId,
        devices: [...session.info.devices],
        profiles: [...(session.info.profiles ?? [])],
      };
    },
    visibleKeys(controlId: string) {
      const session = sessions.get(controlId);
      if (!session || Date.now() - session.seen > streamDeckLimits.leaseMs)
        return [];
      return session.info.buttons.filter(
        (button) =>
          button.kind === "key" &&
          visibleButton(session.info, button.buttonId) === button,
      );
    },
  };
});
export type StreamDeckOwner = Effect.Success<ReturnType<typeof makeStreamDeck>>;
