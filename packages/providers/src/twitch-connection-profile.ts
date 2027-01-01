import * as Schema from "effect/Schema";
import {
  TwitchConnectionProfileResponseSchema,
  type TwitchConnectionProfile,
} from "@stream3/contracts";
import { providerJson, ProviderError } from "./accounts.ts";

export function projectTwitchConnectionProfile(
  body: unknown,
  accountId: string,
): TwitchConnectionProfile {
  const { data } = Schema.decodeUnknownSync(
    TwitchConnectionProfileResponseSchema,
  )(body);
  const row = data[0]!;
  if (row.id !== accountId) throw new ProviderError(502, "invalid-response");
  return twitchConnectionProfileFromUser(row);
}

export function twitchConnectionProfileFromUser(
  row: (typeof TwitchConnectionProfileResponseSchema.Type)["data"][number],
) {
  return {
    profile_status: "available" as const,
    broadcastUserId: row.id,
    broadcastUserName: row.login,
    broadcastUser: row.display_name,
    broadcastIsAffiliate: row.broadcaster_type === "affiliate",
    broadcastIsPartner: row.broadcaster_type === "partner",
  };
}

export async function readTwitchConnectionProfile(
  credentials: { accountId: string; accessToken: string; clientId: string },
  signal: AbortSignal,
  request = providerJson,
): Promise<TwitchConnectionProfile> {
  const { accountId, accessToken, clientId } = credentials;
  if (signal.aborted) throw signal.reason;
  const body = await request(
    `https://api.twitch.tv/helix/users?id=${encodeURIComponent(accountId)}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Client-Id": clientId,
      },
    },
    signal,
    (status) => {
      if (status !== 200) throw new ProviderError(status, "request");
    },
  );
  if (signal.aborted) throw signal.reason;
  return projectTwitchConnectionProfile(body, accountId);
}
