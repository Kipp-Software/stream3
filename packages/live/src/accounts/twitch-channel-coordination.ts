import * as Schema from "effect/Schema";
import {
  TwitchRaidProfileImageSchema,
  twitchSharedChatEnrichmentScopes,
  type AccountConnection,
} from "@stream3/contracts";
import type {
  TwitchChannelCoordinationSelection,
  TwitchChannelCoordinationProjection,
} from "@stream3/providers/twitch-channel-coordination";
import { RequestError } from "@stream3/workflows/errors";
export class TwitchChannelCoordinationError extends RequestError {
  constructor(
    readonly outcome: "failure",
    message: string,
  ) {
    super(message);
  }
}
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const relationship = Schema.Struct({
  data: Schema.Array(Schema.Struct({ user_id: id })).check(
    Schema.isMaxLength(1),
  ),
});
export async function enrichTwitchChannelCoordination(
  account: AccountConnection,
  selection: TwitchChannelCoordinationSelection,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<TwitchChannelCoordinationProjection> {
  const captured = structuredClone(selection),
    accountId = account.accountId;
  if (!accountId || captured.channelId !== accountId)
    throw Error("Coordination account identity changed.");
  const fields = { ...captured.fields };
  check();
  if (captured.enrichment.kind === "raid") {
    const targetId = captured.enrichment.targetId;
    const wire = Schema.decodeUnknownSync(
      Schema.Struct({
        data: Schema.Array(
          Schema.Struct({
            id,
            profile_image_url: TwitchRaidProfileImageSchema,
          }),
        ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
      }),
    )(
      await request(
        `https://api.twitch.tv/helix/users?id=${encodeURIComponent(targetId)}`,
      ),
    );
    check();
    if (wire.data[0]!.id !== targetId)
      throw Error("Raid target lookup did not match.");
    fields.raidUserProfileImageURL = wire.data[0]!.profile_image_url;
    fields.raidUserProfileImageEscaped = JSON.stringify(
      wire.data[0]!.profile_image_url,
    ).slice(1, -1);
  } else {
    if (
      !twitchSharedChatEnrichmentScopes.every((group) =>
        group.some((scope) => account.scopes.includes(scope)),
      )
    )
      throw new TwitchChannelCoordinationError(
        "failure",
        "Shared Chat host details require moderator, VIP and subscriber read permissions. Reconnect Twitch in Connections.",
      );
    const hostId = captured.enrichment.hostId;
    const reads = [
      { path: "moderation/moderators", field: "host.isModerator" },
      { path: "channels/vips", field: "host.isVip" },
      { path: "subscriptions", field: "host.isSubscribed" },
    ] as const;
    for (const read of reads) {
      check();
      const response = await request(
        `https://api.twitch.tv/helix/${read.path}?broadcaster_id=${encodeURIComponent(accountId)}&user_id=${encodeURIComponent(hostId)}&first=1`,
      );
      check();
      const wire = Schema.decodeUnknownSync(relationship)(response);
      if (wire.data.some((row) => row.user_id !== hostId))
        throw Error("Host relationship lookup did not match.");
      if (read.path === "subscriptions" && wire.data.length) {
        const owned = Schema.decodeUnknownSync(
          Schema.Struct({
            data: Schema.Array(Schema.Struct({ broadcaster_id: id })).check(
              Schema.isMinLength(1),
              Schema.isMaxLength(1),
            ),
          }),
        )(response);
        if (owned.data[0]!.broadcaster_id !== accountId)
          throw Error(
            "Subscription relationship belongs to another broadcaster.",
          );
      }
      fields[read.field] = wire.data.length === 1;
    }
  }
  check();
  return {
    eventType: captured.eventType,
    userId: captured.userId,
    channelId: captured.channelId,
    fields,
  };
}
