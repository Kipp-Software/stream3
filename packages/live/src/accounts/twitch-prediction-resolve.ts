import { OperationError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  resolveTwitchPredictionWinner,
  TwitchPredictionResolveIdResultSchema,
  TwitchPredictionResolveLatestResultSchema,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchPredictionResolveOperation,
  type TwitchPredictionResolvePlan,
} from "@stream3/contracts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
import {
  predictionSnapshotFields,
  twitchPredictionSnapshotSchema,
} from "./twitch-prediction-snapshot.ts";
export class TwitchPredictionResolveError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const owner = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(100),
);
const status = Schema.Literals(["ACTIVE", "LOCKED", "CANCELED", "RESOLVED"]);
const envelope = Schema.Struct({
  data: Schema.Array(Schema.Unknown).check(Schema.isMaxLength(1)),
});
const identity = Schema.Struct({ id, broadcaster_id: owner, status });
const outcomes = Schema.Array(
  Schema.Struct({
    id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
    title: Schema.String.check(Schema.isMaxLength(25)),
  }),
).check(Schema.isMinLength(2), Schema.isMaxLength(10));
export function predictionResolveDetails(
  value: unknown,
  plan: TwitchPredictionResolvePlan,
): AutomationPlatformResult | undefined {
  try {
    const raw = Schema.decodeUnknownSync(envelope)(value).data[0];
    const row = Schema.decodeUnknownSync(
      Schema.Struct({ ...identity.fields, winning_outcome_id: id }),
    )(raw);
    if (
      row.broadcaster_id !== plan.account_id ||
      row.id !== plan.prediction_id ||
      row.status !== "RESOLVED" ||
      row.winning_outcome_id !== plan.winning_outcome_id
    )
      return;
    if (plan.selection === "id") {
      const detail = Schema.decodeUnknownSync(
        Schema.Struct({ title: Schema.String.check(Schema.isMaxLength(45)) }),
      )(raw);
      return Schema.decodeUnknownSync(TwitchPredictionResolveIdResultSchema)({
        prediction_id: row.id,
        title: detail.title,
        status: "resolved",
        acknowledged: true,
        details_available: true,
      });
    }
    const snapshot = Schema.decodeUnknownSync(
      twitchPredictionSnapshotSchema(512),
    )(raw);
    if (
      snapshot.outcomes.length !== plan.outcomes.length ||
      snapshot.outcomes.some(
        (item, index) =>
          item.id !== plan.outcomes[index]!.id ||
          item.title !== plan.outcomes[index]!.title,
      )
    )
      return;
    const index = snapshot.outcomes.findIndex(
      (item) => item.id === plan.winning_outcome_id,
    );
    const winner = snapshot.outcomes[index];
    if (!winner) return;
    return Schema.decodeUnknownSync(TwitchPredictionResolveLatestResultSchema)({
      active: false,
      ...predictionSnapshotFields(snapshot),
      "prediction.winningIndex": index,
      "prediction.winningCutcome.title": winner.title,
      "prediction.winningOutcome.id": winner.id,
      "prediction.winningOutcome.color": winner.color,
      "prediction.winningOutcome.points": winner.channel_points,
      "prediction.winningOutcome.users": winner.users,
      success: true,
      acknowledged: true,
      details_available: true,
    });
  } catch {
    return;
  }
}
export function predictionResolveFallback(
  latest: boolean,
): AutomationPlatformResult {
  return latest
    ? { success: true, acknowledged: true, details_available: false }
    : { acknowledged: true, details_available: false };
}
export function predictionResolveFailure(
  state: TwitchModerationDispatch,
  details: AutomationPlatformResult | undefined,
  error: unknown,
  latest: boolean,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 200)
      return details ?? predictionResolveFallback(latest);
    if ([400, 401, 404].includes(state.status))
      throw new TwitchPredictionResolveError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize resolving predictions."
          : "Twitch rejected prediction resolution. Check the selected prediction and winner before trying again.",
      );
  }
  if (state.phase !== "idle")
    throw new TwitchPredictionResolveError(
      "unknown",
      "Twitch did not confirm prediction resolution. Check the channel before trying again.",
    );
  if (error instanceof TwitchPredictionResolveError) throw error;
  throw new TwitchPredictionResolveError(
    "failure",
    "Prediction resolution could not be prepared. Check the Twitch connection and winner selection.",
  );
}
export async function executeTwitchPredictionResolve(
  account: AccountConnection,
  operation: TwitchPredictionResolveOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  capture: (plan: TwitchPredictionResolvePlan) => void,
  prepare?: (plan: TwitchPredictionResolvePlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  const latest = operation.type === "prediction-resolve-latest";
  if (latest && !prepare)
    throw new TwitchPredictionResolveError(
      "failure",
      "Run latest prediction resolution as an automation.",
    );
  if (!account.accountId || !/^[1-9][0-9]{0,99}$/.test(account.accountId))
    throw new TwitchPredictionResolveError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  if (!account.scopes.includes("channel:manage:predictions"))
    throw new TwitchPredictionResolveError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:predictions.",
    );
  check();
  let plan: TwitchPredictionResolvePlan;
  if (operation.type === "prediction-end")
    plan = {
      kind: "twitch-prediction-resolve",
      account_id: account.accountId,
      prediction_id: Schema.decodeUnknownSync(id)(operation.predictionId),
      winning_outcome_id: Schema.decodeUnknownSync(id)(
        operation.resolution.winningOutcomeId,
      ),
      selection: "id",
    };
  else {
    const winnerSelection = resolveTwitchPredictionWinner(operation.winner);
    const raw = Schema.decodeUnknownSync(envelope)(
      await request(
        `https://api.twitch.tv/helix/predictions?${new URLSearchParams({ broadcaster_id: account.accountId, first: "1" })}`,
      ),
    ).data[0];
    check();
    if (!raw)
      throw new TwitchPredictionResolveError(
        "failure",
        "There is no active or locked Twitch prediction to resolve.",
      );
    const selected = Schema.decodeUnknownSync(identity)(raw);
    if (
      selected.broadcaster_id !== account.accountId ||
      (selected.status !== "ACTIVE" && selected.status !== "LOCKED")
    )
      throw new TwitchPredictionResolveError(
        "failure",
        "The latest prediction is not an owned active or locked prediction.",
      );
    const choices = Schema.decodeUnknownSync(Schema.Struct({ outcomes }))(
      raw,
    ).outcomes;
    if (new Set(choices.map((item) => item.id)).size !== choices.length)
      throw new TwitchPredictionResolveError(
        "failure",
        "Twitch returned duplicate prediction outcomes.",
      );
    const common = {
      kind: "twitch-prediction-resolve" as const,
      account_id: account.accountId,
      prediction_id: selected.id,
      outcomes: choices,
    };
    switch (winnerSelection.type) {
      case "index": {
        const index = winnerSelection.index;
        if (
          typeof index !== "number" ||
          !Number.isSafeInteger(index) ||
          index < 0 ||
          index >= choices.length
        )
          throw new TwitchPredictionResolveError(
            "failure",
            "Select an available zero-based prediction outcome index.",
          );
        plan = {
          ...common,
          selection: "index",
          index,
          winning_outcome_id: choices[index]!.id,
        };
        break;
      }
      case "title": {
        const matches = choices.filter(
          (item) => item.title === winnerSelection.title,
        );
        if (matches.length !== 1)
          throw new TwitchPredictionResolveError(
            "failure",
            "The outcome title must exactly match one unique prediction outcome.",
          );
        plan = {
          ...common,
          selection: "title",
          title: winnerSelection.title,
          winning_outcome_id: matches[0]!.id,
        };
        break;
      }
    }
  }
  capture(structuredClone(plan));
  if (prepare) await prepare(structuredClone(plan));
  check();
  const value = await request("https://api.twitch.tv/helix/predictions", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      broadcaster_id: plan.account_id,
      id: plan.prediction_id,
      status: "RESOLVED",
      winning_outcome_id: plan.winning_outcome_id,
    }),
  });
  return (
    predictionResolveDetails(value, plan) ?? predictionResolveFallback(latest)
  );
}
