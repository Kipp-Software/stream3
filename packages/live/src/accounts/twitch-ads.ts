import { OperationError } from "@stream3/workflows/errors";
import type {
  AccountConnection,
  AutomationPlatformOperation,
  AutomationPlatformResult,
} from "@stream3/contracts";
import {
  decodeTwitchAdSchedule,
  decodeTwitchAdSnooze,
  decodeTwitchCommercial,
} from "@stream3/providers/twitch-ads";

export type TwitchAdOperation = Extract<
  AutomationPlatformOperation,
  { type: "ad-schedule" | "preroll-free-time" | "commercial" | "ad-snooze" }
>;
export class TwitchAdError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export type AdDispatchState =
  | { phase: "idle" }
  | { phase: "dispatched" }
  | { phase: "response"; status: number };
export function adFailure(
  operation: TwitchAdOperation,
  state: AdDispatchState,
  error: unknown,
): AutomationPlatformResult | never {
  const mutation =
    operation.type === "commercial" || operation.type === "ad-snooze";
  if (
    mutation &&
    state.phase === "response" &&
    state.status >= 200 &&
    state.status < 300
  )
    return { acknowledged: true, details_available: false };
  const rejected =
    state.phase === "response" && state.status >= 400 && state.status < 500;
  if (mutation && state.phase !== "idle" && !rejected)
    throw new TwitchAdError(
      "unknown",
      "Twitch did not confirm the ad request. Check Ads Manager before trying again.",
    );
  if (state.phase === "response") {
    const message =
      state.status === 401 || state.status === 403
        ? "Reconnect Twitch in Connections to authorize this ad action."
        : state.status === 429 && operation.type === "ad-snooze"
          ? "No ad snoozes are available. Check Ads Manager for the next refresh."
          : state.status === 429
            ? "Twitch rate limit reached. Wait before trying again."
            : state.status === 400 && mutation
              ? "Twitch rejected the ad request. Check that your Affiliate or Partner channel is live and the ad or snooze cooldown has ended."
              : "Twitch returned an unavailable or invalid ad response. Try reading the schedule again.";
    throw new TwitchAdError("failure", message);
  }
  throw new TwitchAdError(
    "failure",
    error instanceof Error ? error.message : "Twitch ad action is unavailable.",
  );
}
/** Runs inside Accounts' authenticated lifetime; the owner classifies dispatch outcomes. */
export async function executeTwitchAd(
  account: AccountConnection,
  operation: TwitchAdOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  now: () => number = Date.now,
): Promise<AutomationPlatformResult> {
  const scope =
    operation.type === "commercial"
      ? "channel:edit:commercial"
      : operation.type === "ad-snooze"
        ? "channel:manage:ads"
        : "channel:read:ads";
  if (!account.scopes.includes(scope))
    throw new TwitchAdError(
      "failure",
      `Reconnect Twitch in Connections to grant ${scope}.`,
    );
  const root = "https://api.twitch.tv/helix/";
  const query = new URLSearchParams({ broadcaster_id: account.accountId! });
  switch (operation.type) {
    case "commercial":
      return decodeTwitchCommercial(
        await request(root + "channels/commercial", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            broadcaster_id: account.accountId,
            length: operation.duration,
          }),
        }),
      );
    case "ad-snooze":
      return decodeTwitchAdSnooze(
        await request(root + "channels/ads/schedule/snooze?" + query, {
          method: "POST",
        }),
        now(),
      );
    case "ad-schedule":
    case "preroll-free-time": {
      const sampledAt = now();
      const result = decodeTwitchAdSchedule(
        await request(root + "channels/ads?" + query),
        sampledAt,
      );
      return operation.type === "ad-schedule"
        ? result
        : {
            sampled_at: result.sampled_at,
            preroll_free: result.preroll_free,
            preroll_free_seconds: result.preroll_free_seconds,
          };
    }
  }
}
