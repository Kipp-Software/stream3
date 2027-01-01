import { decodeKickChannelTarget } from "./kick-user-target.ts";
import * as Schema from "effect/Schema";
import { OperationError } from "@stream3/workflows/errors";
import {
  kickBanInputError,
  normalizeKickLogin,
  kickBanResult,
  KickUserIdSchema,
  type KickBanOperation,
  type AccountConnection,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import type { KickChatDispatch } from "./kick-chat.ts";
export class KickBanError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function kickBanFailure(
  state: KickChatDispatch,
  result: AutomationPlatformResult | undefined,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response" && state.status === 200 && result)
    return result;
  if (state.phase === "response" && [400, 401, 403].includes(state.status))
    throw new KickBanError(
      "failure",
      `Kick rejected moderation (HTTP ${state.status}). Check the target and moderation:ban permission.`,
    );
  if (state.phase !== "idle")
    throw new KickBanError(
      "unknown",
      "Kick did not confirm moderation. Check the viewer's current ban or timeout before trying again.",
    );
  if (error instanceof KickBanError) throw error;
  throw new KickBanError(
    "failure",
    "Kick moderation could not be prepared. Check the connection, viewer and permissions.",
  );
}
export async function executeKickBan(
  account: Pick<AccountConnection, "accountId" | "provider" | "scopes">,
  operation: KickBanOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  capture: (result: AutomationPlatformResult) => void,
): Promise<AutomationPlatformResult> {
  const invalid = kickBanInputError(operation, true);
  if (invalid) throw new KickBanError("failure", invalid);
  if (
    account.provider !== "kick" ||
    !Schema.is(KickUserIdSchema)(account.accountId) ||
    !account.scopes.includes("moderation:ban")
  )
    throw new KickBanError(
      "failure",
      "Reconnect Kick in Connections to grant moderation:ban.",
    );
  let target: { id: string; login?: string; name?: string };
  if (operation.userLogin !== undefined) {
    if (!account.scopes.includes("channel:read"))
      throw new KickBanError(
        "failure",
        "Reconnect Kick to grant channel:read for login lookup, or choose a viewer ID.",
      );
    const login = normalizeKickLogin(operation.userLogin)!;
    check();
    try {
      target = decodeKickChannelTarget(
        await request(
          `https://api.kick.com/public/v1/channels?${new URLSearchParams({ slug: login })}`,
        ),
        { type: "login", login },
      );
    } catch {
      throw new KickBanError(
        "failure",
        "Kick did not return the exact selected login. Choose a viewer ID.",
      );
    }
    check();
  } else target = { id: operation.userId };
  if (target.id === account.accountId)
    throw new KickBanError(
      "failure",
      "You cannot moderate your own Kick account.",
    );
  // Moderation only reads identity required to dispatch. Optional profile reads
  // belong to user-info actions and must never consume the write deadline.
  const remove =
    operation.action === "unban" || operation.action === "untimeout";
  const result = kickBanResult(operation, target);
  capture(result);
  check();
  await request("https://api.kick.com/public/v1/moderation/bans", {
    method: remove ? "DELETE" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      broadcaster_user_id: Number(account.accountId),
      user_id: Number(target.id),
      ...(remove
        ? {}
        : {
            ...(operation.reason === undefined
              ? {}
              : { reason: operation.reason }),
            ...(operation.action === "timeout" && operation.duration! > 0
              ? { duration: operation.duration! / 60 }
              : {}),
          }),
    }),
  });
  return result;
}
