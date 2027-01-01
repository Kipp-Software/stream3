import {
  TwitchFollowerCountResultSchema,
  type AccountConnection,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
export class TwitchFollowerCountError extends RequestError {
  readonly outcome = "failure" as const;
  constructor(_outcome: "failure" | "unknown", message: string) {
    super(message);
  }
}
export function followerCountFailure(error: unknown): never {
  if (error instanceof TwitchFollowerCountError) throw error;
  throw new TwitchFollowerCountError(
    "failure",
    "Could not read the Twitch follower count. Check the connection and provider response before trying again.",
  );
}
export function projectTwitchFollowerCount(
  payload: unknown,
): AutomationPlatformResult {
  const { total } = Schema.decodeUnknownSync(
    Schema.Struct({
      total: Schema.Number.check(
        Schema.isInt(),
        Schema.isGreaterThanOrEqualTo(0),
        Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
      ),
    }),
  )(payload);
  return Schema.decodeUnknownSync(TwitchFollowerCountResultSchema)({
    followerCount: total,
  });
}
export async function executeTwitchFollowerCount(
  account: AccountConnection,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<AutomationPlatformResult> {
  if (!account.accountId)
    throw new TwitchFollowerCountError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  check();
  const response = await request(
    `https://api.twitch.tv/helix/channels/followers?${new URLSearchParams({ broadcaster_id: account.accountId, first: "1" })}`,
  );
  check();
  return projectTwitchFollowerCount(response);
}
