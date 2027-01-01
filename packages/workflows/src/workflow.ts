import * as Schedule from "effect/Schedule";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { EffectDrizzleQueryError } from "drizzle-orm/effect-core/errors";
import { isSqlError } from "effect/sql/SqlError";
import { RequestError } from "./errors.ts";

export class PersistenceError extends Schema.TaggedError<PersistenceError>()(
  "PersistenceError",
  {
    message: Schema.String,
    retryable: Schema.optional(Schema.Boolean),
  },
) {}
export type WorkflowError = RequestError | PersistenceError;
export type Workflow<A, R = never> = Effect.Effect<A, WorkflowError, R>;

/** The application failure contract. SQL parameters never become public errors.
 * Expected exceptions from existing domain validators are adapted here; defects
 * and interruption remain in Effect's cause channel.
 */
export function workflow<A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Workflow<A, R> {
  return effect.pipe(
    Effect.catchCause((cause): Effect.Effect<never, WorkflowError> => {
      if (Cause.hasInterrupts(cause))
        return Effect.failCause(Cause.map(cause, failure));
      const defect = Cause.findDefect(cause);
      if (Result.isSuccess(defect) && defect.success instanceof RequestError)
        return Effect.fail(defect.success);
      return Effect.failCause(Cause.map(cause, failure));
    }),
  );
}
export function failure(error: unknown): WorkflowError {
  if (error instanceof RequestError || error instanceof PersistenceError)
    return error;
  if (error instanceof EffectDrizzleQueryError || isSqlError(error)) {
    const inner =
      error instanceof EffectDrizzleQueryError
        ? Cause.isCause(error.cause)
          ? Cause.squash(error.cause)
          : error.cause
        : error;
    const original = isSqlError(inner) ? inner.reason.cause : inner;
    return new PersistenceError({
      ...(isSqlError(inner) && inner.reason._tag === "LockTimeoutError"
        ? { retryable: true }
        : {}),
      message:
        original instanceof Error
          ? original.message
          : "Database operation failed",
    });
  }
  return new RequestError(
    error instanceof Error ? error.message : "Operation failed",
  );
}
export const external = <A>(
  run: (signal: AbortSignal) => Promise<A>,
): Workflow<A> =>
  Effect.tryPromise({
    try: run,
    catch: (error) =>
      error instanceof RequestError
        ? error
        : new RequestError(
            error instanceof Error ? error.message : "Operation failed",
          ),
  });

// Domain services can require a connection. Only a process owner imports the SQLite layer.
export {
  DatabaseConnection,
  commitTopic,
  projectionWriter,
  type ProjectionDraft,
} from "./connection.ts";

const retryDelayMs = 1000;
export type ConsumerFailure = (
  message: string,
  retryInMs: number,
  error?: WorkflowError,
) => void;

/** Restart only consumers that re-read durable work, current state or a
 * retained admission with a deduplicated identity. Never retry the external
 * action itself. */
export const superviseConsumer =
  (name: string, report?: ConsumerFailure) =>
  <A, E, R>(worker: Effect.Effect<A, E, R>) =>
    worker.pipe(
      Effect.sandbox,
      Effect.tapError((cause) => {
        if (Cause.hasInterrupts(cause)) return Effect.void;
        const failure = Result.getOrUndefined(Cause.findError(cause));
        const error =
          failure instanceof RequestError || failure instanceof PersistenceError
            ? failure
            : undefined;
        return Effect.sync(() =>
          report?.(
            error?.message ??
              name + " stopped unexpectedly. Retrying in one second.",
            retryDelayMs,
            error,
          ),
        ).pipe(
          Effect.catchDefect((error) =>
            Effect.logError(name + " reporter failed", error),
          ),
          // A reporter already surfaces expected failures such as a full queue.
          Effect.andThen(
            error && report && !Cause.hasDies(cause)
              ? Effect.void
              : Effect.logError(name, cause),
          ),
        );
      }),
      Effect.retry({
        schedule: Schedule.spaced(retryDelayMs),
        while: (cause) => !Cause.hasInterrupts(cause),
      }),
      Effect.catch(Effect.failCause),
    );
