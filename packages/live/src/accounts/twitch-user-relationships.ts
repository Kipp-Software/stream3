import * as Schema from "effect/Schema";
import {
  twitchSharedChatEnrichmentScopes,
  type TwitchCommonUserFacts,
} from "@stream3/contracts";
export type MutableTwitchRelationshipFacts = {
  -readonly [
    K in keyof Omit<TwitchCommonUserFacts, "user_groups_status" | "userGroups">
  ]: TwitchCommonUserFacts[K];
};
const id = Schema.String.check(Schema.isBetweenLength(1, 100));
const rows = Schema.Struct({
  data: Schema.Array(Schema.Struct({ user_id: id })).check(
    Schema.isMaxLength(1),
  ),
});
const subscriptions = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      user_id: id,
      broadcaster_id: id,
      tier: Schema.Literals(["1000", "2000", "3000"]),
    }),
  ).check(Schema.isMaxLength(1)),
});
const dimensions = [
  {
    kind: "moderator",
    path: "moderation/moderators",
    scopes: twitchSharedChatEnrichmentScopes[0],
  },
  {
    kind: "vip",
    path: "channels/vips",
    scopes: twitchSharedChatEnrichmentScopes[1],
  },
  {
    kind: "subscription",
    path: "subscriptions",
    scopes: twitchSharedChatEnrichmentScopes[2],
  },
] as const;
export function markMissingTwitchUserPermissions(
  facts: MutableTwitchRelationshipFacts,
  scopes: readonly string[],
) {
  for (const dimension of dimensions)
    if (!dimension.scopes.some((scope) => scopes.includes(scope)))
      facts[`${dimension.kind}_status`] = "missing-permission";
}
/** Each selected result is a lookup-time fact, never an event-time badge snapshot. */
export async function readTwitchUserRelationships(options: {
  accountId: string;
  userId: string;
  facts: MutableTwitchRelationshipFacts;
  scopes: () => readonly string[];
  current: () => boolean;
  request: (url: string) => Promise<unknown>;
  select: (scopes: readonly string[] | undefined) => void;
}) {
  for (const dimension of dimensions) {
    if (!options.current()) break;
    const allowed = () =>
      dimension.scopes.some((scope) => options.scopes().includes(scope));
    const status = `${dimension.kind}_status` as const;
    if (!allowed()) {
      options.facts[status] = "missing-permission";
      continue;
    }
    options.select(dimension.scopes);
    try {
      const response = await options.request(
        `https://api.twitch.tv/helix/${dimension.path}?broadcaster_id=${encodeURIComponent(options.accountId)}&user_id=${encodeURIComponent(options.userId)}&first=1`,
      );
      if (!options.current()) break;
      if (!allowed()) {
        options.facts[status] = "missing-permission";
        continue;
      }
      if (dimension.kind === "subscription") {
        const selected = Schema.decodeUnknownSync(subscriptions)(response).data;
        if (
          selected.some(
            (row) =>
              row.user_id !== options.userId ||
              row.broadcaster_id !== options.accountId,
          )
        )
          throw Error("Relationship identity mismatch.");
        options.facts.isSubscribed = selected.length === 1;
        if (selected[0])
          options.facts.subscriptionTier = (
            { "1000": 1000, "2000": 2000, "3000": 3000 } as const
          )[selected[0].tier];
      } else {
        const selected = Schema.decodeUnknownSync(rows)(response).data;
        if (selected.some((row) => row.user_id !== options.userId))
          throw Error("Relationship identity mismatch.");
        if (dimension.kind === "moderator")
          options.facts.isModerator = selected.length === 1;
        else options.facts.isVip = selected.length === 1;
      }
      options.facts[status] = "available";
    } catch {
      options.facts[status] =
        options.current() && !allowed() ? "missing-permission" : "unavailable";
    } finally {
      options.select(undefined);
    }
  }
}
