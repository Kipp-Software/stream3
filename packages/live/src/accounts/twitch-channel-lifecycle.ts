import * as Schema from "effect/Schema";
import { type Activity, twitchCategoryBoxArtError } from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
export class TwitchChannelLifecycleError extends RequestError {
  constructor(
    readonly outcome: "failure",
    message: string,
  ) {
    super(message);
  }
}
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const streams = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id,
      user_id: id,
      game_id: Schema.String.check(Schema.isMaxLength(512)),
      game_name: Schema.String.check(Schema.isMaxLength(200)),
      tags: Schema.Array(Schema.String.check(Schema.isMaxLength(100))).check(
        Schema.isMaxLength(10),
      ),
    }),
  ).check(Schema.isBetweenLength(1, 1)),
});
const games = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id,
      box_art_url: Schema.String.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(2000),
      ),
    }),
  ).check(Schema.isBetweenLength(1, 1)),
});
export async function enrichTwitchChannelLifecycle(
  activity: Activity,
  accountId: string,
  request: (url: string) => Promise<unknown>,
  check: () => void,
): Promise<Pick<Activity, "fields" | "structuredFields">> {
  const fields = structuredClone(activity.fields ?? {});
  check();
  if (activity.type === "stream_online") {
    const result = Schema.decodeUnknownSync(streams)(
      await request(
        `https://api.twitch.tv/helix/streams?user_id=${encodeURIComponent(accountId)}&first=1`,
      ),
    );
    check();
    const row = result.data[0]!;
    if (
      row.user_id !== accountId ||
      row.id !== fields.stream_id ||
      (row.game_id === "") !== (row.game_name === "")
    )
      throw new TwitchChannelLifecycleError(
        "failure",
        "Current Twitch stream does not match the observed stream.",
      );
    return {
      fields: {
        game: row.game_name,
        gameId: row.game_id,
        tagCount: row.tags.length,
        tagsDelimited: row.tags.join(","),
        ...Object.fromEntries(
          row.tags.map((tag, index) => [`tag${index}`, tag]),
        ),
      },
      structuredFields: { tags: [...row.tags] },
    };
  }
  if (activity.type === "channel_update") {
    const categoryId = fields.gameId;
    if (typeof categoryId !== "string")
      throw new TwitchChannelLifecycleError(
        "failure",
        "Missing observed category identity.",
      );
    if (categoryId === "") return { fields: { gameBoxArt: "" } };
    const result = Schema.decodeUnknownSync(games)(
      await request(
        `https://api.twitch.tv/helix/games?id=${encodeURIComponent(categoryId)}`,
      ),
    );
    check();
    const row = result.data[0]!;
    if (row.id !== categoryId)
      throw new TwitchChannelLifecycleError(
        "failure",
        "Category image does not match the observed category.",
      );
    const boxArt = row.box_art_url
      .replaceAll("{width}", "285")
      .replaceAll("{height}", "380");
    const error = twitchCategoryBoxArtError(boxArt);
    if (error) throw new TwitchChannelLifecycleError("failure", error);
    return { fields: { gameBoxArt: boxArt } };
  }
  return {};
}
