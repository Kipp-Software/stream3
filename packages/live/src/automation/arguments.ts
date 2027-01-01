import * as Effect from "effect/Effect";
import {
  resolveActionArguments,
  type ActionArguments,
  type AutomationRuntimeFields,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

/** Share argument validation and defaults between durable admission and debugger replay. */
export function actionArguments(
  schema: ActionArguments | undefined,
  supplied: AutomationRuntimeFields | undefined,
) {
  return schema
    ? Effect.try({
        try: () => resolveActionArguments(schema, supplied ?? {}),
        catch: (error) =>
          new RequestError(
            error instanceof Error ? error.message : "Invalid action arguments",
            422,
          ),
      })
    : Effect.succeed(supplied);
}
