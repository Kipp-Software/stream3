import { OperationError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  audienceQuestionError,
  type AccountConnection,
  type AutomationPlatformOperation,
  type AutomationPlatformResult,
  type TwitchPredictionCreatePlan,
} from "@stream3/contracts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchPredictionCreateOperation = Extract<
  AutomationPlatformOperation,
  { provider: "twitch"; type: "prediction-create" }
>;
export class TwitchPredictionCreateError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
const detailsSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
      broadcaster_id: Schema.String.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(100),
      ),
      title: Schema.String.check(Schema.isMaxLength(45)),
      status: Schema.Literal("ACTIVE"),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});
export function predictionCreateDetails(
  value: unknown,
  accountId: string,
): AutomationPlatformResult | undefined {
  try {
    const row = Schema.decodeUnknownSync(detailsSchema)(value).data[0]!;
    if (row.broadcaster_id !== accountId) return;
    return {
      prediction_id: row.id,
      "prediction.Id": row.id,
      title: row.title,
      status: row.status.toLowerCase(),
      success: true,
      acknowledged: true,
      details_available: true,
    };
  } catch {
    return;
  }
}
export function predictionCreateFailure(
  state: TwitchModerationDispatch,
  details: AutomationPlatformResult | undefined,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 200)
      return (
        details ?? {
          success: true,
          acknowledged: true,
          details_available: false,
        }
      );
    if (state.status === 400 || state.status === 401 || state.status === 429)
      throw new TwitchPredictionCreateError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize prediction creation."
          : state.status === 429
            ? "Twitch rate-limited prediction creation. Wait before trying again."
            : "Twitch rejected prediction creation. Check the choices, duration, and whether another prediction is active.",
      );
  }
  if (state.phase !== "idle")
    throw new TwitchPredictionCreateError(
      "unknown",
      "Twitch did not confirm prediction creation. Check the channel before trying again.",
    );
  if (error instanceof TwitchPredictionCreateError) throw error;
  throw new TwitchPredictionCreateError(
    "failure",
    "Prediction creation could not be prepared. Check the Twitch connection and prediction settings.",
  );
}
export async function executeTwitchPredictionCreate(
  account: AccountConnection,
  operation: TwitchPredictionCreateOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  capture: (plan: TwitchPredictionCreatePlan) => void,
  prepare?: (plan: TwitchPredictionCreatePlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!account.accountId || !/^[1-9][0-9]{0,99}$/.test(account.accountId))
    throw new TwitchPredictionCreateError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  if (!account.scopes.includes("channel:manage:predictions"))
    throw new TwitchPredictionCreateError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:predictions.",
    );
  const invalid = audienceQuestionError(
    "predictions",
    operation.title,
    operation.outcomes,
    operation.duration,
  );
  if (invalid) throw new TwitchPredictionCreateError("failure", invalid);
  const plan: TwitchPredictionCreatePlan = {
    kind: "twitch-prediction-create",
    account_id: account.accountId,
    title: operation.title,
    outcomes: [...operation.outcomes],
    duration: operation.duration,
  };
  capture(structuredClone(plan));
  check();
  if (prepare) await prepare(structuredClone(plan));
  check();
  const value = await request("https://api.twitch.tv/helix/predictions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      broadcaster_id: plan.account_id,
      title: plan.title,
      outcomes: plan.outcomes.map((title) => ({ title })),
      prediction_window: plan.duration,
    }),
  });
  return (
    predictionCreateDetails(value, plan.account_id) ?? {
      success: true,
      acknowledged: true,
      details_available: false,
    }
  );
}
