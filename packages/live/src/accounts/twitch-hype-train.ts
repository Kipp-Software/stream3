import { OperationError, RequestError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";

export class TwitchHypeTrainError extends RequestError {
  constructor(
    readonly outcome: "failure",
    message: string,
  ) {
    super(message);
  }
}
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const response = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      host_broadcaster_id: id,
      participants: Schema.Array(Schema.Struct({ broadcaster_id: id })).check(
        Schema.isMaxLength(100),
      ),
    }),
  ).check(Schema.isMaxLength(1)),
});
export async function enrichTwitchHypeTrain(
  accountId: string,
  request: (url: string) => Promise<unknown>,
  check: () => void,
) {
  check();
  const result = Schema.decodeUnknownSync(response)(
    await request(
      `https://api.twitch.tv/helix/shared_chat/session?broadcaster_id=${encodeURIComponent(accountId)}`,
    ),
  );
  check();
  const row = result.data[0];
  if (!row) return { isInSharedChat: false, isSharedChatHost: false };
  const ids = row.participants.map((value) => value.broadcaster_id);
  if (
    new Set(ids).size !== ids.length ||
    !ids.includes(accountId) ||
    !ids.includes(row.host_broadcaster_id)
  )
    throw new TwitchHypeTrainError(
      "failure",
      "Shared Chat session does not match the captured broadcaster and host.",
    );
  return {
    isInSharedChat: true,
    isSharedChatHost: row.host_broadcaster_id === accountId,
  };
}
export type HypeTrainObservationHooks = {
  status: (accountId: string) => Promise<{
    accountId: string;
    retainedCount: number;
    installationCount: number;
    limit: 1024;
    generation: string | null;
  }>;
  reset: (
    accountId: string,
    generation: string | null,
    isCurrent: () => boolean,
    scope?: "account" | "all",
  ) => Promise<{ reset: true; generation: string }>;
};
export class HypeTrainResetError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
