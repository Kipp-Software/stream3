import { OperationError } from "@stream3/workflows/errors";
import { resolveTwitchChannelTarget } from "./twitch-moderation-target.ts";
import {
  type AccountConnection,
  type AutomationPlatformOperation,
  type AutomationPlatformResult,
  type TwitchShoutoutPlan,
} from "@stream3/contracts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchShoutoutOperation = Extract<
  AutomationPlatformOperation,
  { type: "shoutout" }
>;
export class TwitchShoutoutError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function shoutoutFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 204) return { shoutoutSuccess: true };
    if ([400, 403, 429].includes(state.status))
      return {
        shoutoutSuccess: false,
        shoutoutStatus: state.status,
        shoutoutReason:
          state.status === 429
            ? "Twitch rejected the shoutout because of a rate limit or shoutout cooldown."
            : state.status === 403
              ? "Twitch rejected the shoutout permissions. Check the broadcaster role and moderator:manage:shoutouts grant."
              : "Twitch rejected the shoutout parameters or current channel eligibility.",
      };
    if (state.status === 401)
      throw new TwitchShoutoutError(
        "failure",
        "Reconnect Twitch in Connections to authorize shoutouts.",
      );
  }
  if (state.phase !== "idle")
    throw new TwitchShoutoutError(
      "unknown",
      "Twitch did not confirm the shoutout. Check your channel before trying again.",
    );
  if (error instanceof TwitchShoutoutError) throw error;
  throw new TwitchShoutoutError(
    "failure",
    "The shoutout could not be prepared. Check the Twitch connection and try again.",
  );
}
export async function executeTwitchShoutout(
  account: AccountConnection,
  operation: TwitchShoutoutOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (plan: TwitchShoutoutPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchShoutoutError("failure", "Run shoutouts as an automation.");
  if (!account.scopes.includes("moderator:manage:shoutouts"))
    throw new TwitchShoutoutError(
      "failure",
      "Reconnect Twitch in Connections to grant moderator:manage:shoutouts.",
    );
  const target = await resolveTwitchChannelTarget(
    operation,
    request,
    new TwitchShoutoutError(
      "failure",
      "Enter a Twitch login using 1–25 letters, numbers, or underscores, or a stable numeric user ID.",
    ),
  );
  check();
  if (target.id === account.accountId)
    throw new TwitchShoutoutError(
      "failure",
      "You cannot send a shoutout to your own channel.",
    );
  await prepare({
    kind: "twitch-shoutout",
    account_id: account.accountId!,
    target_id: target.id,
    target_login: target.login,
  });
  check();
  const query = new URLSearchParams({
    from_broadcaster_id: account.accountId!,
    to_broadcaster_id: target.id,
    moderator_id: account.accountId!,
  });
  await request(`https://api.twitch.tv/helix/chat/shoutouts?${query}`, {
    method: "POST",
  });
  return { shoutoutSuccess: true };
}
