import * as Schema from "effect/Schema";
import { decodeProvider } from "@stream3/providers/accounts";
const Badges = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      set_id: Schema.String,
      versions: Schema.Array(
        Schema.Struct({ id: Schema.String, image_url_2x: Schema.String }),
      ),
    }),
  ),
});
const Image = Schema.optional(
  Schema.Struct({ "2": Schema.optional(Schema.String) }),
);
const Cheers = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      prefix: Schema.String,
      tiers: Schema.Array(
        Schema.Struct({
          id: Schema.Union([Schema.String, Schema.Number]),
          images: Schema.optional(
            Schema.Struct({
              dark: Schema.optional(
                Schema.Struct({ animated: Image, static: Image }),
              ),
            }),
          ),
        }),
      ),
    }),
  ),
});
import type { EventHooks } from "./events.ts";
export type TwitchChatAssets = {
  template?: string;
  badges: Record<string, string>;
  cheers: Record<string, { animated?: string; static?: string }>;
};
/** Cache metadata once per channel/session. Failed decoration never interrupts chat delivery. */
export class TwitchChatMetadata {
  private value: TwitchChatAssets = { badges: {}, cheers: {} };
  private expires = 0;
  private pending?: Promise<TwitchChatAssets>;
  current(hooks: EventHooks, accountId: string) {
    void this.get(hooks, accountId);
    return this.value;
  }
  async get(hooks: EventHooks, accountId: string) {
    if (this.pending) return this.pending;
    if (Date.now() < this.expires) return this.value;
    this.pending = this.load(hooks, accountId);
    try {
      return await this.pending;
    } catch {
      this.expires = Date.now() + 60000;
      return this.value;
    } finally {
      this.pending = undefined;
    }
  }
  private async load(hooks: EventHooks, accountId: string) {
    const results = await Promise.allSettled([
      hooks
        .request("https://api.twitch.tv/helix/chat/emotes/global")
        .then((value) =>
          decodeProvider(Schema.Struct({ template: Schema.String }), value),
        ),
      hooks
        .request("https://api.twitch.tv/helix/chat/badges/global")
        .then((value) => decodeProvider(Badges, value)),
      hooks
        .request(
          `https://api.twitch.tv/helix/chat/badges?broadcaster_id=${encodeURIComponent(accountId)}`,
        )
        .then((value) => decodeProvider(Badges, value)),
      hooks
        .request(
          `https://api.twitch.tv/helix/bits/cheermotes?broadcaster_id=${encodeURIComponent(accountId)}`,
        )
        .then((value) => decodeProvider(Cheers, value)),
    ]);
    const value: TwitchChatAssets = {
      ...this.value,
      badges: { ...this.value.badges },
      cheers: { ...this.value.cheers },
    };
    if (results[0].status === "fulfilled")
      value.template = results[0].value.template;
    for (const result of [results[1], results[2]])
      if (result.status === "fulfilled")
        for (const set of result.value.data ?? [])
          for (const version of set.versions ?? [])
            value.badges[`${set.set_id}/${version.id}`] = version.image_url_2x;
    if (results[3].status === "fulfilled")
      for (const cheer of results[3].value.data ?? [])
        for (const tier of cheer.tiers ?? [])
          value.cheers[`${String(cheer.prefix).toLowerCase()}/${tier.id}`] = {
            animated: tier.images?.dark?.animated?.["2"],
            static: tier.images?.dark?.static?.["2"],
          };
    this.value = value;
    this.expires =
      Date.now() +
      (results.every((result) => result.status === "fulfilled")
        ? 3600000
        : 60000);
    return value;
  }
}
