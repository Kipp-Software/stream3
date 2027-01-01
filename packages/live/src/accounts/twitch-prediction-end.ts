import { OperationError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import { TwitchPredictionEndResultSchema } from "@stream3/contracts";
import type {
  AccountConnection,
  TwitchPredictionEndOperation,
  AutomationPlatformResult,
  TwitchPredictionEndPlan,
} from "@stream3/contracts";

import {
  predictionSnapshotFields,
  twitchPredictionSnapshotSchema,
} from "./twitch-prediction-snapshot.ts";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export class TwitchPredictionEndError extends OperationError {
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
const selectedSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({ id, broadcaster_id: owner, status }),
  ).check(Schema.isMaxLength(1)),
});
const detailsSchema = Schema.Struct({ id, broadcaster_id: owner, status });
export function predictionEndDetails(
  value: unknown,
  plan: TwitchPredictionEndPlan,
): AutomationPlatformResult | undefined {
  try {
    const raw = Schema.decodeUnknownSync(
      Schema.Struct({
        data: Schema.Array(Schema.Unknown).check(
          Schema.isMinLength(1),
          Schema.isMaxLength(1),
        ),
      }),
    )(value).data[0];
    const row = Schema.decodeUnknownSync(detailsSchema)(raw);
    if (
      row.broadcaster_id !== plan.account_id ||
      row.id !== plan.prediction_id ||
      row.status !== plan.status.toUpperCase()
    )
      return;
    const snapshot = predictionSnapshotFields(
      Schema.decodeUnknownSync(twitchPredictionSnapshotSchema(512))(raw),
    );
    return Schema.decodeUnknownSync(TwitchPredictionEndResultSchema)({
      ...snapshot,
      active: false,
      [plan.status === "locked" ? "locked" : "cancelled"]: true,
      prediction_id: row.id,
      title: snapshot["prediction.Title"]!,
      status: row.status.toLowerCase(),
      acknowledged: true,
      details_available: true,
    });
  } catch {
    return;
  }
}
export function predictionEndFailure(
  state: TwitchModerationDispatch,
  details: AutomationPlatformResult | undefined,
  error: unknown,
  requestedStatus: "locked" | "canceled",
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 200)
      return (
        details ?? {
          acknowledged: true,
          details_available: false,
          [requestedStatus === "locked" ? "locked" : "cancelled"]: true,
        }
      );
    if (state.status === 400 || state.status === 401 || state.status === 404)
      throw new TwitchPredictionEndError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize ending predictions."
          : "Twitch rejected the prediction change. The selected prediction may no longer be active.",
      );
  }
  if (state.phase !== "idle")
    throw new TwitchPredictionEndError(
      "unknown",
      "Twitch did not confirm the prediction change. Check the channel before trying again.",
    );
  if (error instanceof TwitchPredictionEndError) throw error;
  throw new TwitchPredictionEndError(
    "failure",
    "The prediction change could not be prepared. Check the Twitch connection and selected prediction.",
  );
}
export async function executeTwitchPredictionEnd(
  account: AccountConnection,
  operation: TwitchPredictionEndOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  capture: (plan: TwitchPredictionEndPlan) => void,
  prepare?: (plan: TwitchPredictionEndPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (operation.type === "prediction-end-active" && !prepare)
    throw new TwitchPredictionEndError(
      "failure",
      "Run active prediction changes as an automation.",
    );
  if (!account.accountId || !/^[1-9][0-9]{0,99}$/.test(account.accountId))
    throw new TwitchPredictionEndError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  if (!account.scopes.includes("channel:manage:predictions"))
    throw new TwitchPredictionEndError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:predictions.",
    );
  check();
  let predictionId: string;
  if (operation.type === "prediction-end-active") {
    const result = Schema.decodeUnknownSync(selectedSchema)(
      await request(
        `https://api.twitch.tv/helix/predictions?${new URLSearchParams({ broadcaster_id: account.accountId, first: "1" })}`,
      ),
    );
    check();
    const row = result.data[0];
    if (row && row.broadcaster_id !== account.accountId)
      throw new TwitchPredictionEndError(
        "failure",
        "Twitch returned a prediction for another channel.",
      );
    if (!row || row.status !== "ACTIVE")
      throw new TwitchPredictionEndError(
        "failure",
        "There is no active Twitch prediction to end.",
      );
    predictionId = row.id;
  } else predictionId = Schema.decodeUnknownSync(id)(operation.predictionId);
  const plan: TwitchPredictionEndPlan = {
    kind: "twitch-prediction-end",
    account_id: account.accountId,
    prediction_id: predictionId,
    status:
      operation.type === "prediction-end-active"
        ? operation.status
        : operation.resolution.status,
    selection: operation.type === "prediction-end-active" ? "active" : "id",
  };
  capture({ ...plan });
  if (prepare) await prepare({ ...plan });
  check();
  const value = await request("https://api.twitch.tv/helix/predictions", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      broadcaster_id: plan.account_id,
      id: plan.prediction_id,
      status: plan.status.toUpperCase(),
    }),
  });
  return (
    predictionEndDetails(value, plan) ?? {
      acknowledged: true,
      details_available: false,
      [plan.status === "locked" ? "locked" : "cancelled"]: true,
    }
  );
}
