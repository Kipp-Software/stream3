import type { WorkflowError } from "@stream3/workflows";
import * as Effect from "effect/Effect";
import { RequestError } from "@stream3/workflows/errors";
import {
  decodeInput,
  decodeOutput,
  isApiPath,
  type ApiInput,
  type ApiOwner,
  type ApiPathsFor,
  type ApiOutput,
  type ApiPath,
} from "@stream3/contracts";

export type EffectApiHandlers<E> = {
  [P in ApiPath]: (input: ApiInput<P>) => Effect.Effect<ApiOutput<P>, E>;
};
export type RouteHandlers<O extends ApiOwner, E = WorkflowError> = Pick<
  EffectApiHandlers<E>,
  ApiPathsFor<O>
>;

/** Effect services keep cancellation and their typed failure channel at the same boundary. */
export function effectApiRouter<E>(handlers: Partial<EffectApiHandlers<E>>) {
  const invoke = <P extends ApiPath>(path: P, input: unknown) =>
    Effect.gen(function* () {
      const handler = handlers[path];
      if (!handler)
        return yield* Effect.fail(new RequestError("Not found", 404));
      const decoded = yield* Effect.try({
        try: () => decodeInput(path, input),
        catch: (error) => new RequestError((error as Error).message),
      });
      const result = yield* handler(decoded);
      return yield* Effect.try({
        try: () => decodeOutput(path, result),
        catch: (error) => new RequestError((error as Error).message),
      });
    });
  return {
    request: (
      path: string,
      input: unknown,
    ): Effect.Effect<unknown, E | RequestError> =>
      isApiPath(path) && Object.hasOwn(handlers, path)
        ? invoke(path, input)
        : Effect.fail(new RequestError("Not found", 404)),
  };
}

export type EffectApiHandlersFor<
  Prefix extends string,
  E = WorkflowError,
> = Pick<EffectApiHandlers<E>, Extract<ApiPath, `${Prefix}${string}`>>;
