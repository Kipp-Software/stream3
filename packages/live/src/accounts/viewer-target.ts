import * as Schema from "effect/Schema";
import {
  providerUserTarget,
  YoutubeModerationIdentitySchema,
  viewerUserId,
  validProviderUserId,
  type AutomationPlatformOperation,
} from "@stream3/contracts";
import { decodeProvider } from "@stream3/providers/accounts";
import { OperationError } from "@stream3/workflows/errors";
import { decodeKickChannelTarget } from "./kick-user-target.ts";
import { youtube, url, type AccountRequest } from "./provider-live.ts";

type Selection = Extract<
  AutomationPlatformOperation,
  { type: "viewer-resolve" }
>;

export async function lookupYoutubeChannel(
  lookup: "id" | "handle" | "username",
  value: string,
  request: AccountRequest,
): Promise<string> {
  const id = YoutubeModerationIdentitySchema;
  const response = decodeProvider(
    Schema.Struct({
      nextPageToken: Schema.optional(id),
      items: Schema.Array(Schema.Struct({ id })).check(Schema.isMaxLength(2)),
    }),
    await request(
      url(`${youtube}/channels`, {
        part: "id",
        fields: "nextPageToken,items(id)",
        [lookup === "username"
          ? "forUsername"
          : lookup === "handle"
            ? "forHandle"
            : "id"]: value,
      }),
    ),
  );
  if (
    response.items.length !== 1 ||
    response.nextPageToken ||
    (lookup === "id" && response.items[0].id !== value)
  )
    throw new Error(
      "YouTube could not resolve one exact channel. Check the handle or legacy username, or use the channel ID.",
    );
  return response.items[0].id;
}

const invalid = () =>
  new OperationError(
    "failure",
    "Could not verify one matching viewer. Check the provider, account permissions and exact viewer identity.",
  );

/** Look up only the stable ID, without requesting profile fields or consulting
 * the local roster. A display name and a historical alias are never selectors. */
export async function resolveViewer(
  op: Selection,
  request: AccountRequest,
  check: () => void,
) {
  async function lookup() {
    if (op.provider === "youtube")
      return lookupYoutubeChannel(op.lookup, op.value, request);
    const selection = providerUserTarget(
      op.provider,
      op.lookup === "id" ? { userId: op.value } : { userLogin: op.value },
    );
    if (!selection) throw invalid();
    if (op.provider === "kick") {
      const query = new URLSearchParams(
        selection.type === "login"
          ? { slug: selection.login }
          : { broadcaster_user_id: selection.id },
      );
      return decodeKickChannelTarget(
        await request("https://api.kick.com/public/v1/channels?" + query),
        selection,
      ).id;
    }
    const query = new URLSearchParams(
      selection.type === "login"
        ? { login: selection.login }
        : { id: selection.id },
    );
    const { data } = decodeProvider(
      Schema.Struct({
        data: Schema.Array(
          Schema.Struct({ id: Schema.String, login: Schema.String }),
        ).check(Schema.isBetweenLength(1, 1)),
      }),
      await request("https://api.twitch.tv/helix/users?" + query),
    );
    const row = data[0];
    if (
      !validProviderUserId("twitch", row.id) ||
      (selection.type === "login"
        ? row.login !== selection.login
        : row.id !== selection.id)
    )
      throw invalid();
    return row.id;
  }
  const userId = await lookup();
  check();
  if (!Schema.is(viewerUserId)(userId)) throw invalid();
  return {
    platform: op.provider,
    accountId: op.accountId,
    userId,
    userIds: [userId],
  };
}
