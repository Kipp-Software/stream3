import { randomUUID } from "node:crypto";
import * as Effect from "effect/Effect";
import type { AutomationInput, StudioApp } from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import { workflow, type Workflow } from "@stream3/workflows";

type Connection = { accountId: string; sessionId: string };
type LossReason =
  | "transport"
  | "authentication"
  | "renewal"
  | "disabled"
  | "reconfigured";

/** One serial owner, one pending transition. An interrupted admission retains its
 * identity; retry never turns the same observation into a new automation input. */
export function integrationLifecycle(
  provider:
    | "streamelements"
    | "streamlabs"
    | "joysticktv"
    | StudioApp
    | "streamlabs-desktop",
  accept: (
    inputs: readonly AutomationInput[],
    observedAt: number,
  ) => Workflow<unknown>,
  failed: () => void,
) {
  const epoch = randomUUID();
  let sequence = 0;
  let connected: Connection | null = null;
  let everConnected = false;
  let pending: {
    input: AutomationInput;
    observedAt: number;
    next: Connection | null;
  } | null = null;
  const flush = workflow(
    Effect.gen(function* () {
      let attempts = 0;
      while (pending) {
        const transition = pending;
        const accepted = yield* accept(
          [transition.input],
          transition.observedAt,
        ).pipe(
          Effect.as(true),
          Effect.catch((error) => {
            failed();
            if (
              error instanceof RequestError &&
              [409, 410, 422].includes(error.status)
            ) {
              connected = transition.next;
              everConnected ||= connected !== null;
              pending = null;
              return Effect.fail(error);
            }
            return Effect.succeed(false);
          }),
        );
        if (accepted) {
          connected = transition.next;
          everConnected ||= connected !== null;
          pending = null;
        } else {
          yield* Effect.sleep(
            Math.min(60000, 5000 * 2 ** Math.min(attempts++, 4)),
          );
        }
      }
    }),
  );
  const transition = (next: Connection | null, reason: string) =>
    workflow(
      Effect.gen(function* () {
        yield* flush;
        if (!!connected === !!next) return;
        const connection = next ?? connected!;
        pending = {
          next,
          observedAt: Date.now(),
          input: {
            id: `integration:${epoch}:${++sequence}`,
            type: "event",
            source: provider,
            event: `${provider}.${next ? "connected" : "disconnected"}`,
            userId: "",
            fields: {
              account_id: connection.accountId,
              // These integrations have one saved connection keyed by provider.
              connection_id: provider,
              session_id: connection.sessionId,
              reason,
            },
          },
        };
        yield* flush;
      }),
    );
  return {
    flush,
    ready: (connection: Connection) =>
      Effect.suspend(() =>
        transition(connection, everConnected ? "reconnected" : "initial"),
      ),
    lost: (reason: LossReason) => transition(null, reason),
  };
}
