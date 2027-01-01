import {
  validProviderAccountId,
  type AutomationPlatformOperation,
  type AutomationPlatformResult,
  liveCapabilities,
} from "@stream3/contracts";
import { OperationError } from "@stream3/workflows/errors";
import type { Prepare } from "../automation.ts";
import type { AccountCredentialKey } from "../vault.ts";
import type { AccountOperation, AccountView } from "./authority.ts";
import { executeKickBan } from "../kick-ban.ts";
import { json, liveProviders, twitch, url } from "../provider-live.ts";

type ReadActor = Extract<AutomationPlatformOperation, { type: "actor-get" }>;
type Control = Extract<AutomationPlatformOperation, { type: "actor-control" }>;
type View = (provider: AccountCredentialKey) => AccountView;
type Identity = Pick<ReadActor, "provider" | "role">;
const credential = ({ provider, role }: Identity): AccountCredentialKey =>
  role === "bot" ? `${provider}-bot` : provider;
const connected = (owner: AccountView) =>
  owner.lifecycle === "open" &&
  owner.connection.status === "connected" &&
  owner.authorization.session?.accountId === owner.connection.accountId
    ? owner.authorization.session
    : undefined;
export function readActor(view: View, selection: Identity) {
  const { provider, role } = selection;
  const primary = view(provider),
    owner = view(credential(selection));
  const actor = connected(owner),
    accountId = connected(primary)?.accountId ?? "";
  const channelId = accountId
    ? provider === "youtube"
      ? (primary.chatId ?? "")
      : accountId
    : "";
  const scopes = actor?.scopes ?? [];
  const capabilities = liveCapabilities({
    provider,
    status: owner.connection.status,
    scopes,
  });
  return {
    provider,
    role,
    accountId,
    channelId,
    actorId: actor?.accountId ?? "",
    displayName: actor ? (owner.connection.displayName ?? "") : "",
    connected: !!actor,
    receiving: !!accountId && primary.connection.events === "listening",
    canModerate: !!channelId && capabilities.ban,
    canManageChat: !!channelId && capabilities.delete,
    canWhisper:
      !!accountId &&
      provider === "twitch" &&
      scopes.includes("user:manage:whispers"),
  };
}

export function actingAccountControls(deps: {
  account: View;
  execute: AccountOperation;
  stopping: () => boolean;
  supersede: (
    accountId: string,
    userId: string,
    check: () => void,
  ) => Promise<void>;
  cleared: (accountId: string) => void;
}) {
  const { account, execute } = deps;
  const fail = (message: string): never => {
    throw new OperationError("failure", message);
  };
  return {
    "actor-get": async (op: ReadActor) => readActor(account, op),
    "actor-control": async (
      op: Control,
      signal?: AbortSignal,
      prepare?: Prepare,
    ): Promise<AutomationPlatformResult> => {
      if (!prepare) return fail("A durable acting account permit is required.");
      const { provider, accountId, actorId, action } = op;
      const key = credential(op);
      const channel = account(provider),
        sender = account(key);
      const generation = channel.generation,
        senderGeneration = sender.generation;
      const channelId = provider === "youtube" ? op.channelId : accountId;
      const current = () =>
        !deps.stopping() &&
        channel.generation === generation &&
        sender.generation === senderGeneration &&
        connected(channel)?.accountId === accountId &&
        connected(sender)?.accountId === actorId &&
        (provider !== "youtube" ||
          (!!channelId && channel.chatId === channelId));
      const valid = (value: string) =>
        validProviderAccountId(provider, value) && !value.startsWith("$");
      if (!current() || !valid(accountId) || !valid(actorId))
        return fail(
          "The selected broadcaster, acting account or live chat changed. Review the acting account.",
        );
      if (
        "userId" in op &&
        (!valid(op.userId) ||
          op.userId === actorId ||
          (op.userId === accountId && action !== "whisper"))
      )
        return fail(
          "Choose an exact viewer ID distinct from the acting account and channel owner.",
        );
      if (
        action === "whisper" &&
        (!op.text.trim() || op.text.length > 500 || /[\r\n]/.test(op.text))
      )
        return fail("Enter a single line of up to 500 characters.");
      const authorized = () => {
        if (!current()) return false;
        const observed = readActor(account, op);
        return action === "whisper"
          ? observed.canWhisper
          : action === "clear-chat"
            ? observed.canManageChat
            : observed.canModerate;
      };
      const expected =
        provider === "twitch" &&
        ["unban", "whisper", "clear-chat"].includes(action)
          ? 204
          : 200;
      const done = () => ({ accountId, actorId, action, acknowledged: true });
      return execute({
        provider: key,
        effect: "write",
        signal,
        capturedCurrent: authorized,
        matches: (_, init) =>
          init.method === "POST" || init.method === "DELETE",
        execute: async (actor, request, check, dispatch) => {
          // Never persist the whisper body in the dispatch permit.
          check();
          await prepare({
            kind: "actor-control",
            provider,
            accountId,
            actorId,
            role: op.role,
            action,
            channelId,
            userId: "userId" in op ? op.userId : null,
            duration: op.action === "timeout" ? op.duration : null,
          });
          check();
          const context = {
            accountId,
            moderatorId: actorId,
            channelId,
            request,
          };
          if (op.action === "whisper") {
            await request(
              url(twitch + "/whispers", {
                from_user_id: actorId,
                to_user_id: op.userId,
              }),
              json("POST", { message: op.text }),
            );
          } else if (op.action === "clear-chat") {
            await request(
              url(twitch + "/moderation/chat", {
                broadcaster_id: accountId,
                moderator_id: actorId,
              }),
              json("DELETE"),
            );
          } else if (op.provider === "kick") {
            await executeKickBan(
              { ...actor, accountId },
              {
                type: "moderate",
                provider: "kick",
                action: op.action,
                userId: op.userId,
                ...(op.action === "timeout" ? { duration: op.duration } : {}),
              },
              request,
              check,
              () => {},
            );
          } else {
            if (op.provider === "twitch") {
              await deps.supersede(accountId, op.userId, check);
              check();
            }
            if (op.action === "unban")
              await liveProviders.twitch.unban(context, { userId: op.userId });
            else
              await liveProviders[op.provider].ban(
                context,
                op.userId,
                op.action === "timeout" ? op.duration : undefined,
              );
          }
          const state = dispatch();
          if (state.phase !== "response" || state.status !== expected)
            throw new Error("Missing exact acknowledgement");
          return done();
        },
        observeDispatch: (state) => {
          if (
            action === "clear-chat" &&
            state.phase === "response" &&
            state.status === 204 &&
            current()
          ) {
            try {
              deps.cleared(accountId);
            } catch {
              /* A display listener cannot reverse an acknowledgement. */
            }
          }
        },
        failure: (state) => {
          if (state.phase === "response" && state.status === expected) {
            return done();
          }
          if (state.phase === "idle")
            return fail(
              "No request sent. Check the selected actor, chat and permission scopes.",
            );
          if (
            state.phase === "response" &&
            [400, 401, 403, 404, 409, 422, 429].includes(state.status)
          )
            return fail(
              `The provider rejected this actor or target (HTTP ${state.status}). Check the moderator role and permissions.`,
            );
          throw new OperationError(
            "unknown",
            "The provider did not confirm this action. Inspect the channel before trying again.",
          );
        },
      });
    },
  };
}
