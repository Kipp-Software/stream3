import { inputTextFacts } from "./input-text-facts.ts";
import * as Schema from "effect/Schema";
import {
  TwitchKnownUserSchema,
  type TwitchKnownUser,
  AutomationRuntimeFieldsSchema,
  isAutomationValue,
  TwitchChatMessageWireSchema,
  TwitchChatMessageOriginFieldsSchema,
  TwitchChatMessageFieldsSchema,
  type TwitchChatMessageOriginFields,
  type TwitchConnectionProfile,
  type AutomationValue,
} from "@stream3/contracts";

const failure = () =>
  Error("Twitch chat source metadata is invalid or exceeds supported bounds.");
function withInputTextFacts(fields: object, text: string): object {
  const complete = { ...fields, ...inputTextFacts(text) };
  if (
    isAutomationValue(complete) &&
    Schema.is(AutomationRuntimeFieldsSchema)(complete)
  )
    return complete;
  const overflow = { ...fields, input_words_status: "overflow" };
  return isAutomationValue(overflow) &&
    Schema.is(AutomationRuntimeFieldsSchema)(overflow)
    ? overflow
    : fields;
}
function facts(
  origin: TwitchChatMessageOriginFields,
): Record<string, AutomationValue> {
  const badges = origin.badges.map((badge) => ({
    Name: badge.set_id,
    Version: badge.id,
  }));
  const kinds = new Set(origin.badges.map((badge) => badge.set_id));
  const subscriberMonths = origin.badges
    .filter((badge) => badge.set_id === "subscriber")
    .map((badge) => badge.info);
  const month = subscriberMonths[0];
  const months =
    month !== undefined &&
    /^\d+$/.test(month) &&
    Number.isSafeInteger(Number(month)) &&
    subscriberMonths.every((value) => value === month)
      ? Number(month)
      : undefined;
  let offset = 0;
  const emotes: Array<Record<string, AutomationValue>> = [];
  for (const fragment of origin.message_fragments) {
    if (fragment.type === "emote") {
      if (!fragment.text || !fragment.emote) throw failure();
      emotes.push({
        Type: "Twitch",
        StartIndex: offset,
        EndIndex: offset + fragment.text.length - 1,
        Name: fragment.text,
        Id: fragment.emote.id,
      });
    }
    offset += fragment.text.length;
  }
  if (emotes.length > 50) throw failure();
  const shared = origin.source_broadcaster_user_id;
  if (shared !== undefined && shared !== null) {
    if (shared === origin.broadcaster_user_id) throw failure();
  } else if (
    [
      origin.source_broadcaster_user_login,
      origin.source_broadcaster_user_name,
      origin.source_message_id,
    ].some((value) => value !== undefined && value !== null)
  )
    throw failure();
  const reply = origin.reply;
  return {
    account_id: origin.broadcaster_user_id,
    broadcaster_user_id: origin.broadcaster_user_id,
    channel_id: origin.channel_id,
    user: origin.chatter_user_name,
    userName: origin.chatter_user_login,
    userId: origin.chatter_user_id,
    userType: "twitch",
    message_type: origin.message_type,
    msgId: origin.message_id,
    bits: origin.cheer?.bits ?? 0,
    role:
      origin.chatter_user_id === origin.broadcaster_user_id ||
      kinds.has("broadcaster")
        ? 4
        : kinds.has("moderator")
          ? 3
          : kinds.has("vip")
            ? 2
            : 1,
    isModerator: kinds.has("moderator"),
    isVip: kinds.has("vip"),
    isSubscribed: kinds.has("subscriber") || kinds.has("founder"),
    ...(months !== undefined ? { monthsSubscribed: months } : {}),
    badges,
    badgeCount: badges.length,
    color: origin.color,
    ...(origin.color
      ? {
          colorR: String(parseInt(origin.color.slice(1, 3), 16)),
          colorG: String(parseInt(origin.color.slice(3, 5), 16)),
          colorB: String(parseInt(origin.color.slice(5, 7), 16)),
        }
      : {}),
    message: origin.message_text,
    rawInput: origin.message_text,
    messageStripped: origin.message_fragments
      .filter((value) => value.type !== "emote")
      .map((value) => value.text)
      .join(""),
    messageCheermotesStripped: origin.message_fragments
      .filter((value) => value.type !== "cheermote")
      .map((value) => value.text)
      .join(""),
    mentions_status:
      origin.message_fragments.filter(
        (fragment) => fragment.type === "mention" && fragment.mention,
      ).length <= 24
        ? "available"
        : "overflow",
    mentions:
      origin.message_fragments.filter(
        (fragment) => fragment.type === "mention" && fragment.mention,
      ).length <= 24
        ? origin.message_fragments.flatMap((fragment) =>
            fragment.type === "mention" && fragment.mention
              ? [
                  {
                    userId: fragment.mention.user_id,
                    username: fragment.mention.user_login,
                    name: fragment.mention.user_name,
                  },
                ]
              : [],
          )
        : [],
    emotes,
    emoteCount: emotes.length,
    isHighlight: origin.message_type === "channel_points_highlighted",
    isReply: !!reply,
    fromSharedChat: !!shared,
    ...(reply
      ? {
          "reply.msgId": reply.parent_message_id,
          "reply.userId": reply.parent_user_id,
          "reply.userLogin": reply.parent_user_login,
          "reply.userName": reply.parent_user_name,
          "reply.msgBody": reply.parent_message_body.replaceAll(" ", "\\s"),
          "reply.threadMsgId": reply.thread_message_id,
          "reply.threadUserLogin": reply.thread_user_login,
        }
      : {}),
    ...Object.fromEntries(
      [
        "source_broadcaster_user_id",
        "source_broadcaster_user_login",
        "source_broadcaster_user_name",
        "source_message_id",
      ].flatMap((key) => {
        const value = Reflect.get(origin, key);
        return value === undefined ? [] : [[key, value]];
      }),
    ),
  };
}
function image(value: unknown): string | undefined {
  if (
    typeof value !== "string" ||
    value.length > 2000 ||
    Array.from(value).some((char) => char.charCodeAt(0) <= 32) ||
    /[{}]/u.test(value)
  )
    return;
  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" &&
      url.hostname === "static-cdn.jtvnw.net" &&
      !url.username &&
      !url.password &&
      !url.port
    )
      return value;
  } catch {
    /* Optional artwork never fabricates a URL. */
  }
}
const assetsSchema = Schema.Struct({
  template: Schema.optional(Schema.Unknown),
  badges: Schema.optional(Schema.Unknown),
});
function artworkStatus(values: readonly { ImageUrl?: string }[]) {
  const found = values.filter((value) => value.ImageUrl !== undefined).length;
  return found === values.length
    ? "available"
    : found === 0
      ? "unavailable"
      : "partial";
}
/** Immutable receiver-context facts are shared with the journal's route validator. */
export function validateTwitchChatMessageSource(
  originValue: unknown,
  sourceValue: unknown,
): void {
  try {
    const origin = Schema.decodeUnknownSync(
      TwitchChatMessageOriginFieldsSchema,
    )(originValue);
    const source = Schema.decodeUnknownSync(TwitchChatMessageFieldsSchema)(
      sourceValue,
    );
    if (source.input_words_status === "available") {
      const expectedInput = inputTextFacts(origin.message_text);
      for (const [key, value] of Object.entries(expectedInput))
        if (JSON.stringify(value) !== JSON.stringify(Reflect.get(source, key)))
          throw failure();
    }
    const expected = facts(origin);
    for (const [key, value] of Object.entries(expected)) {
      const actual = Reflect.get(source, key);
      const selected =
        key === "emotes" || key === "badges"
          ? actual.map(
              ({ ImageUrl: _image, ...rest }: { ImageUrl?: string }) => rest,
            )
          : actual;
      if (JSON.stringify(value) !== JSON.stringify(selected)) throw failure();
    }
    for (const key of [
      "monthsSubscribed",
      "colorR",
      "colorG",
      "colorB",
      "reply.msgId",
      "reply.userId",
      "reply.userLogin",
      "reply.userName",
      "reply.msgBody",
      "reply.threadMsgId",
      "reply.threadUserLogin",
      "source_broadcaster_user_id",
      "source_broadcaster_user_login",
      "source_broadcaster_user_name",
      "source_message_id",
    ]) {
      if (expected[key] === undefined && Reflect.get(source, key) !== undefined)
        throw failure();
    }
  } catch {
    throw failure();
  }
}
/** Source metadata is selected before the independent display projection truncates it. */
export function projectTwitchChatMessage(
  value: unknown,
  accountId: string,
  observedAt: number,
  profile: TwitchConnectionProfile,
  assetsValue?: unknown,
) {
  try {
    const wire = Schema.decodeUnknownSync(TwitchChatMessageWireSchema)(value);
    if (
      wire.broadcaster_user_id !== accountId ||
      profile.broadcastUserId !== accountId ||
      !Number.isSafeInteger(observedAt) ||
      observedAt < 0
    )
      throw failure();
    const { message, ...common } = wire;
    const originFields = Schema.decodeUnknownSync(
      TwitchChatMessageOriginFieldsSchema,
    )({
      ...common,
      channel_id: accountId,
      message_text: message.text,
      message_fragments: message.fragments,
    });
    const selected = facts(originFields);
    let assets: typeof assetsSchema.Type = {};
    try {
      assets = Schema.decodeUnknownSync(assetsSchema)(assetsValue ?? {});
    } catch {
      /* Unavailable decoration remains explicit. */
    }
    const badges = wire.badges.map((badge) => {
      const url = image(
        assets.badges && typeof assets.badges === "object"
          ? Reflect.get(assets.badges, `${badge.set_id}/${badge.id}`)
          : undefined,
      );
      return {
        Name: badge.set_id,
        Version: badge.id,
        ...(url ? { ImageUrl: url } : {}),
      };
    });
    let offset = 0;
    const emotes = wire.message.fragments.flatMap((fragment) => {
      const start = offset;
      offset += fragment.text.length;
      if (fragment.type !== "emote" || !fragment.emote) return [];
      const format = fragment.emote.format?.includes("static")
        ? "static"
        : fragment.emote.format?.includes("animated")
          ? "animated"
          : undefined;
      const url =
        format &&
        typeof assets.template === "string" &&
        assets.template.length <= 2000
          ? image(
              assets.template
                ?.replaceAll("{{id}}", encodeURIComponent(fragment.emote.id))
                .replaceAll("{{format}}", format)
                .replaceAll("{{theme_mode}}", "dark")
                .replaceAll("{{scale}}", "2.0"),
            )
          : undefined;
      return [
        {
          Type: "Twitch",
          StartIndex: start,
          EndIndex: offset - 1,
          Name: fragment.text,
          Id: fragment.emote.id,
          ...(url ? { ImageUrl: url } : {}),
        },
      ];
    });
    const baseFields = {
      ...selected,
      ...profile,
      activity_history_status: "unavailable",
      observed_at: new Date(observedAt).toISOString(),
      badges,
      emotes,
      badge_artwork_status: artworkStatus(badges),
      emote_artwork_status: artworkStatus(emotes),
    };
    const unavailableGroups = {
      ...baseFields,
      user_groups_status: "unavailable",
    };
    const fields = Schema.decodeUnknownSync(TwitchChatMessageFieldsSchema)(
      withInputTextFacts(
        isAutomationValue(unavailableGroups) ? unavailableGroups : baseFields,
        originFields.message_text,
      ),
    );
    Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(originFields);
    Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(fields);
    return {
      originFields,
      fields,
      userId: wire.chatter_user_id,
      channelId: accountId,
    };
  } catch {
    throw failure();
  }
}

/** Receiver-channel badge facts share the same interpretation as the authenticated chat source. */
export function projectTwitchObservedChatUser(
  origin: TwitchChatMessageOriginFields,
): TwitchKnownUser {
  try {
    const observed = facts(origin);
    return Schema.decodeUnknownSync(TwitchKnownUserSchema)({
      id: origin.chatter_user_id,
      login: origin.chatter_user_login,
      name: origin.chatter_user_name,
      platform: "twitch",
      role: observed.role,
      isSubscribed: observed.isSubscribed,
    });
  } catch {
    throw failure();
  }
}
