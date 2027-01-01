import {
  TwitchSubscriberCountResultSchema,
  type AccountConnection,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
export class TwitchSubscriberCountError extends RequestError {
  readonly outcome = "failure" as const;
  constructor(_outcome: "failure" | "unknown", message: string) {
    super(message);
  }
}
export function subscriberCountFailure(error: unknown): never {
  if (error instanceof TwitchSubscriberCountError) throw error;
  throw new TwitchSubscriberCountError(
    "failure",
    "Could not read the Twitch subscriber count. Check the connection and provider response before trying again.",
  );
}
export function projectTwitchSubscriberCount(
  payload: unknown,
): AutomationPlatformResult {
  const { total, points } = Schema.decodeUnknownSync(
    Schema.Struct({
      total: Schema.Number.check(
        Schema.isInt(),
        Schema.isGreaterThanOrEqualTo(0),
        Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
      ),
      points: Schema.Number.check(
        Schema.isInt(),
        Schema.isGreaterThanOrEqualTo(0),
        Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
      ),
    }),
  )(payload);
  return Schema.decodeUnknownSync(TwitchSubscriberCountResultSchema)({
    subscriberCount: total,
    subscriberPoints: points,
  });
}
export async function executeTwitchSubscriberCount(
  account: AccountConnection,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<AutomationPlatformResult> {
  if (!account.accountId)
    throw new TwitchSubscriberCountError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  if (!account.scopes.includes("channel:read:subscriptions"))
    throw new TwitchSubscriberCountError(
      "failure",
      "Reconnect Twitch in Connections to grant subscription read access.",
    );
  check();
  const response = await request(
    `https://api.twitch.tv/helix/subscriptions?${new URLSearchParams({ broadcaster_id: account.accountId, first: "1" })}`,
  );
  check();
  return projectTwitchSubscriberCount(response);
}
