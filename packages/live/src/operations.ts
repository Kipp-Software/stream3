import * as Effect from "effect/Effect";
import * as Cause from "effect/Cause";
import * as Semaphore from "effect/Semaphore";
import { createHash } from "node:crypto";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { commandJournal, type CommandOwner } from "./command-journal.ts";
import { RequestError } from "@stream3/workflows/errors";
import { workflow, type Workflow } from "@stream3/workflows";

/** Promise scheduling belongs to the OBS adapter, not application workflows. */
export function serialExecutor() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(operation: () => Promise<T>): Promise<T> => {
    const result = tail.then(operation);
    tail = result.catch(() => {});
    return result;
  };
}
export function serialWorkflow() {
  return Semaphore.makeUnsafe(1).withPermits(1);
}

/** A durable attempt is reserved before execution. Failed or interrupted attempts
 * are never retried automatically, even if no acknowledgement reached the caller. */
export function commandExecutor(
  orm: EffectSQLiteNodeDatabase,
  {
    now = Date.now,
    owner = "host",
    schedule = serialWorkflow(),
  }: {
    now?: () => number;
    owner?: CommandOwner;
    schedule?: <A>(action: Workflow<A>) => Workflow<A>;
  } = {},
) {
  const journal = commandJournal(orm, owner);
  return <C extends { id: string; issuedAt: number }, A, E>(
    command: C,
    execute: (command: C) => Effect.Effect<A, E>,
    decodeReceipt: (value: unknown) => A,
  ) =>
    workflow(
      Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          const checkDeadline = () => {
            if (Math.abs(now() - command.issuedAt) > 10000)
              throw new RequestError(
                "Command expired. Refresh and try again.",
                409,
              );
          };
          checkDeadline();
          const receipt = yield* journal.begin(
            command.id,
            createHash("sha256").update(JSON.stringify(command)).digest("hex"),
          );
          if (receipt.duplicate)
            return { result: decodeReceipt(receipt.result), duplicate: true };
          const result = yield* restore(
            schedule(
              workflow(
                Effect.gen(function* () {
                  checkDeadline();
                  return yield* execute(command);
                }),
              ),
            ),
          ).pipe(
            Effect.onError((cause) =>
              journal
                .finish(
                  command.id,
                  Cause.hasInterrupts(cause)
                    ? { status: "interrupted" }
                    : { status: "failed", error: Cause.squash(cause) },
                )
                .pipe(Effect.orDie),
            ),
          );
          yield* journal.finish(command.id, { status: "complete", result });
          return { result, duplicate: false };
        }),
      ),
    );
}
