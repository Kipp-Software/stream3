import { OperationError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import type {
  AccountConnection,
  AutomationPlatformOperation,
  AutomationPlatformResult,
  TwitchPollEndPlan,
} from "@stream3/contracts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchPollEndOperation = Extract<
  AutomationPlatformOperation,
  { provider: "twitch"; type: "poll-end" | "poll-end-active" }
>;
export class TwitchPollEndError extends OperationError {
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
const status = Schema.Literals([
  "ACTIVE",
  "COMPLETED",
  "TERMINATED",
  "ARCHIVED",
  "MODERATED",
  "INVALID",
]);
const selectedSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({ id, broadcaster_id: owner, status }),
  ).check(Schema.isMaxLength(1)),
});
const detailsSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id,
      broadcaster_id: owner,
      status,
      title: Schema.String.check(Schema.isMaxLength(60)),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});
export function pollEndDetails(
  value: unknown,
  plan: TwitchPollEndPlan,
): AutomationPlatformResult | undefined {
  try {
    const row = Schema.decodeUnknownSync(detailsSchema)(value).data[0]!;
    if (
      row.broadcaster_id !== plan.account_id ||
      row.id !== plan.poll_id ||
      row.status !== plan.status.toUpperCase()
    )
      return;
    return {
      poll_id: row.id,
      title: row.title,
      status: row.status.toLowerCase(),
      acknowledged: true,
      details_available: true,
    };
  } catch {
    return;
  }
}
export function pollEndFailure(
  state: TwitchModerationDispatch,
  details: AutomationPlatformResult | undefined,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 200)
      return details ?? { acknowledged: true, details_available: false };
    if (state.status === 400 || state.status === 401)
      throw new TwitchPollEndError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize ending polls."
          : "Twitch rejected the poll change. The selected poll may no longer be active.",
      );
  }
  if (state.phase !== "idle")
    throw new TwitchPollEndError(
      "unknown",
      "Twitch did not confirm the poll change. Check the channel before trying again.",
    );
  if (error instanceof TwitchPollEndError) throw error;
  throw new TwitchPollEndError(
    "failure",
    "The poll change could not be prepared. Check the Twitch connection and selected poll.",
  );
}
export async function executeTwitchPollEnd(
  account: AccountConnection,
  operation: TwitchPollEndOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  capture: (plan: TwitchPollEndPlan) => void,
  prepare?: (plan: TwitchPollEndPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (operation.type === "poll-end-active" && !prepare)
    throw new TwitchPollEndError(
      "failure",
      "Run active poll changes as an automation.",
    );
  if (!account.accountId || !/^[1-9][0-9]{0,99}$/.test(account.accountId))
    throw new TwitchPollEndError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  if (!account.scopes.includes("channel:manage:polls"))
    throw new TwitchPollEndError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:polls.",
    );
  check();
  let pollId: string;
  if (operation.type === "poll-end-active") {
    const result = Schema.decodeUnknownSync(selectedSchema)(
      await request(
        `https://api.twitch.tv/helix/polls?${new URLSearchParams({ broadcaster_id: account.accountId, first: "1" })}`,
      ),
    );
    check();
    const row = result.data[0];
    if (row && row.broadcaster_id !== account.accountId)
      throw new TwitchPollEndError(
        "failure",
        "Twitch returned a poll for another channel.",
      );
    if (!row || row.status !== "ACTIVE")
      throw new TwitchPollEndError(
        "failure",
        "There is no active Twitch poll to end.",
      );
    pollId = row.id;
  } else pollId = Schema.decodeUnknownSync(id)(operation.pollId);
  const plan: TwitchPollEndPlan = {
    kind: "twitch-poll-end",
    account_id: account.accountId,
    poll_id: pollId,
    status: operation.status,
    selection: operation.type === "poll-end-active" ? "active" : "id",
  };
  capture({ ...plan });
  if (prepare) await prepare({ ...plan });
  check();
  const value = await request("https://api.twitch.tv/helix/polls", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      broadcaster_id: plan.account_id,
      id: plan.poll_id,
      status: plan.status.toUpperCase(),
    }),
  });
  return (
    pollEndDetails(value, plan) ?? {
      acknowledged: true,
      details_available: false,
    }
  );
}
