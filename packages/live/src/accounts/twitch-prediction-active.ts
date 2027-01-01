import {
  TwitchActivePredictionResultSchema,
  type AccountConnection,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
import {
  predictionSnapshotFields,
  twitchPredictionSnapshotSchema,
} from "./twitch-prediction-snapshot.ts";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(100).check(Schema.isMinLength(1));
const identitySchema = Schema.Struct({
  broadcaster_id: id,
  status: Schema.Literals(["ACTIVE", "CANCELED", "LOCKED", "RESOLVED"]),
});
export class TwitchActivePredictionError extends RequestError {
  readonly outcome = "failure" as const;
  constructor(_outcome: "failure" | "unknown", message: string) {
    super(message);
  }
}
export function activePredictionFailure(error: unknown): never {
  if (error instanceof TwitchActivePredictionError) throw error;
  throw new TwitchActivePredictionError(
    "failure",
    "Could not read the active Twitch prediction. Check the connection, prediction permissions, and provider response before trying again.",
  );
}
export function projectTwitchActivePrediction(
  payload: unknown,
  accountId: string,
): AutomationPlatformResult {
  const envelope = Schema.decodeUnknownSync(
    Schema.Struct({
      data: Schema.Array(Schema.Unknown).check(Schema.isMaxLength(1)),
    }),
  )(payload);
  if (!envelope.data.length) return { active: false };
  const raw = envelope.data[0];
  const identity = Schema.decodeUnknownSync(identitySchema)(raw);
  if (identity.broadcaster_id !== accountId)
    throw new TwitchActivePredictionError(
      "failure",
      "Twitch returned a prediction for another channel.",
    );
  if (identity.status !== "ACTIVE") return { active: false };
  Schema.decodeUnknownSync(
    Schema.Struct({
      winning_outcome_id: Schema.Null,
      ended_at: Schema.Null,
      locked_at: Schema.Null,
    }),
  )(raw);
  const result = {
    active: true,
    ...predictionSnapshotFields(
      Schema.decodeUnknownSync(twitchPredictionSnapshotSchema(100))(raw),
    ),
  };
  return Schema.decodeUnknownSync(TwitchActivePredictionResultSchema)(result);
}
export async function executeTwitchActivePrediction(
  account: AccountConnection,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<AutomationPlatformResult> {
  if (!account.accountId || !/^[1-9][0-9]{0,99}$/.test(account.accountId))
    throw new TwitchActivePredictionError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  if (
    !account.scopes.some(
      (scope) =>
        scope === "channel:read:predictions" ||
        scope === "channel:manage:predictions",
    )
  )
    throw new TwitchActivePredictionError(
      "failure",
      "Reconnect Twitch in Connections to grant prediction read or management access.",
    );
  check();
  const response = await request(
    `https://api.twitch.tv/helix/predictions?${new URLSearchParams({ broadcaster_id: account.accountId, first: "1" })}`,
  );
  check();
  return projectTwitchActivePrediction(response, account.accountId);
}
