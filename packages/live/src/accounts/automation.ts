import type {
  AutomationPlatformOperation,
  AutomationPlatformResult,
  PlatformPreparationPlan,
  PlatformProvider,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

type Kind = AutomationPlatformOperation["type"];
type Provider = AutomationPlatformOperation["provider"];
export type PlatformOperation<P extends Provider, K extends Kind> = Extract<
  AutomationPlatformOperation,
  { type: K }
> & { provider: P };

export type Prepare = (plan: PlatformPreparationPlan) => Promise<void>;
export type ControlSource =
  | { kind: "automation"; originChain?: readonly string[] }
  | { kind: "reserved-direct" };
type Handler<T> = (
  operation: T,
  signal: AbortSignal | undefined,
  prepare: Prepare | undefined,
  source: ControlSource,
) => Promise<AutomationPlatformResult>;

export type PlatformHandlers = {
  [P in Provider]: {
    [K in Kind as P extends PlatformProvider<K> ? K : never]: Handler<
      PlatformOperation<P, K>
    >;
  };
};

/** Only the schema-selected provider and operation may select their handler.
 * Prepared automation calls receive a durable permit from the account API.
 * Explicit audience commands already hold their own command journal reservation.
 */
export function bindPlatformControls(handlers: PlatformHandlers) {
  const dispatch: Handler<AutomationPlatformOperation> = async (
    operation: AutomationPlatformOperation,
    signal,
    prepare,
    source,
  ) => {
    if (!Object.hasOwn(handlers, operation.provider))
      throw new RequestError("Unsupported platform operation.", 422);
    const provider = handlers[operation.provider];
    if (!Object.hasOwn(provider, operation.type))
      throw new RequestError("Unsupported platform operation.", 422);
    // Indexing a correlated pair erases its payload refinement in TypeScript.
    const handler = (
      provider as Record<string, Handler<AutomationPlatformOperation>>
    )[operation.type];
    return handler(operation, signal, prepare, source);
  };
  return {
    automationControl: (
      operation: AutomationPlatformOperation,
      signal?: AbortSignal,
      prepare?: Prepare,
      originChain?: readonly string[],
    ) =>
      dispatch(operation, signal, prepare, { kind: "automation", originChain }),
    reservedControl: (
      operation: AutomationPlatformOperation,
      signal?: AbortSignal,
    ) => dispatch(operation, signal, undefined, { kind: "reserved-direct" }),
  };
}
