import { OperationError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  twitchStreamMarkerDescriptionError,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchStreamMarkerOperation,
  type TwitchStreamMarkerPlan,
} from "@stream3/contracts";

import { isProviderTimestamp } from "@stream3/providers/provider-time";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export class TwitchStreamMarkerError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
const response = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      created_at: Schema.String.check(Schema.isMaxLength(100)),
      description: Schema.String,
      position_seconds: Schema.Number.check(
        Schema.isInt(),
        Schema.isGreaterThanOrEqualTo(0),
        Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
      ),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});
export function streamMarkerDetails(
  value: unknown,
  plan: TwitchStreamMarkerPlan,
): AutomationPlatformResult | undefined {
  try {
    const row = Schema.decodeUnknownSync(response)(value).data[0]!;
    if (
      row.description !== plan.description ||
      !isProviderTimestamp(row.created_at)
    )
      return;
    return {
      streamMarkerSuccess: true,
      streamMarkerId: row.id,
      streamMarkerCreatedAt: row.created_at,
      streamMarkerDescription: row.description,
      streamMarkerPosition: row.position_seconds,
      acknowledged: true,
      details_available: true,
    };
  } catch {
    return;
  }
}
export function streamMarkerFailure(
  state: TwitchModerationDispatch,
  details: AutomationPlatformResult | undefined,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 200)
      return (
        details ?? {
          streamMarkerSuccess: true,
          acknowledged: true,
          details_available: false,
        }
      );
    if ([400, 401, 403, 404].includes(state.status))
      throw new TwitchStreamMarkerError(
        "failure",
        `Twitch rejected marker creation (HTTP ${state.status}). Check broadcast permission, a live stream, and enabled VOD storage.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchStreamMarkerError(
      "unknown",
      "Twitch did not confirm marker creation. Check the stream markers before trying again.",
    );
  if (error instanceof TwitchStreamMarkerError) throw error;
  throw new TwitchStreamMarkerError(
    "failure",
    "Marker creation could not be prepared. Check the description, Twitch connection and broadcast permission.",
  );
}
export async function executeTwitchStreamMarker(
  account: AccountConnection,
  operation: TwitchStreamMarkerOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  capture: (plan: TwitchStreamMarkerPlan) => void,
  prepare?: (plan: TwitchStreamMarkerPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchStreamMarkerError(
      "failure",
      "Run stream marker creation as an automation.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("channel:manage:broadcast")
  )
    throw new TwitchStreamMarkerError(
      "failure",
      "Reconnect Twitch to grant channel:manage:broadcast.",
    );
  if (twitchStreamMarkerDescriptionError(operation.description))
    throw new TwitchStreamMarkerError(
      "failure",
      "Enter a marker description of at most 140 Unicode characters.",
    );
  const plan: TwitchStreamMarkerPlan = {
    kind: "twitch-stream-marker",
    account_id: account.accountId,
    description: operation.description,
  };
  check();
  capture({ ...plan });
  await prepare({ ...plan });
  check();
  const value = await request("https://api.twitch.tv/helix/streams/markers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      user_id: plan.account_id,
      description: plan.description,
    }),
  });
  return (
    streamMarkerDetails(value, plan) ?? {
      streamMarkerSuccess: true,
      acknowledged: true,
      details_available: false,
    }
  );
}
