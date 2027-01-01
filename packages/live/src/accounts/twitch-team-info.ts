import * as Schema from "effect/Schema";
import {
  TwitchTeamInfoWireRowSchema,
  AutomationRuntimeFieldsSchema,
  TwitchTeamInfoResultSchema,
  normalizeTwitchUserLogin,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchTeamInfoOperation,
  type TwitchTeamInfoResult,
} from "@stream3/contracts";
import { isProviderTimestamp } from "@stream3/providers/provider-time";
import { RequestError } from "@stream3/workflows/errors";
import { decodeTwitchLoginTarget } from "./twitch-moderation-target.ts";
export class TwitchTeamInfoError extends RequestError {
  constructor(
    readonly outcome: "failure",
    message: string,
  ) {
    super(message);
  }
}
export function teamInfoFailure(error: unknown): never {
  if (error instanceof TwitchTeamInfoError) throw error;
  throw new TwitchTeamInfoError(
    "failure",
    "Could not read Twitch team information. Check the target, connection and supported snapshot bounds.",
  );
}
export function projectTwitchTeamInfo(
  payload: unknown,
  targetId: string,
): TwitchTeamInfoResult {
  const { data } = Schema.decodeUnknownSync(
    Schema.Struct({
      data: Schema.Array(TwitchTeamInfoWireRowSchema).check(
        Schema.isMaxLength(10),
      ),
    }),
  )(payload);
  const ids = new Set<string>();
  for (const row of data) {
    if (
      row.broadcaster_id !== targetId ||
      ids.has(row.id) ||
      !isProviderTimestamp(row.created_at) ||
      !isProviderTimestamp(row.updated_at)
    )
      throw new TwitchTeamInfoError(
        "failure",
        "Twitch returned invalid or inconsistent team information.",
      );
    ids.add(row.id);
  }
  // Reconstruct the declared public snapshot in a fixed order; never serialize extras.
  const rows = data.map((row) => ({
    broadcaster_id: row.broadcaster_id,
    broadcaster_login: row.broadcaster_login,
    broadcaster_name: row.broadcaster_name,
    background_image_url: row.background_image_url,
    banner: row.banner,
    created_at: row.created_at,
    updated_at: row.updated_at,
    info: row.info,
    thumbnail_url: row.thumbnail_url,
    team_name: row.team_name,
    team_display_name: row.team_display_name,
    id: row.id,
  }));
  const json = JSON.stringify(rows);
  if (json.length > 2000)
    throw new TwitchTeamInfoError(
      "failure",
      "The complete Twitch team snapshot exceeds the supported 2,000-character JSON limit.",
    );
  const result: AutomationPlatformResult = {
    teamCount: rows.length,
    _jsonTeamData: json,
  };
  rows.forEach((row, index) => {
    result[`teamId${index}`] = row.id;
    result[`teamName${index}`] = row.team_name;
    result[`teamDisplayName${index}`] = row.team_display_name;
    result[`teamBackgroundUrl${index}`] = row.background_image_url;
    result[`teamBannerUrl${index}`] = row.banner;
  });
  return Schema.decodeUnknownSync(TwitchTeamInfoResultSchema)(result);
}
export async function executeTwitchTeamInfo(
  account: AccountConnection,
  operation: TwitchTeamInfoOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<AutomationPlatformResult> {
  if (!account.accountId)
    throw new TwitchTeamInfoError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  const selectedId = operation.userId,
    selectedLogin = operation.userLogin;
  if (selectedId !== undefined && selectedLogin !== undefined)
    throw new TwitchTeamInfoError("failure", "Select one Twitch target.");
  let targetId = selectedId ?? account.accountId;
  check();
  if (selectedLogin !== undefined) {
    const login = normalizeTwitchUserLogin(selectedLogin);
    if (!login)
      throw new TwitchTeamInfoError("failure", "Enter a valid Twitch login.");
    targetId = decodeTwitchLoginTarget(
      await request(
        `https://api.twitch.tv/helix/users?${new URLSearchParams({ login })}`,
      ),
      login,
    ).id;
    check();
  }
  if (!/^[1-9][0-9]{0,99}$/.test(targetId))
    throw new TwitchTeamInfoError("failure", "Enter a valid Twitch user ID.");
  const value = await request(
    `https://api.twitch.tv/helix/teams/channel?${new URLSearchParams({ broadcaster_id: targetId })}`,
  );
  check();
  return Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(
    projectTwitchTeamInfo(value, targetId),
  );
}
