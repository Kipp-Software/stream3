import * as Effect from "effect/Effect";
import type { WorkflowError } from "@stream3/workflows";
import type { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import type { AutomationInput } from "@stream3/contracts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { prepareTwitchRewardAdmission } from "../accounts/twitch-reward-admission.ts";

export type SourceAdmission =
  | { type: "accepted"; input: AutomationInput; bypassQueue: boolean }
  | {
      type: "rejected";
      input: AutomationInput;
      reason: "reward-subscriber-only" | "reward-subscription-unavailable";
    };

/** Transaction-local provider projections and policy. External reads belong to
 * account intake; the generic engine only consumes this admission decision. */
type SourceAdmissionStrategy = (
  orm: EffectSQLiteNodeDatabase,
  input: AutomationInput,
) => Effect.Effect<SourceAdmission, EffectDrizzleQueryError | WorkflowError>;
const strategies = new Map<string, SourceAdmissionStrategy>([
  ["twitch", prepareTwitchRewardAdmission],
]);
export function prepareSourceAdmission(
  orm: EffectSQLiteNodeDatabase,
  input: AutomationInput,
) {
  const strategy = strategies.get(input.source);
  return strategy
    ? strategy(orm, input)
    : Effect.succeed<SourceAdmission>({
        type: "accepted",
        input,
        bypassQueue: false,
      });
}
