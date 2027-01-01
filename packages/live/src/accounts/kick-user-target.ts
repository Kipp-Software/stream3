import * as Schema from "effect/Schema";
import { normalizeKickLogin } from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
const userId = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
);
const channelResponse = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      broadcaster_user_id: userId,
      slug: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(50)),
    }),
  ).check(Schema.isBetweenLength(1, 1)),
});
export const KickUserIdentityWireSchema = Schema.Struct({
  user_id: userId,
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
});
/** Exact public-channel identity is shared by moderation, local groups and profile reads. */
export function decodeKickChannelTarget(
  payload: unknown,
  selection: { type: "login"; login: string } | { type: "id"; id: string },
): { id: string; login: string } {
  try {
    const row = Schema.decodeUnknownSync(channelResponse)(payload).data[0]!;
    const login = normalizeKickLogin(row.slug);
    const id = String(row.broadcaster_user_id);
    if (
      login &&
      (selection.type === "login"
        ? login === selection.login
        : id === selection.id)
    )
      return { id, login };
  } catch {
    /* Sanitize below; never include the provider payload. */
  }
  throw new RequestError(
    "Kick did not return one exact matching channel identity. Check the target and channel:read permission.",
  );
}
export function decodeKickUserTarget(
  payload: unknown,
  id: string,
): { id: string; name: string } {
  try {
    const row = Schema.decodeUnknownSync(
      Schema.Struct({
        data: Schema.Array(KickUserIdentityWireSchema).check(
          Schema.isBetweenLength(1, 1),
        ),
      }),
    )(payload).data[0]!;
    if (String(row.user_id) === id) return { id, name: row.name };
  } catch {
    /* Sanitize below; unrelated fields such as email are never retained. */
  }
  throw new RequestError(
    "Kick did not return one exact matching user identity. Check user:read permission.",
  );
}
