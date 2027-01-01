import { OperationError } from "@stream3/workflows/errors";
import type {
  AccountConnection,
  AutomationPlatformResult,
  TwitchBrandedContentOperation,
  TwitchBrandedContentPlan,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export class TwitchBrandedContentError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function brandedContentFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 204) return { success: true };
    if ([400, 401, 403, 409].includes(state.status))
      throw new TwitchBrandedContentError(
        "failure",
        state.status === 409
          ? "Twitch rejected this branded-content change because it was changed too recently. Wait before trying again."
          : `Twitch rejected the branded-content update (HTTP ${state.status}). Check the connection and broadcast management permission.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchBrandedContentError(
      "unknown",
      "Twitch did not confirm the branded-content update. Check the current channel setting before trying again.",
    );
  if (error instanceof TwitchBrandedContentError) throw error;
  throw new TwitchBrandedContentError(
    "failure",
    "The branded-content update could not be prepared. Check the connection and broadcast management permission.",
  );
}
export function projectTwitchBrandedContent(
  payload: unknown,
  accountId: string,
): boolean {
  const { data } = Schema.decodeUnknownSync(
    Schema.Struct({
      data: Schema.Array(
        Schema.Struct({
          broadcaster_id: Schema.String.check(
            Schema.isMinLength(1),
            Schema.isMaxLength(512),
          ),
          is_branded_content: Schema.Boolean,
        }),
      ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
    }),
  )(payload);
  if (data[0]!.broadcaster_id !== accountId)
    throw new TwitchBrandedContentError(
      "failure",
      "Twitch returned a different channel.",
    );
  return data[0]!.is_branded_content;
}
export async function executeTwitchBrandedContent(
  account: AccountConnection,
  operation: TwitchBrandedContentOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (plan: TwitchBrandedContentPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchBrandedContentError(
      "failure",
      "Run branded-content updates as an automation.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("channel:manage:broadcast")
  )
    throw new TwitchBrandedContentError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:broadcast.",
    );
  const accountId = account.accountId,
    state = operation.state;
  const endpoint = `https://api.twitch.tv/helix/channels?${new URLSearchParams({ broadcaster_id: accountId })}`;
  check();
  let plan: TwitchBrandedContentPlan;
  switch (state) {
    case "toggle": {
      const initial = projectTwitchBrandedContent(
        await request(endpoint),
        accountId,
      );
      check();
      plan = {
        kind: "twitch-branded-content",
        account_id: accountId,
        selection: "toggle",
        initial,
        desired: !initial,
      };
      break;
    }
    case "enabled":
    case "disabled":
      plan = {
        kind: "twitch-branded-content",
        account_id: accountId,
        selection: "explicit",
        desired: state === "enabled",
      };
      break;
  }
  await prepare({ ...plan });
  check();
  await request(endpoint, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ is_branded_content: plan.desired }),
  });
  return { success: true };
}
