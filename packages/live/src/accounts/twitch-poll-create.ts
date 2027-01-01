import { OperationError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  audienceQuestionError,
  twitchPollPointsError,
  type AccountConnection,
  type AutomationPlatformOperation,
  type AutomationPlatformResult,
  type TwitchPollCreatePlan,
} from "@stream3/contracts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchPollCreateOperation = Extract<
  AutomationPlatformOperation,
  { provider: "twitch"; type: "poll-create" }
>;
export class TwitchPollCreateError extends OperationError {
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
      id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
      broadcaster_id: Schema.String.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(100),
      ),
      title: Schema.String.check(Schema.isMaxLength(60)),
      status: Schema.Literals([
        "ACTIVE",
        "COMPLETED",
        "TERMINATED",
        "ARCHIVED",
        "MODERATED",
        "INVALID",
      ]),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});
export function pollCreateDetails(
  value: unknown,
  accountId: string,
): AutomationPlatformResult | undefined {
  try {
    const row = Schema.decodeUnknownSync(detailsSchema)(value).data[0]!;
    if (row.broadcaster_id !== accountId) return;
    return {
      poll_id: row.id,
      pollId: row.id,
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
export function pollCreateFailure(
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
    if (state.status === 400 || state.status === 401)
      throw new TwitchPollCreateError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize poll creation."
          : "Twitch rejected poll creation. Check the choices, duration, and whether another poll is active.",
      );
  }
  if (state.phase !== "idle")
    throw new TwitchPollCreateError(
      "unknown",
      "Twitch did not confirm poll creation. Check the channel before trying again.",
    );
  if (error instanceof TwitchPollCreateError) throw error;
  throw new TwitchPollCreateError(
    "failure",
    "Poll creation could not be prepared. Check the Twitch connection and poll settings.",
  );
}
export async function executeTwitchPollCreate(
  account: AccountConnection,
  operation: TwitchPollCreateOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  capture: (plan: TwitchPollCreatePlan) => void,
  prepare?: (plan: TwitchPollCreatePlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!account.accountId || !/^[1-9][0-9]{0,99}$/.test(account.accountId))
    throw new TwitchPollCreateError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  if (!account.scopes.includes("channel:manage:polls"))
    throw new TwitchPollCreateError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:polls.",
    );
  const invalid =
    audienceQuestionError(
      "polls",
      operation.title,
      operation.choices,
      operation.duration,
    ) ?? twitchPollPointsError(operation.channelPointsPerVote);
  if (invalid) throw new TwitchPollCreateError("failure", invalid);
  const points = operation.channelPointsPerVote ?? 0;
  if (typeof points !== "number")
    throw new TwitchPollCreateError(
      "failure",
      "Enter a whole number of Channel Points per vote.",
    );
  const plan: TwitchPollCreatePlan = {
    kind: "twitch-poll-create",
    account_id: account.accountId,
    title: operation.title,
    choices: [...operation.choices],
    duration: operation.duration,
    channel_points_per_vote: points,
  };
  capture(structuredClone(plan));
  check();
  if (prepare) await prepare(structuredClone(plan));
  check();
  const value = await request("https://api.twitch.tv/helix/polls", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      broadcaster_id: plan.account_id,
      title: plan.title,
      choices: plan.choices.map((title) => ({ title })),
      duration: plan.duration,
      channel_points_voting_enabled: points > 0,
      ...(points > 0 ? { channel_points_per_vote: points } : {}),
    }),
  });
  return (
    pollCreateDetails(value, plan.account_id) ?? {
      success: true,
      acknowledged: true,
      details_available: false,
    }
  );
}
