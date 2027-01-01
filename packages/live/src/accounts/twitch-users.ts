import * as Schema from "effect/Schema";
import {
  AutomationRuntimeFieldsSchema,
  TwitchUserSelectionPlanSchema,
  twitchSharedChatEnrichmentScopes,
  twitchUserSelectionResult,
  twitchUserSelectionPlanMatches,
  twitchUserSelectionError,
  normalizeTwitchUserSelection,
  type AccountConnection,
  type TwitchUserSelectionOperation,
  type TwitchUserSelectionPlan,
} from "@stream3/contracts";
import {
  collectTwitchDrawRoster,
  type TwitchChattersSnapshot,
} from "@stream3/providers/twitch-chatters";
import { RequestError } from "@stream3/workflows/errors";
import type { TwitchUserHooks } from "../twitch-users.ts";

export class TwitchUserSelectionError extends RequestError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(message);
  }
}
export function twitchUserSelectionFailure(error: unknown): never {
  if (error instanceof TwitchUserSelectionError) throw error;
  throw new TwitchUserSelectionError(
    "failure",
    error instanceof RequestError
      ? error.message
      : "Twitch user selection did not complete. Check the connection, selected presence mode and observed user history.",
  );
}
/** One immutable selection crosses the existing durable permit; no retry can draw again. */
export async function executeTwitchUserSelection(
  account: AccountConnection,
  input: TwitchUserSelectionOperation,
  select: TwitchUserHooks["select"],
  readLive: (
    accountId: string,
    current: () => boolean,
  ) => Promise<TwitchChattersSnapshot>,
  check: () => void,
  prepare?: (plan: TwitchUserSelectionPlan) => Promise<void>,
  request?: (url: string, init?: RequestInit) => Promise<unknown>,
) {
  try {
    const captured = structuredClone(input);
    const invalid = twitchUserSelectionError(captured, true);
    if (invalid) throw new TwitchUserSelectionError("failure", invalid);
    const operation = normalizeTwitchUserSelection(captured);
    if (
      account.provider !== "twitch" ||
      account.status !== "connected" ||
      !account.accountId ||
      !prepare
    )
      throw new TwitchUserSelectionError(
        "failure",
        "Connect Twitch and run user selection through an automation's prepared boundary.",
      );
    const accountId = account.accountId;
    const current = () => {
      check();
      return true;
    };
    current();
    const exclusions =
      operation.type === "random-users-get"
        ? operation.excludeRoles
        : undefined;
    const readRoles = async (role: "moderator" | "vip") => {
      if (!exclusions?.includes(role) && !exclusions?.includes("viewer"))
        return;
      const scopes =
        twitchSharedChatEnrichmentScopes[role === "moderator" ? 0 : 1];
      if (!request || !scopes.some((scope) => account.scopes.includes(scope)))
        throw new TwitchUserSelectionError(
          "failure",
          `Reconnect Twitch to read the ${role} list before drawing users.`,
        );
      try {
        return await collectTwitchDrawRoster(accountId, role, request, check);
      } catch {
        throw new TwitchUserSelectionError(
          "failure",
          `The complete Twitch ${role} list was unavailable. No users were drawn.`,
        );
      }
    };
    const roles = {
      accountId,
      moderators: await readRoles("moderator"),
      vips: await readRoles("vip"),
    };
    const live =
      operation.mode === "live" &&
      (operation.type === "present-user-get" || operation.presentOnly)
        ? await readLive(accountId, current)
        : undefined;
    current();
    const plan = Schema.decodeUnknownSync(TwitchUserSelectionPlanSchema)(
      await select(accountId, operation, Date.now(), current, live, roles),
    );
    if (
      plan.account_id !== accountId ||
      !twitchUserSelectionPlanMatches(operation, plan)
    )
      throw new TwitchUserSelectionError(
        "failure",
        "Twitch selection returned a different account or authored decision.",
      );
    const result = Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(
      twitchUserSelectionResult(plan),
    );
    current();
    await prepare(structuredClone(plan));
    current();
    return result;
  } catch (error) {
    return twitchUserSelectionFailure(error);
  }
}
