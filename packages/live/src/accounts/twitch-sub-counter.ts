import * as Schema from "effect/Schema";
import {
  TwitchSubCounterStateSchema,
  TwitchSubCounterSetPlanSchema,
  TwitchSubCounterSetResultSchema,
  twitchSubCounterGetResult,
  resolveTwitchSubCounterCount,
  twitchSubCounterSetPlanMatches,
  type TwitchSubCounterState,
  type TwitchSubCounterConfigure,
  type TwitchSubCounterSetPlan,
  type TwitchSubCounterSetOperation,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import { OperationError } from "@stream3/workflows/errors";

export class TwitchSubCounterError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export interface TwitchSubCounterHooks {
  read(
    accountId: string,
    current: () => boolean,
  ): Promise<TwitchSubCounterState | undefined>;
  configure(
    input: TwitchSubCounterConfigure,
    current: () => boolean,
  ): Promise<TwitchSubCounterState>;
  prepareSet(
    accountId: string,
    count: number,
    current: () => boolean,
  ): Promise<TwitchSubCounterSetPlan>;
  set(
    plan: TwitchSubCounterSetPlan,
    current: () => boolean,
  ): Promise<{ setResult: true }>;
}
export async function executeTwitchSubCounterGet(
  accountId: string,
  repo: Pick<TwitchSubCounterHooks, "read">,
  check: () => void,
): Promise<AutomationPlatformResult> {
  check();
  const selected = await repo.read(accountId, () => {
    check();
    return true;
  });
  check();
  if (selected === undefined)
    throw new TwitchSubCounterError(
      "failure",
      "Configure the local Twitch sub counter in Connections before reading it.",
    );
  const value = Schema.decodeUnknownSync(TwitchSubCounterStateSchema)(selected);
  if (value.accountId !== accountId)
    throw new TwitchSubCounterError(
      "failure",
      "The local Twitch sub counter account changed.",
    );
  return twitchSubCounterGetResult(value);
}
/** Capture both revisions under the existing permit; a quiet Set cannot redraw or retarget on replay. */
export async function executeTwitchSubCounterSet(
  accountId: string,
  operation: TwitchSubCounterSetOperation,
  repo: Pick<TwitchSubCounterHooks, "prepareSet" | "set">,
  check: () => void,
  committing: () => void,
  prepare?: (plan: TwitchSubCounterSetPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchSubCounterError(
      "failure",
      "Run local Twitch sub counter changes as a prepared automation.",
    );
  const count = resolveTwitchSubCounterCount(operation.count);
  if (count === undefined)
    throw new TwitchSubCounterError(
      "failure",
      "Sub counter count must be a nonnegative safe integer.",
    );
  check();
  const plan = Schema.decodeUnknownSync(TwitchSubCounterSetPlanSchema)(
    await repo.prepareSet(accountId, count, () => {
      check();
      return true;
    }),
  );
  check();
  if (
    plan.account_id !== accountId ||
    !twitchSubCounterSetPlanMatches(operation, plan)
  )
    throw new TwitchSubCounterError(
      "failure",
      "Prepared sub counter account or desired count changed.",
    );
  const selected = Object.freeze({ ...plan });
  await prepare(structuredClone(selected));
  check();
  committing();
  return Schema.decodeUnknownSync(TwitchSubCounterSetResultSchema)(
    await repo.set(selected, () => {
      check();
      return true;
    }),
  );
}
