import {
  TwitchLatestFollowerResultSchema,
  type AccountConnection,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
export class TwitchLatestFollowerError extends RequestError {
  readonly outcome = "failure" as const;
  constructor(_outcome: "failure" | "unknown", message: string) {
    super(message);
  }
}
export function latestFollowerFailure(error: unknown): never {
  if (error instanceof TwitchLatestFollowerError) throw error;
  throw new TwitchLatestFollowerError(
    "failure",
    "Could not read the Twitch latest follower. Check the connection and provider response before trying again.",
  );
}
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const follower = Schema.Struct({
  user_id: text(512),
  user_login: text(100),
  user_name: text(200),
});
export function projectTwitchLatestFollower(
  payload: unknown,
): AutomationPlatformResult {
  const { total, data } = Schema.decodeUnknownSync(
    Schema.Struct({
      total: Schema.Number.check(
        Schema.isInt(),
        Schema.isGreaterThanOrEqualTo(0),
        Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
      ),
      data: Schema.Array(follower).check(Schema.isMaxLength(1)),
    }),
  )(payload);
  const row = data[0];
  if (!row && total === 0) return { found: false };
  if (!row || total === 0)
    throw new TwitchLatestFollowerError(
      "failure",
      "Twitch returned inconsistent or unreadable follower details.",
    );
  return Schema.decodeUnknownSync(TwitchLatestFollowerResultSchema)({
    found: true,
    "latestFollower.user": row.user_name,
    "latestFollower.userName": row.user_login,
    "latestFollower.userId": row.user_id,
  });
}
export async function executeTwitchLatestFollower(
  account: AccountConnection,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<AutomationPlatformResult> {
  if (!account.accountId)
    throw new TwitchLatestFollowerError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  if (!account.scopes.includes("moderator:read:followers"))
    throw new TwitchLatestFollowerError(
      "failure",
      "Reconnect Twitch in Connections to grant follower read access.",
    );
  check();
  const response = await request(
    `https://api.twitch.tv/helix/channels/followers?${new URLSearchParams({ broadcaster_id: account.accountId, first: "1" })}`,
  );
  check();
  return projectTwitchLatestFollower(response);
}
