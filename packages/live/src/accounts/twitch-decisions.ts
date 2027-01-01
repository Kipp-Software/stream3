import type {
  AutomationPlatformOperation,
  AutomationPlatformResult,
} from "@stream3/contracts";
import { OperationError } from "@stream3/workflows/errors";
import type { Prepare } from "./automation.ts";
import type { AccountOperationOptions } from "./controls/authority.ts";

type Decision = Extract<
  AutomationPlatformOperation,
  {
    type:
      | "twitch-automod-decide"
      | "twitch-blocked-term-add"
      | "twitch-blocked-term-remove"
      | "twitch-whisper-send";
  }
>;
type Write = Extract<
  AccountOperationOptions<AutomationPlatformResult>,
  { effect: "write" }
>;
export function decisionTarget(op: Decision) {
  switch (op.type) {
    case "twitch-whisper-send":
      return op.userId;
    case "twitch-automod-decide":
      return op.messageId;
    case "twitch-blocked-term-remove":
      return op.termId;
    case "twitch-blocked-term-add":
      return op.text;
  }
}
export function twitchDecision(
  op: Decision,
  signal?: AbortSignal,
  prepare?: Prepare,
): Omit<Write, "effect" | "provider"> {
  const whisper = op.type === "twitch-whisper-send",
    held = op.type === "twitch-automod-decide",
    add = op.type === "twitch-blocked-term-add";
  const path = whisper
    ? "whispers"
    : held
      ? "moderation/automod/message"
      : "moderation/blocked_terms";
  const base = "https://api.twitch.tv/helix/" + path;
  const method = op.type === "twitch-blocked-term-remove" ? "DELETE" : "POST";
  const expectedStatus = add ? 200 : 204;
  const accepted = (): AutomationPlatformResult =>
    whisper
      ? { accepted: true, delivery: "unconfirmed" }
      : { acknowledged: true };
  return {
    signal,
    requiredScopes: [
      whisper
        ? "user:manage:whispers"
        : held
          ? "moderator:manage:automod"
          : "moderator:manage:blocked_terms",
    ],
    matches: (url, init) =>
      url.split("?")[0] === base && init.method === method,
    execute: async (account, request, check, dispatch) => {
      const owner = account.accountId,
        target = decisionTarget(op);
      if (!prepare || !owner || owner !== op.accountId)
        throw new OperationError(
          "failure",
          "Review the active Twitch account before sending.",
        );
      if (
        !target.trim() ||
        /\p{Cc}/u.test(target) ||
        (!add && !/^[a-zA-Z0-9_-]{1,512}$/.test(target)) ||
        (add && (target.trim().length < 2 || target.length > 500)) ||
        (whisper &&
          (!/^[1-9]\d{0,63}$/.test(target) ||
            owner === target ||
            !op.text.trim() ||
            op.text.length > 500 ||
            /[\r\n]/.test(op.text)))
      )
        throw new OperationError(
          "failure",
          "Check the Twitch target and message.",
        );
      const url = new URL(base);
      let body: Record<string, string> | undefined;
      if (whisper) {
        url.searchParams.set("from_user_id", owner);
        url.searchParams.set("to_user_id", target);
        body = { message: op.text };
      } else if (held)
        body = {
          user_id: owner,
          msg_id: target,
          action: op.decision === "allow" ? "ALLOW" : "DENY",
        };
      else {
        url.searchParams.set("broadcaster_id", owner);
        url.searchParams.set("moderator_id", owner);
        if (add) body = { text: target };
        else url.searchParams.set("id", target);
      }
      check();
      // Never include private message text in the durable dispatch permit.
      await prepare({
        kind: "twitch-decision",
        account_id: owner,
        action: op.type,
        target,
        decision: held ? op.decision : null,
      });
      check();
      await request(url.href, {
        method,
        ...(body
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }
          : {}),
      });
      const state = dispatch();
      if (state.phase !== "response" || state.status !== expectedStatus)
        throw new OperationError(
          "unknown",
          "Twitch did not confirm the request. Check before trying again.",
        );
      return accepted();
    },
    failure: (state, error) => {
      if (state.phase === "response") {
        if (state.status === expectedStatus) return accepted();
        if (
          whisper &&
          [400, 401, 403, 404, 409, 422, 429].includes(state.status)
        )
          return {
            accepted: false,
            delivery: "rejected",
          } as AutomationPlatformResult;
        if ([400, 401, 403, 404, 409, 422, 429].includes(state.status))
          throw new OperationError(
            "failure",
            "Twitch rejected the request. Check permissions, target and rate limits.",
          );
      }
      if (state.phase !== "idle")
        throw new OperationError(
          "unknown",
          "Twitch did not confirm the request. Check before trying again.",
        );
      if (error instanceof OperationError) throw error;
      throw new OperationError(
        "failure",
        "Review the Twitch account and grant the required permission.",
      );
    },
  };
}
