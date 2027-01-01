import * as Schema from "effect/Schema";
import {
  resourceFields,
  resourcePageFields,
  resourceRevision,
  resourceSnapshotSchema,
} from "../integrations/resources";
import { isTwitchEmoteImageUrl } from "../twitch/twitch-emote-events";

const emote = Schema.Struct({
  ...resourceFields("emote"),
  imageUrl: Schema.String.check(Schema.makeFilter(isTwitchEmoteImageUrl)),
});
export const emotePageSize = 16;
const accountId = Schema.String.check(Schema.isBetweenLength(1, 200));
const emoteRead = {
  type: Schema.Literal("emote-catalog"),
  accountId,
  ...resourcePageFields,
};
const emotePlatform = Schema.Literals(["twitch", "kick"]);
const emoteCatalog = Schema.Literals(["7tv", "bttv"]);
export const snapshotOperations = {
  "emote-catalog": Schema.Union([
    Schema.Struct({
      ...emoteRead,
      platform: Schema.Literal("twitch"),
      catalog: emoteCatalog,
    }),
    Schema.Struct({
      ...emoteRead,
      platform: Schema.Literal("kick"),
      catalog: Schema.Literal("7tv"),
    }),
  ]),
  "broadcast-snapshot": Schema.Struct({
    type: Schema.Literal("broadcast-snapshot"),
    accountId,
    platform: Schema.Literals(["twitch", "kick", "youtube"]),
  }),
};

const policy = { effect: "read", retry: "safe" } as const;
export const snapshotCatalog = {
  "emote-catalog": {
    output: Schema.Struct({
      ...resourceSnapshotSchema(emote).fields,
      provider: emotePlatform,
      catalog: emoteCatalog,
      accountId,
      resources: Schema.Array(emote).check(Schema.isMaxLength(emotePageSize)),
      total: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 2000 })),
      nextOffset: Schema.NullOr(Schema.Int),
    }),
    policy,
  },
  "broadcast-snapshot": {
    output: Schema.Struct({
      revision: resourceRevision,
      accountId,
      provider: snapshotOperations["broadcast-snapshot"].fields.platform,
      state: Schema.Literals(["live", "offline", "unknown"]),
      observedAt: Schema.NullOr(Schema.Int),
      sessionId: Schema.NullOr(Schema.String),
      visibility: Schema.NullOr(
        Schema.Literals(["public", "private", "unlisted"]),
      ),
      audience: Schema.NullOr(
        Schema.Struct({ count: Schema.Int, observedAt: Schema.Int }),
      ),
      activeChat: Schema.NullOr(
        Schema.Struct({
          count: Schema.Int,
          observedAt: Schema.Int,
          withinMinutes: Schema.NullOr(Schema.Number),
        }),
      ),
    }),
    policy,
  },
};
