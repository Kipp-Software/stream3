import { OperationError } from "@stream3/workflows/errors";
import {
  twitchChatModeDurationError,
  twitchChatModeEffectiveDuration,
  type AccountConnection,
  type AutomationPlatformOperation,
  type TwitchChatModePlan,
} from "@stream3/contracts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchChatModeOperation = Extract<
  AutomationPlatformOperation,
  { type: "chat-mode" }
>;
export class TwitchChatModeError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function chatModeFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): { confirmed: true } {
  if (state.phase === "response") {
    if (state.status === 200) return { confirmed: true };
    if ([400, 401, 403, 429].includes(state.status))
      throw new TwitchChatModeError(
        "failure",
        "Twitch rejected the chat setting. Check permissions and the requested duration before trying again.",
      );
  }
  if (state.phase !== "idle")
    throw new TwitchChatModeError(
      "unknown",
      "Twitch did not confirm the chat setting. Check its current state before trying again.",
    );
  if (error instanceof TwitchChatModeError) throw error;
  throw new TwitchChatModeError(
    "failure",
    "The chat setting could not be prepared. Check the Twitch connection.",
  );
}
export function twitchChatModeBody(
  mode: TwitchChatModeOperation["mode"],
  enabled: boolean,
  duration?: number | string,
) {
  const invalid = twitchChatModeDurationError({ mode, duration });
  if (invalid) throw new TwitchChatModeError("failure", invalid);
  const effective = twitchChatModeEffectiveDuration({
    mode,
    enabled,
    duration,
  });
  const field = {
    slow: "slow_mode",
    followers: "follower_mode",
    subscribers: "subscriber_mode",
    emotes: "emote_mode",
  }[mode];
  return {
    effective,
    body: {
      [field]: enabled,
      ...(effective !== null
        ? mode === "slow"
          ? { slow_mode_wait_time: effective }
          : { follower_mode_duration: effective }
        : {}),
    },
  };
}
export async function executeTwitchChatMode(
  account: AccountConnection,
  operation: TwitchChatModeOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (plan: TwitchChatModePlan) => Promise<void>,
): Promise<{ confirmed: true }> {
  if (!account.accountId || !/^[1-9][0-9]{0,99}$/.test(account.accountId))
    throw new TwitchChatModeError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  if (!account.scopes.includes("moderator:manage:chat_settings"))
    throw new TwitchChatModeError(
      "failure",
      "Reconnect Twitch in Connections to grant chat settings management.",
    );
  const { effective, body } = twitchChatModeBody(
    operation.mode,
    operation.enabled,
    operation.duration,
  );
  const plan: TwitchChatModePlan = {
    kind: "twitch-chat-mode",
    account_id: account.accountId,
    mode: operation.mode,
    enabled: operation.enabled,
    effective_duration: effective,
  };
  check();
  if (prepare) await prepare({ ...plan });
  check();
  await request(
    `https://api.twitch.tv/helix/chat/settings?${new URLSearchParams({ broadcaster_id: account.accountId, moderator_id: account.accountId })}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return { confirmed: true };
}
