import { decodeKickRewardProfiles } from "./kick-reward-profile.ts";
import type { PlatformOperation } from "./automation.ts";
import * as Schema from "effect/Schema";
import type {
  AccountConnection,
  AudienceCatalog,
  AudienceQuery,
  AutomationPlatformResult,
} from "@stream3/contracts";
import { decodeProvider, ProviderError } from "@stream3/providers/accounts";
type Request = (url: string, init?: RequestInit) => Promise<unknown>;
const text = Schema.String.check(Schema.isMaxLength(2000));
const id = text.check(Schema.isMinLength(1));
const groups = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      reward: Schema.Struct({
        id,
        can_manage: Schema.optional(Schema.Boolean),
      }),
      redemptions: Schema.Array(
        Schema.Struct({
          id,
          user_input: text,
          redeemed_at: text,
          status: Schema.Literals(["pending", "accepted", "rejected"]),
          redeemer: Schema.Struct({
            user_id: Schema.Number,
            username: Schema.optional(text),
          }),
        }),
      ).check(Schema.isMaxLength(100)),
    }),
  ).check(Schema.isMaxLength(50)),
});
const root = "https://api.kick.com/public/v1/channels/rewards";
const json = (method: string, body: unknown) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
function ready(account: AccountConnection, write = false) {
  if (account.provider !== "kick" || account.status !== "connected")
    throw Error("Connect Kick to manage rewards.");
  const canManage = account.scopes.includes("channel:rewards:write");
  if (!canManage && (write || !account.scopes.includes("channel:rewards:read")))
    throw Error(
      `Reconnect Kick in Connections to grant channel:rewards:${write ? "write" : "read"} access. Enable Channel Points in your Kick dashboard.`,
    );
  return canManage;
}
function authorized(request: Request): Request {
  return async (url, init) => {
    try {
      return await request(url, init);
    } catch (error) {
      if (error instanceof ProviderError && error.status === 403)
        throw Error(
          "Kick denied reward access. Enable Channel Points in your Kick dashboard. Only the app that created a reward can edit it or resolve its redemptions.",
        );
      throw error;
    }
  };
}
export async function readKickRewards(
  account: AccountConnection,
  query: Extract<AudienceQuery, { section: "rewards" | "redemptions" }>,
  providerRequest: Request,
): Promise<AudienceCatalog> {
  const canManage = ready(account);
  const request = authorized(providerRequest);
  if (query.section === "rewards") {
    const data = decodeKickRewardProfiles(await request(root));
    return {
      provider: "kick",
      section: "rewards",
      canManage,
      data: data.map((item) => ({
        id: item.reward_id,
        title: item.title,
        cost: item.cost,
        prompt: item.prompt,
        enabled: item.enabled,
        paused: item.paused,
        manageable: null,
      })),
    };
  }
  const data = decodeProvider(
    groups,
    await request(
      `${root}/redemptions?${new URLSearchParams({ reward_id: query.rewardId, status: "pending" })}`,
    ),
  ).data;
  if (data.some((group) => group.reward.id !== query.rewardId))
    throw Error("Kick returned redemptions for a different reward.");
  return {
    provider: "kick",
    section: "redemptions",
    rewardId: query.rewardId,
    canManage:
      canManage && data.some((group) => group.reward.can_manage === true),
    data: data
      .flatMap((group) =>
        group.redemptions.map((item) => ({
          id: item.id,
          rewardId: group.reward.id,
          user: item.redeemer.username ?? `User ${item.redeemer.user_id}`,
          input: item.user_input,
          status:
            item.status === "pending"
              ? "UNFULFILLED"
              : item.status === "accepted"
                ? "FULFILLED"
                : "CANCELED",
          redeemedAt: item.redeemed_at,
        })),
      )
      .slice(0, 50),
  };
}
export async function executeKickRedemption(
  account: AccountConnection,
  op: PlatformOperation<"kick", "reward-redemption">,
  providerRequest: Request,
): Promise<AutomationPlatformResult> {
  ready(account, true);
  const request = authorized(providerRequest);

  // Check identity and ownership before acting on an ID supplied by a template.
  const data = decodeProvider(
    groups,
    await request(
      `${root}/redemptions?${new URLSearchParams({ id: op.redemptionId })}`,
    ),
  ).data;
  if (
    !data.some(
      (group) =>
        group.reward.id === op.rewardId &&
        group.reward.can_manage === true &&
        group.redemptions.some(
          (item) => item.id === op.redemptionId && item.status === "pending",
        ),
    )
  )
    throw Error(
      "Kick redemption is not pending or this app does not own its reward.",
    );
  const response = decodeProvider(
    Schema.Struct({
      data: Schema.NullOr(
        Schema.Array(Schema.Unknown).check(Schema.isMaxLength(25)),
      ),
    }),
    await request(
      `${root}/redemptions/${op.status === "fulfilled" ? "accept" : "reject"}`,
      json("POST", { ids: [op.redemptionId] }),
    ),
  );
  if (response.data?.length)
    throw Error(
      "Kick did not confirm the redemption change. Check Kick before retrying.",
    );
  return {
    redemption_id: op.redemptionId,
    reward_id: op.rewardId,
    status: op.status,
  };
}
