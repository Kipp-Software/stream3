import * as Schema from "effect/Schema";
import {
  AutomationRuntimeFieldsSchema,
  providerUserTarget,
  KickBroadcasterInfoResultSchema,
  KickUserInfoResultSchema,
  KickUserIdSchema,
  type AccountConnection,
  type AutomationPlatformResult,
  type KickBroadcasterInfoOperation,
  type KickUserInfoOperation,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import {
  decodeKickChannelTarget,
  decodeKickUserTarget,
} from "./kick-user-target.ts";
export class KickUserInfoError extends RequestError {
  constructor(
    readonly outcome: "failure",
    message: string,
  ) {
    super(message);
  }
}
export function kickUserInfoFailure(error: unknown): never {
  if (error instanceof KickUserInfoError) throw error;
  throw new KickUserInfoError(
    "failure",
    "Could not read Kick user information. Check the public channel login, channel:read and user:read permissions, connection and supported response bounds.",
  );
}
export async function executeKickUserInfo(
  account: AccountConnection,
  operation: KickBroadcasterInfoOperation | KickUserInfoOperation,
  request: (url: string) => Promise<unknown>,
  check: () => void,
): Promise<AutomationPlatformResult> {
  try {
    const accountId = account.accountId;
    const kind = operation.type;
    if (!Schema.is(KickUserIdSchema)(accountId))
      throw new KickUserInfoError(
        "failure",
        "Connect a Kick broadcaster before reading user information.",
      );
    const selector =
      kind === "user-info-get"
        ? providerUserTarget("kick", operation)
        : ({ type: "id", id: accountId } as const);
    if (!selector)
      throw new KickUserInfoError(
        "failure",
        "Enter a stable Kick user ID or an exact login.",
      );
    check();
    const channels = await request(
      `https://api.kick.com/public/v1/channels?${new URLSearchParams(selector.type === "login" ? { slug: selector.login } : { broadcaster_user_id: selector.id })}`,
    );
    check();
    const target = decodeKickChannelTarget(channels, selector);
    // Decode only the fields this operation needs; stream keys/ingest URLs are ignored.
    const details =
      kind === "user-info-get"
        ? Schema.decodeUnknownSync(
            Schema.Struct({
              data: Schema.Array(
                Schema.Struct({
                  category: Schema.optional(
                    Schema.NullOr(
                      Schema.Struct({
                        id: Schema.Number.check(
                          Schema.isInt(),
                          Schema.isBetween({
                            minimum: 0,
                            maximum: Number.MAX_SAFE_INTEGER,
                          }),
                        ),
                        name: Schema.String.check(Schema.isMaxLength(200)),
                      }),
                    ),
                  ),
                  channel_description: Schema.String.check(
                    Schema.isMaxLength(2000),
                  ),
                }),
              ).check(Schema.isBetweenLength(1, 1)),
            }),
          )(channels).data[0]!
        : undefined;
    const users = await request(
      `https://api.kick.com/public/v1/users?${new URLSearchParams({ id: target.id })}`,
    );
    check();
    const user = decodeKickUserTarget(users, target.id);
    const picture = Schema.decodeUnknownSync(
      Schema.Struct({
        data: Schema.Array(
          Schema.Struct({
            profile_picture: Schema.String.check(Schema.isMaxLength(2000)),
          }),
        ).check(Schema.isBetweenLength(1, 1)),
      }),
    )(users).data[0]!.profile_picture;
    const result =
      kind === "broadcaster-info-get"
        ? Schema.decodeUnknownSync(KickBroadcasterInfoResultSchema)({
            broadcastUser: user.name,
            broadcastUserId: user.id,
            broadcastUserName: target.login,
            broadcastUserType: "Kick",
            broadcasterProfileUrl: picture,
          })
        : Schema.decodeUnknownSync(KickUserInfoResultSchema)({
            ...(details?.category && details.category.id > 0
              ? {
                  targetGameStatus: "available",
                  targetGame: details.category.name,
                  targetGameId: String(details.category.id),
                }
              : { targetGameStatus: "unavailable" }),
            targetDescription: details!.channel_description,
            targetDescriptionEscaped: encodeURIComponent(
              details!.channel_description,
            ),
            targetUser: user.name,
            targetUserId: user.id,
            targetUserName: target.login,
            targetUserProfileImageUrl: picture,
            targetUserProfileImageUrlEscaped: encodeURIComponent(picture),
            user_type_status: "unavailable",
          });
    check();
    return Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(result);
  } catch (error) {
    return kickUserInfoFailure(error);
  }
}
