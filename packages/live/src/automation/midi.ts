import { randomUUID } from "node:crypto";
import {
  reserveMidiLearning,
  changeMidiLearning,
  activeMidiLearning,
  type MidiLearning,
} from "./midi-learning.ts";
import * as Effect from "effect/Effect";
import { eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  canRunManuallyWithoutArguments,
  faderConflict,
  type MidiStatus,
  type AutomationFields,
} from "@stream3/contracts";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { EffectApiHandlersFor } from "../api-router.ts";
import { automationMidi } from "./control-schema.ts";
import { readAutomationCatalog } from "./catalog-reader.ts";

export const midiHandlers = (
  orm: EffectSQLiteNodeDatabase,
  status: () => MidiStatus,
  invokeInTransaction?: (
    input: { id: string; requestId: string; fields: AutomationFields },
    authorize: Workflow<string>,
  ) => Workflow<{ runId: string | null }>,
) => {
  let learning: MidiLearning = null;
  return {
    "/api/controls/midi/learn/session": () =>
      Effect.suspend(() => {
        const next = reserveMidiLearning(
          learning,
          randomUUID(),
          performance.now(),
        );
        if (next.type === "rejected")
          return Effect.fail(new RequestError(next.message, 409));
        learning = next.state;
        return Effect.succeed({
          sessionId: learning.sessionId,
          remainingMs: Math.max(0, learning.expiresAt - performance.now()),
        });
      }),
    "/api/controls/midi/learn": ({ active, sessionId }) =>
      Effect.suspend(() => {
        const next = changeMidiLearning(
          learning,
          sessionId,
          active,
          performance.now(),
        );
        if (next.type === "rejected")
          return Effect.fail(new RequestError(next.message, 409));
        learning = next.state;
        return Effect.succeed({ ok: true as const });
      }),
    "/api/controls/midi": () =>
      workflow(
        Effect.gen(function* () {
          const row = yield* orm
            .select()
            .from(automationMidi)
            .where(eq(automationMidi.id, 1))
            .get();
          return {
            ...(row?.json ?? { enabled: false, bindings: [] }),
            revision: row?.revision ?? 0,
            status: status(),
            learning: activeMidiLearning(learning, performance.now()),
          };
        }),
      ),
    "/api/controls/midi/fader": ({
      requestId,
      expectedRevision,
      index,
      value,
    }) =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            const row = yield* orm
              .select()
              .from(automationMidi)
              .where(eq(automationMidi.id, 1))
              .get();
            const binding = row?.json.bindings[index];
            if (
              !row?.json.enabled ||
              row.revision !== expectedRevision ||
              !binding ||
              binding.mode !== "fader" ||
              binding.enabled === false ||
              binding.kind !== "control" ||
              value < (binding.minimum ?? 0) ||
              value > (binding.maximum ?? 127) ||
              activeMidiLearning(learning, performance.now())
            )
              throw new RequestError(
                "MIDI fader mapping changed or learning is active.",
                409,
              );
            const current = status();
            if (
              !invokeInTransaction ||
              !current.connected ||
              !current.ports.some(
                (p) => p.id === binding.port && p.state !== "failed",
              )
            )
              throw new RequestError("The MIDI fader is disconnected.", 409);
            return yield* invokeInTransaction(
              {
                id: binding.automationId,
                requestId,
                fields: {
                  midiChannel: binding.channel,
                  midiControl: binding.number,
                  midiValue: value,
                },
              },
              Effect.succeed("local"),
            );
          }),
        ),
      ),
    "/api/controls/midi/save": (input) =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            const row = yield* orm
              .select()
              .from(automationMidi)
              .where(eq(automationMidi.id, 1))
              .get();
            if ((row?.revision ?? 0) !== input.expectedRevision)
              return yield* Effect.fail(
                new RequestError(
                  "MIDI mappings changed. Reload before saving",
                  409,
                ),
              );
            const conflict = faderConflict(input.bindings);
            if (conflict) throw new RequestError(conflict, 422);
            const available = (yield* readAutomationCatalog(orm)).rows;
            for (const binding of input.bindings) {
              if ((binding.minimum ?? 0) > (binding.maximum ?? 127))
                return yield* Effect.fail(
                  new RequestError("MIDI minimum must not exceed maximum"),
                );
              if (
                !available.some(
                  (row) =>
                    row.id === binding.automationId &&
                    canRunManuallyWithoutArguments(row.json.definition),
                )
              )
                return yield* Effect.fail(
                  new RequestError(
                    "MIDI bindings require an action with a manual trigger",
                  ),
                );
            }
            const next = {
              id: 1,
              revision: input.expectedRevision + 1,
              json: { enabled: input.enabled, bindings: input.bindings },
            };
            yield* orm
              .insert(automationMidi)
              .values(next)
              .onConflictDoUpdate({
                target: automationMidi.id,
                set: { revision: next.revision, json: next.json },
              });
            return { ok: true as const };
          }),
        ),
      ),
  } satisfies Omit<
    EffectApiHandlersFor<"/api/controls/midi">,
    `/api/controls/midi/output/${string}`
  >;
};
