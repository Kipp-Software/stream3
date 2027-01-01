import * as Schema from "effect/Schema";
import {
  TwitchUserInfoGetUsersResponseSchema,
  TwitchUserChannelInfoResponseSchema,
  TwitchUserInfoResultSchema,
  TwitchBroadcasterInfoResultSchema,
  AutomationRuntimeFieldsSchema,
  providerUserTarget,
  TwitchActivityHistorySnapshotSchema,
  twitchActivityHistoryFields,
  type TwitchActivityHistorySnapshot,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchBroadcasterInfoOperation,
  type TwitchUserInfoOperation,
} from "@stream3/contracts";
import { twitchConnectionProfileFromUser } from "@stream3/providers/twitch-connection-profile";
import { isProviderTimestamp } from "@stream3/providers/provider-time";
import { RequestError } from "@stream3/workflows/errors";
import {
  readTwitchUserRelationships,
  markMissingTwitchUserPermissions,
  type MutableTwitchRelationshipFacts,
} from "./twitch-user-relationships.ts";
export class TwitchUserInfoError extends RequestError {
  constructor(
    readonly outcome: "failure",
    message: string,
  ) {
    super(message);
  }
}
export type UserInfoObservation = {
  core?: AutomationPlatformResult;
  facts: MutableTwitchRelationshipFacts;
  history: TwitchActivityHistorySnapshot;
};
export const userInfoObservation = (): UserInfoObservation => ({
  history: Object.freeze({ status: "unavailable" }),
  facts: {
    moderator_status: "unavailable",
    vip_status: "unavailable",
    subscription_status: "unavailable",
  },
});
function selectedResult(
  observation: UserInfoObservation,
): AutomationPlatformResult {
  if (!observation.core)
    throw new TwitchUserInfoError(
      "failure",
      "Twitch user information is unavailable.",
    );
  const { facts, core } = observation;
  return Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(
    Schema.decodeUnknownSync(TwitchUserInfoResultSchema)({
      ...core,
      ...twitchActivityHistoryFields(observation.history, "target"),
      moderator_status: facts.moderator_status,
      vip_status: facts.vip_status,
      subscription_status: facts.subscription_status,
      ...(facts.isModerator !== undefined
        ? { targetIsModerator: facts.isModerator }
        : {}),
      ...(facts.isVip !== undefined ? { targetIsVip: facts.isVip } : {}),
      ...(facts.isSubscribed !== undefined
        ? { targetIsSubscribed: facts.isSubscribed }
        : {}),
      ...(facts.subscriptionTier !== undefined
        ? { targetSubscriptionTier: facts.subscriptionTier }
        : {}),
    }),
  );
}
export function userInfoFailure(
  observation: UserInfoObservation,
  error: unknown,
): AutomationPlatformResult {
  if (observation.core) return structuredClone(selectedResult(observation));
  if (error instanceof TwitchUserInfoError) throw error;
  throw new TwitchUserInfoError(
    "failure",
    "Could not read Twitch user information. Check the target, connection and supported response bounds.",
  );
}
export async function executeTwitchUserInfo(
  account: AccountConnection,
  operation: TwitchBroadcasterInfoOperation | TwitchUserInfoOperation,
  request: (url: string) => Promise<unknown>,
  check: () => void,
  observation: UserInfoObservation,
  context: {
    current: () => boolean;
    scopes: () => readonly string[];
    select: (scopes: readonly string[] | undefined) => void;
    history?: (
      accountId: string,
      userId: string,
      current: () => boolean,
    ) => Promise<TwitchActivityHistorySnapshot>;
  },
): Promise<AutomationPlatformResult> {
  if (!account.accountId)
    throw new TwitchUserInfoError(
      "failure",
      "Connect Twitch before reading user information.",
    );
  const accountId = account.accountId;
  const kind = operation.type;
  const selector =
    kind === "user-info-get"
      ? providerUserTarget("twitch", operation)
      : ({ type: "id", id: accountId } as const);
  if (!selector)
    throw new TwitchUserInfoError(
      "failure",
      "Enter a stable Twitch user ID or an exact login.",
    );
  check();
  const row = Schema.decodeUnknownSync(TwitchUserInfoGetUsersResponseSchema)(
    await request(
      `https://api.twitch.tv/helix/users?${new URLSearchParams(selector.type === "login" ? { login: selector.login } : { id: selector.id })}`,
    ),
  ).data[0];
  const sampledAt = Date.now();
  check();
  if (!row) {
    if (kind === "user-info-get") return { addTargetResult: false };
    throw new TwitchUserInfoError(
      "failure",
      "The connected Twitch broadcaster was not returned.",
    );
  }
  if (
    (selector.type === "login"
      ? row.login !== selector.login
      : row.id !== selector.id) ||
    !isProviderTimestamp(row.created_at) ||
    Date.parse(row.created_at) > sampledAt
  )
    throw new TwitchUserInfoError(
      "failure",
      "Twitch returned inconsistent user identity or creation time.",
    );
  const profile = twitchConnectionProfileFromUser(row);
  if (kind === "broadcaster-info-get")
    return Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(
      Schema.decodeUnknownSync(TwitchBroadcasterInfoResultSchema)({
        ...profile,
        broadcastUserType: "Twitch",
        broadcasterCreatedAt: row.created_at,
        broadcasterDescription: row.description,
        broadcasterOfflineUrl: row.offline_image_url,
        broadcasterProfileUrl: row.profile_image_url,
      }),
    );
  const channel = Schema.decodeUnknownSync(TwitchUserChannelInfoResponseSchema)(
    await request(
      `https://api.twitch.tv/helix/channels?${new URLSearchParams({ broadcaster_id: row.id })}`,
    ),
  ).data[0]!;
  check();
  if (channel.broadcaster_id !== row.id)
    throw new TwitchUserInfoError(
      "failure",
      "Twitch returned a different target channel.",
    );
  const core: AutomationPlatformResult = {
    addTargetResult: true,
    accountAge: Math.floor((sampledAt - Date.parse(row.created_at)) / 1000),
    createdAt: row.created_at,
    game: channel.game_name,
    gameId: channel.game_id,
    tagCount: channel.tags.length,
    tags: [...channel.tags],
    tagsDelimited: channel.tags.join(","),
    targetChannelTitle: channel.title,
    targetDescription: row.description,
    targetDescriptionEscaped: encodeURIComponent(row.description),
    targetIsAffiliate: profile.broadcastIsAffiliate,
    targetIsPartner: profile.broadcastIsPartner,
    targetUser: row.display_name,
    targetUserId: row.id,
    targetUserName: row.login,
    targetUserProfileImageUrl: row.profile_image_url,
    targetUserProfileImageUrlEscaped: encodeURIComponent(row.profile_image_url),
    targetUserType: row.broadcaster_type,
  };
  channel.tags.forEach((tag, index) => {
    core[`tag${index}`] = tag;
  });
  // Validate the mandatory snapshot before making any optional relationship reads.
  const candidate = {
    core,
    facts: observation.facts,
    history: observation.history,
  };
  selectedResult(candidate);
  observation.core = core;
  if (context.history && context.current()) {
    try {
      check();
      const history = await context.history(accountId, row.id, () => {
        check();
        return context.current();
      });
      check();
      if (context.current())
        observation.history = Object.freeze(
          Schema.decodeUnknownSync(TwitchActivityHistorySnapshotSchema)(
            history,
          ),
        );
    } catch {
      observation.history = Object.freeze({ status: "unavailable" });
    }
  }
  markMissingTwitchUserPermissions(observation.facts, context.scopes());
  await readTwitchUserRelationships({
    accountId,
    userId: row.id,
    facts: observation.facts,
    request,
    ...context,
  });
  return structuredClone(selectedResult(observation));
}
