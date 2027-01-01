import { OperationError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  TwitchTagsSchema,
  twitchTagError,
  deriveTwitchTags,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchTagsOperation,
  type TwitchTagsPlan,
} from "@stream3/contracts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export class TwitchTagsError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function tagsFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 204) return { success: true };
    if ([400, 401].includes(state.status))
      throw new TwitchTagsError(
        "failure",
        `Twitch rejected the channel tags (HTTP ${state.status}). Check tag limits, AutoMod and broadcast management permission.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchTagsError(
      "unknown",
      "Twitch did not confirm the channel tags update. Check the channel before trying again.",
    );
  if (error instanceof TwitchTagsError) throw error;
  throw new TwitchTagsError(
    "failure",
    "The channel tags update could not be prepared. Check the tags, connection and broadcast management permission.",
  );
}
export function projectTwitchTags(
  payload: unknown,
  accountId: string,
): string[] {
  const { data } = Schema.decodeUnknownSync(
    Schema.Struct({
      data: Schema.Array(
        Schema.Struct({
          broadcaster_id: Schema.String.check(
            Schema.isMinLength(1),
            Schema.isMaxLength(512),
          ),
          tags: TwitchTagsSchema,
        }),
      ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
    }),
  )(payload);
  if (data[0]!.broadcaster_id !== accountId)
    throw new TwitchTagsError(
      "failure",
      "Twitch returned a different channel.",
    );
  return [...data[0]!.tags];
}
export async function executeTwitchTags(
  account: AccountConnection,
  operation: TwitchTagsOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (plan: TwitchTagsPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchTagsError(
      "failure",
      "Run channel tag updates as an automation.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("channel:manage:broadcast")
  )
    throw new TwitchTagsError(
      "failure",
      "Reconnect Twitch to grant channel:manage:broadcast.",
    );
  const account_id = account.accountId,
    intent = structuredClone(operation);
  const endpoint = `https://api.twitch.tv/helix/channels?${new URLSearchParams({ broadcaster_id: account_id })}`;
  let plan: TwitchTagsPlan;
  check();
  switch (intent.type) {
    case "tag-set":
      plan = {
        kind: "twitch-tags",
        account_id,
        action: "set",
        tags: [...Schema.decodeUnknownSync(TwitchTagsSchema)(intent.tags)],
      };
      break;
    case "tag-clear":
      plan = { kind: "twitch-tags", account_id, action: "clear", tags: [] };
      break;
    case "tag-add":
    case "tag-remove": {
      const invalid = twitchTagError(intent.tag);
      if (invalid) throw new TwitchTagsError("failure", invalid);
      const initial_tags = projectTwitchTags(
        await request(endpoint),
        account_id,
      );
      check();
      const action = intent.type === "tag-add" ? "add" : "remove";
      plan = {
        kind: "twitch-tags",
        account_id,
        action,
        tag: intent.tag,
        initial_tags,
        tags: deriveTwitchTags(initial_tags, intent.tag, action),
      };
      break;
    }
  }
  await prepare(structuredClone(plan));
  check();
  await request(endpoint, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tags: plan.tags }),
  });
  return { success: true };
}
