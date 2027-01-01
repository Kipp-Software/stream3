import * as Schema from "effect/Schema";
import {
  TwitchIrcMetadataNoticeSchema,
  type TwitchIrcMetadataNotice,
} from "@stream3/contracts";
export const twitchIrcLineByteLimit = 64 * 1024;
export class TwitchIrcNoticeProtocolError extends Error {
  constructor() {
    super("Twitch IRC metadata protocol is unavailable.");
    this.name = "TwitchIrcNoticeProtocolError";
  }
}
export type TwitchIrcNoticeMessage =
  | { type: "notice"; notice: TwitchIrcMetadataNotice }
  | { type: "ping"; value: string }
  | { type: "cap"; ack: boolean; capabilities: readonly string[] }
  | { type: "authenticated"; login: string }
  | { type: "identity"; userId: string }
  | { type: "room"; login: string; channelId: string }
  | { type: "reconnect" }
  | { type: "server-notice" }
  | { type: "ignored" };
function unescape(value: string): string {
  return value.replace(/\\(.)|\\$/g, (_match, character: string | undefined) =>
    character === undefined
      ? ""
      : ({ s: " ", ":": ";", "\\": "\\", r: "\r", n: "\n" }[character] ??
        character),
  );
}
const identifier = (value: string | undefined) => {
  if (value === undefined || !/^[1-9][0-9]{0,99}$/.test(value))
    throw new TwitchIrcNoticeProtocolError();
  return value;
};
function quantity(value: string): number {
  if (!/^\d+$/.test(value)) throw new TwitchIrcNoticeProtocolError();
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new TwitchIrcNoticeProtocolError();
  return number;
}
/** One complete CRLF-stripped line. Only selected public facts leave this boundary. */
export function parseTwitchIrcNotice(line: string): TwitchIrcNoticeMessage {
  try {
    if (
      !line ||
      new TextEncoder().encode(line).byteLength > twitchIrcLineByteLimit ||
      line.includes("\r") ||
      line.includes("\n") ||
      line.includes("\0")
    )
      throw Error();
    let rest = line;
    const tags: Record<string, string> = Object.create(null);
    if (rest.startsWith("@")) {
      const end = rest.indexOf(" ");
      if (end < 0) throw Error();
      for (const tag of rest.slice(1, end).split(";")) {
        const equals = tag.indexOf("=");
        const key = equals < 0 ? tag : tag.slice(0, equals);
        if (
          !/^[+a-zA-Z0-9_/-][a-zA-Z0-9+./_-]{0,199}$/.test(key) ||
          Object.hasOwn(tags, key)
        )
          throw Error();
        tags[key] = unescape(equals < 0 ? "" : tag.slice(equals + 1));
      }
      rest = rest.slice(end + 1);
    }
    let prefix: string | undefined;
    if (rest.startsWith(":")) {
      const end = rest.indexOf(" ");
      if (end < 0) throw Error();
      prefix = rest.slice(1, end);
      rest = rest.slice(end + 1);
    }
    const trailing = rest.indexOf(" :");
    const params = (trailing < 0 ? rest : rest.slice(0, trailing))
      .split(" ")
      .filter(Boolean);
    if (trailing >= 0) params.push(rest.slice(trailing + 2));
    const command = params.shift();
    if (command === "PING") {
      const value = params[0];
      if (!value || value.length > 512 || /[\p{Cc}\p{Cf}]/u.test(value))
        throw Error();
      return { type: "ping", value };
    }
    if (command === "PRIVMSG") {
      if (
        !prefix ||
        !/^[a-zA-Z0-9_]{1,25}![a-zA-Z0-9_]{1,25}@[a-zA-Z0-9_]{1,25}\.tmi\.twitch\.tv$/.test(
          prefix,
        )
      )
        return { type: "ignored" };
      if (!tags.id || !tags["user-id"] || !tags["room-id"])
        return { type: "ignored" };
      if (
        tags["first-msg"] !== undefined &&
        tags["first-msg"] !== "0" &&
        tags["first-msg"] !== "1"
      )
        throw Error();
      if (
        !params[0] ||
        !/^#[a-zA-Z0-9_]{1,25}$/.test(params[0]) ||
        params.length !== 2
      )
        throw Error();
      const receivingChannelId = identifier(tags["room-id"]);
      const messageId = tags.id;
      let sourceChannelId = tags["source-room-id"] || undefined;
      let sourceMessageId = tags["source-id"] || undefined;
      if ((sourceChannelId === undefined) !== (sourceMessageId === undefined))
        throw Error();
      if (sourceChannelId !== undefined) {
        identifier(sourceChannelId);
        if (sourceChannelId === receivingChannelId) {
          if (sourceMessageId !== messageId) throw Error();
          sourceChannelId = undefined;
          sourceMessageId = undefined;
        }
      }
      const rawText = params[1]!;
      const isAction = rawText.startsWith("\u0001ACTION ");
      const messageText = isAction
        ? rawText.slice(8, rawText.endsWith("\u0001") ? -1 : undefined)
        : rawText;
      for (const character of messageText)
        if ((character < " " && character !== "\t") || character === "\u007f")
          throw Error();
      const notice = Schema.decodeUnknownSync(TwitchIrcMetadataNoticeSchema)({
        kind: "chat",
        receivingChannelId,
        messageId,
        actorId: identifier(tags["user-id"]),
        ...(sourceChannelId ? { sourceChannelId, sourceMessageId } : {}),
        messageText,
        ...(tags["first-msg"] !== undefined
          ? { firstMessage: tags["first-msg"] === "1" }
          : {}),
        isAction,
      });
      return { type: "notice", notice: Object.freeze(notice) };
    }
    if (prefix !== "tmi.twitch.tv") return { type: "ignored" };
    if (command === "CAP") {
      if (params[1] !== "ACK" && params[1] !== "NAK")
        return { type: "ignored" };
      return {
        type: "cap",
        ack: params[1] === "ACK",
        capabilities: (params[2] ?? "").split(" ").filter(Boolean),
      };
    }
    if (command === "001")
      return { type: "authenticated", login: params[0] ?? "" };
    if (command === "GLOBALUSERSTATE")
      return tags["user-id"]
        ? { type: "identity", userId: identifier(tags["user-id"]) }
        : { type: "ignored" };
    if (command === "ROOMSTATE")
      return {
        type: "room",
        login: params[0]?.slice(1) ?? "",
        channelId: identifier(tags["room-id"]),
      };
    if (command === "RECONNECT") return { type: "reconnect" };
    if (command === "NOTICE") return { type: "server-notice" };
    if (command !== "USERNOTICE") return { type: "ignored" };
    const shared = tags["msg-id"] === "sharedchatnotice";
    const noticeType = shared ? tags["source-msg-id"] : tags["msg-id"];
    if (
      noticeType !== "viewermilestone" &&
      noticeType !== "subgift" &&
      noticeType !== "resub"
    )
      return { type: "ignored" };
    const receivingChannelId = identifier(tags["room-id"]);
    if (!params[0] || !/^#[a-zA-Z0-9_]{1,25}$/.test(params[0])) throw Error();
    const messageId = tags.id;
    if (!messageId) return { type: "ignored" };
    let sourceChannelId = tags["source-room-id"] || undefined;
    let sourceMessageId = tags["source-id"] || undefined;
    if ((sourceChannelId === undefined) !== (sourceMessageId === undefined))
      throw Error();
    if (sourceChannelId !== undefined) {
      identifier(sourceChannelId);
      if (sourceChannelId === receivingChannelId) {
        if (sourceMessageId !== messageId || shared) throw Error();
        sourceChannelId = undefined;
        sourceMessageId = undefined;
      } else if (!shared) throw Error();
    } else if (shared) return { type: "ignored" };
    const common = {
      receivingChannelId,
      messageId,
      ...(sourceChannelId ? { sourceChannelId, sourceMessageId } : {}),
      ...(tags["user-id"] ? { actorId: identifier(tags["user-id"]) } : {}),
    };
    let notice: TwitchIrcMetadataNotice;
    if (noticeType === "viewermilestone") {
      if (
        tags["msg-param-category"] !== "watch-streak" ||
        !tags["msg-param-id"] ||
        tags["msg-param-value"] === undefined
      )
        return { type: "ignored" };
      notice = Schema.decodeUnknownSync(TwitchIrcMetadataNoticeSchema)({
        ...common,
        kind: "watch-streak",
        watchStreakId: tags["msg-param-id"],
        watchStreak: quantity(tags["msg-param-value"]),
      });
    } else if (noticeType === "subgift") {
      if (
        tags["msg-param-months"] === undefined ||
        !tags["msg-param-recipient-id"] ||
        !tags["msg-param-sub-plan"]
      )
        return { type: "ignored" };
      notice = Schema.decodeUnknownSync(TwitchIrcMetadataNoticeSchema)({
        ...common,
        kind: "sub-gift",
        recipientId: identifier(tags["msg-param-recipient-id"]),
        tier: tags["msg-param-sub-plan"],
        recipientMonths: quantity(tags["msg-param-months"]),
      });
    } else {
      const plan = tags["msg-param-sub-plan"];
      if (
        !common.actorId ||
        tags["msg-param-cumulative-months"] === undefined ||
        !plan
      )
        return { type: "ignored" };
      const isPrime = plan === "Prime" || plan === "prime";
      notice = Schema.decodeUnknownSync(TwitchIrcMetadataNoticeSchema)({
        ...common,
        kind: "resub",
        actorId: common.actorId,
        tier: isPrime ? "1000" : plan,
        cumulativeMonths: quantity(tags["msg-param-cumulative-months"]),
        isPrime,
      });
    }
    return { type: "notice", notice: Object.freeze(notice) };
  } catch {
    throw new TwitchIrcNoticeProtocolError();
  }
}
