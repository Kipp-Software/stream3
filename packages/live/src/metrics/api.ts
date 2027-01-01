import * as Effect from "effect/Effect";
import type { Metrics } from "./service.ts";
import type { Accounts } from "../accounts/service.ts";
import { RequestError } from "@stream3/workflows/errors";
import type { EffectApiHandlersFor } from "../api-router.ts";
import type { MetricsError } from "./errors.ts";

/** Custom metric authoring changes live intake and evaluation, never Studio drafts. */
export function metricHandlers(
  metrics: Effect.Success<typeof Metrics>,
  accounts: Pick<Accounts, "snapshot">,
) {
  return {
    "/api/metrics/source": ({ source, credentials }) => {
      if (
        accounts
          .snapshot()
          .some(
            (account) => account.provider === source.id && account.accountId,
          )
      )
        return Effect.fail(
          new RequestError("Manage this platform account in Connections."),
        );
      return metrics.configure(source, credentials);
    },
    "/api/metrics/source/remove": ({ id }) =>
      metrics.remove(id).pipe(Effect.as({ ok: true as const })),
    "/api/metrics/ingest": (input) => metrics.ingest(input),
    "/api/metrics/event": (input) => metrics.event(input),
    "/api/variables/save": ({ variables }) =>
      metrics.variables(variables).pipe(Effect.as({ ok: true as const })),
  } satisfies EffectApiHandlersFor<
    | "/api/metrics/source"
    | "/api/metrics/source/remove"
    | "/api/metrics/ingest"
    | "/api/metrics/event"
    | "/api/variables/save",
    MetricsError | RequestError
  >;
}
