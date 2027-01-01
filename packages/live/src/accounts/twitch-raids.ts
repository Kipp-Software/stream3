import { OperationError } from "@stream3/workflows/errors";
import {
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchRaidOperation,
  type TwitchRaidPlan,
} from "@stream3/contracts";

import { resolveTwitchChannelTarget } from "./twitch-moderation-target.ts";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";

export class TwitchRaidError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function raidFailure(
  operation: TwitchRaidOperation,
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    const start = operation.type === "raid-start";
    if (state.status === (start ? 200 : 204))
      return start ? { startRaidSuccess: true } : { acknowledged: true };
    if (
      [400, 401, 404, 429].includes(state.status) ||
      (start && state.status === 409)
    )
      throw new TwitchRaidError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize raids."
          : `Twitch rejected the raid request (HTTP ${state.status}). Check the channel before trying again.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchRaidError(
      "unknown",
      "Twitch did not confirm the raid request. Check your channel before trying again.",
    );
  if (error instanceof TwitchRaidError) throw error;
  throw new TwitchRaidError(
    "failure",
    "The raid request could not be prepared. Check the Twitch connection and try again.",
  );
}
export async function executeTwitchRaid(
  account: AccountConnection,
  operation: TwitchRaidOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (plan: TwitchRaidPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchRaidError("failure", "Run raid commands as an automation.");
  if (!account.scopes.includes("channel:manage:raids"))
    throw new TwitchRaidError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:raids.",
    );
  const accountId = account.accountId!;
  switch (operation.type) {
    case "raid-start": {
      const target = await resolveTwitchChannelTarget(
        operation,
        request,
        new TwitchRaidError(
          "failure",
          "Enter a Twitch login using 1–25 letters, numbers, or underscores, or a stable numeric user ID.",
        ),
      );
      check();
      if (target.id === accountId)
        throw new TwitchRaidError(
          "failure",
          "You cannot raid your own channel.",
        );
      const plan: TwitchRaidPlan = {
        kind: "twitch-raid",
        action: "start",
        account_id: accountId,
        target_id: target.id,
        target_login: target.login,
      };
      await prepare({ ...plan });
      check();
      await request(
        `https://api.twitch.tv/helix/raids?${new URLSearchParams({ from_broadcaster_id: accountId, to_broadcaster_id: target.id })}`,
        { method: "POST" },
      );
      return { startRaidSuccess: true };
    }
    case "raid-cancel":
      await prepare({
        kind: "twitch-raid",
        action: "cancel",
        account_id: accountId,
      });
      check();
      await request(
        `https://api.twitch.tv/helix/raids?${new URLSearchParams({ broadcaster_id: accountId })}`,
        { method: "DELETE" },
      );
      return { acknowledged: true };
  }
}
