import * as Schema from "effect/Schema";
import { audienceInteractions } from "@stream3/contracts";
import type {
  AccountConnection,
  AudienceCatalog,
  AudienceQuery,
} from "@stream3/contracts";
import { decodeProvider, ProviderError } from "@stream3/providers/accounts";
type Request = (url: string, init?: RequestInit) => Promise<unknown>;
const text = Schema.String.check(Schema.isMaxLength(2000));
const number = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
);
const reward = Schema.Struct({
  broadcaster_id: Schema.optional(text),
  id: text.check(Schema.isMinLength(1)),
  title: text,
  cost: number,
  prompt: text,
  is_enabled: Schema.Boolean,
  is_paused: Schema.Boolean,
});
const poll = Schema.Struct({
  id: text,
  title: text,
  status: text,
  choices: Schema.Array(
    Schema.Struct({ id: text, title: text, votes: Schema.optional(number) }),
  ).check(Schema.isMaxLength(audienceInteractions.polls.maxChoices)),
});
const prediction = Schema.Struct({
  id: text,
  title: text,
  status: text,
  winning_outcome_id: Schema.NullOr(text),
  outcomes: Schema.Array(
    Schema.Struct({
      id: text,
      title: text,
      users: Schema.optional(number),
      channel_points: Schema.optional(number),
    }),
  ).check(Schema.isMaxLength(audienceInteractions.predictions.maxChoices)),
});
const endpoint = (path: string, query: Record<string, string>) =>
  `https://api.twitch.tv/helix/${path}?${new URLSearchParams(query)}`;
function ready(account: AccountConnection, scope: string) {
  if (
    account.provider !== "twitch" ||
    account.status !== "connected" ||
    !account.accountId
  )
    throw Error("Connect Twitch to manage audience interactions.");
  if (
    !account.scopes.includes(`channel:manage:${scope}`) &&
    !account.scopes.includes(`channel:read:${scope}`)
  )
    throw Error(`Reconnect Twitch to grant ${scope} access.`);
  return account.accountId;
}
function eligibilityMessage(section: "polls" | "predictions") {
  return `Twitch ${section} require Affiliate or Partner status. Check this channel’s status in Twitch Creator Dashboard.`;
}

async function assertAudienceEligibility(
  id: string,
  section: "polls" | "predictions",
  request: Request,
) {
  const { data } = decodeProvider(
    Schema.Struct({
      data: Schema.Array(
        Schema.Struct({
          id: text,
          broadcaster_type: Schema.Literals(["", "affiliate", "partner"]),
        }),
      ).check(Schema.isMaxLength(1)),
    }),
    await request(endpoint("users", { id })),
  );
  const user = data[0];
  if (!user || user.id !== id)
    throw new Error(
      "Could not confirm this Twitch channel’s eligibility. Try again.",
    );
  if (user.broadcaster_type === "")
    throw new Error(eligibilityMessage(section));
}

/** Bounded provider reads; each section can load independently of unrelated scopes. */
export async function readAudience(
  account: AccountConnection,
  query: AudienceQuery & { provider: "twitch" },
  providerRequest: Request,
): Promise<AudienceCatalog> {
  const request: Request = async (url, init) => {
    try {
      return await providerRequest(url, init);
    } catch (error) {
      if (error instanceof ProviderError && error.status === 403) {
        if (query.section === "polls" || query.section === "predictions")
          throw new Error(
            `Twitch denied access. ${eligibilityMessage(query.section)}`,
          );
        const feature = "Channel Points";
        throw new Error(
          `Twitch denied ${feature} access. Check this channel’s eligibility in Twitch Creator Dashboard.`,
        );
      }
      throw error;
    }
  };
  const id = ready(
    account,
    query.section === "rewards" || query.section === "redemptions"
      ? "redemptions"
      : query.section,
  );
  const canManage = account.scopes.includes(
    `channel:manage:${query.section === "rewards" || query.section === "redemptions" ? "redemptions" : query.section}`,
  );
  if (query.section === "polls" || query.section === "predictions")
    await assertAudienceEligibility(id, query.section, providerRequest);
  switch (query.section) {
    case "rewards": {
      const [all, owned] = await Promise.all(
        [false, true].map(
          async (manageable) =>
            decodeProvider(
              Schema.Struct({
                data: Schema.Array(reward).check(Schema.isMaxLength(100)),
              }),
              await request(
                endpoint("channel_points/custom_rewards", {
                  broadcaster_id: id,
                  only_manageable_rewards: String(manageable),
                }),
              ),
            ).data,
        ),
      );
      for (const rows of [all, owned]) {
        if (
          rows.some(
            (row) =>
              row.broadcaster_id !== undefined && row.broadcaster_id !== id,
          ) ||
          new Set(rows.map((row) => row.id)).size !== rows.length
        )
          throw Error(
            "Twitch returned duplicate or mismatched reward identities.",
          );
      }
      const ids = new Set(owned.map((item) => item.id));
      return {
        section: "rewards",
        provider: "twitch",
        canManage,
        data: all.slice(0, 100).map((item) => ({
          id: item.id,
          title: item.title,
          cost: item.cost,
          prompt: item.prompt,
          enabled: item.is_enabled,
          paused: item.is_paused,
          manageable: ids.has(item.id),
        })),
      };
    }
    case "polls": {
      const data = decodeProvider(
        Schema.Struct({
          data: Schema.Array(poll).check(Schema.isMaxLength(20)),
        }),
        await request(endpoint("polls", { broadcaster_id: id, first: "20" })),
      ).data;
      return {
        section: "polls",
        provider: "twitch",
        canManage,
        data: data.slice(0, 20).map((item) => ({
          ...item,
          choices: item.choices.map((choice) => ({
            ...choice,
            votes: choice.votes ?? 0,
          })),
        })),
      };
    }
    case "predictions": {
      const data = decodeProvider(
        Schema.Struct({
          data: Schema.Array(prediction).check(Schema.isMaxLength(20)),
        }),
        await request(
          endpoint("predictions", { broadcaster_id: id, first: "20" }),
        ),
      ).data;
      return {
        section: "predictions",
        provider: "twitch",
        canManage,
        data: data.slice(0, 20).map((item) => ({
          id: item.id,
          title: item.title,
          status: item.status,
          winningOutcomeId: item.winning_outcome_id,
          outcomes: item.outcomes.map((outcome) => ({
            id: outcome.id,
            title: outcome.title,
            users: outcome.users ?? 0,
            points: outcome.channel_points ?? 0,
          })),
        })),
      };
    }
    case "redemptions": {
      const data = decodeProvider(
        Schema.Struct({
          data: Schema.Array(
            Schema.Struct({
              id: text,
              user_name: text,
              user_input: text,
              status: text,
              redeemed_at: text,
              reward: Schema.Struct({ id: text }),
            }),
          ).check(Schema.isMaxLength(50)),
        }),
        await request(
          endpoint("channel_points/custom_rewards/redemptions", {
            broadcaster_id: id,
            reward_id: query.rewardId,
            status: "UNFULFILLED",
            first: "50",
            sort: "OLDEST",
          }),
        ),
      ).data;
      if (data.some((item) => item.reward.id !== query.rewardId))
        throw Error(
          "Twitch returned a different reward. Refresh before managing redemptions.",
        );
      return {
        section: "redemptions",
        provider: "twitch",
        rewardId: query.rewardId,
        canManage,
        data: data.slice(0, 50).map((item) => ({
          id: item.id,
          rewardId: item.reward.id,
          user: item.user_name,
          input: item.user_input,
          status: item.status,
          redeemedAt: item.redeemed_at,
        })),
      };
    }
  }
}
