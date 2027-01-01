import * as Effect from "effect/Effect";
import * as Deferred from "effect/Deferred";
import type { MidiOutput, MidiStatus } from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { EffectApiHandlersFor } from "../api-router.ts";

/** One helper takes each command once. An interrupted send is never replayed. */
export const makeMidiOutput = Effect.fn(function* (status: () => MidiStatus) {
  const pending = new Map<
    string,
    {
      message: MidiOutput;
      taken: boolean;
      done: Deferred.Deferred<void, RequestError>;
    }
  >();
  let seen = 0;
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      for (const job of pending.values())
        Deferred.doneUnsafe(
          job.done,
          Effect.fail(
            new RequestError("MIDI host stopped; send outcome is uncertain"),
          ),
        );
      pending.clear();
    }),
  );
  const send = (message: MidiOutput, id: string) =>
    workflow(
      Effect.scoped(
        Effect.gen(function* () {
          if (Date.now() - seen > 4000 || !status().connected)
            throw new RequestError("Connect MIDI before sending messages");
          if (!status().outputs?.some((port) => port.id === message.port))
            throw new RequestError("The MIDI output is disconnected");
          const done = Deferred.makeUnsafe<void, RequestError>();
          yield* Effect.acquireRelease(
            Effect.sync(() => {
              if (pending.size >= 32)
                throw new RequestError("MIDI output queue is full", 429);
              if (pending.has(id))
                throw new RequestError("MIDI send is already active", 409);
              pending.set(id, { message, taken: false, done });
            }),
            () =>
              Effect.sync(() => {
                pending.delete(id);
              }),
          );
          yield* Deferred.await(done).pipe(Effect.timeout("5 seconds"));
        }),
      ),
    );
  const handlers = {
    "/api/controls/midi/output/next": () =>
      Effect.sync(() => {
        seen = Date.now();
        for (const [id, job] of pending)
          if (!job.taken) {
            job.taken = true;
            return { id, message: job.message };
          }
        return null;
      }),
    "/api/controls/midi/output/complete": ({ id, error }) =>
      Effect.sync(() => {
        const job = pending.get(id);
        if (job?.taken)
          Deferred.doneUnsafe(
            job.done,
            error ? Effect.fail(new RequestError(error)) : Effect.void,
          );
        return { ok: true as const };
      }),
  } satisfies EffectApiHandlersFor<"/api/controls/midi/output">;
  return { send, handlers };
});
