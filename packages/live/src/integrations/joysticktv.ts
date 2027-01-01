import {
  type AutomationInput,
  type AutomationRuntimeFields,
  type ConnectorOperation,
  connectorEvents,
  viewerUserId,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { RequestError, OperationError } from "@stream3/workflows/errors";
import {
  count,
  flag,
  id,
  invalid,
  list,
  object,
  text,
} from "./connector-values.ts";

type Joystick = Extract<ConnectorOperation, { type: `joystick-${string}` }>;
export type TipCounter = Extract<
  Joystick,
  { itemKey: string } | { type: "joystick-viewer-reset" }
>;
export function isTipCounter(op: ConnectorOperation): op is TipCounter {
  return (
    op.type === "joystick-viewer-reset" ||
    ("itemKey" in op && "channelId" in op)
  );
}
type RemoteJoystick = Exclude<Joystick, TipCounter>;
export function isJoystick(op: ConnectorOperation): op is RemoteJoystick {
  return op.type.startsWith("joystick-") && !isTipCounter(op);
}
export const gateway = JSON.stringify({
  channel: "GatewayChannel",
  event_version: "v2",
});

export function joystickEvent(
  value: unknown,
  accountId: string,
): AutomationInput | undefined {
  const message = object(value);
  if (message.v !== 2 || message.channel_id !== accountId) return;
  const event = message.type === "chat_message" ? "new_message" : message.type;
  if (
    typeof event !== "string" ||
    event.includes(".") ||
    event === "tip_menu_item_tipped" ||
    !Object.hasOwn(connectorEvents, "joysticktv:" + event)
  )
    return;
  const data = object(message.data);
  if (event === "new_message" && data.visibility !== "public") return;
  const eventId = id(message.id);
  const fields: Record<string, string | number | boolean> = {
    account_id: accountId,
    event_id: eventId,
    occurred_at: text(message.occurred_at),
  };
  const number = (key: string, value: unknown) => {
    if (value != null)
      fields[key] = count(
        typeof value === "string" && /^\d+$/.test(value)
          ? Number(value)
          : value,
      );
  };
  const scalar = (key: string, value: unknown) => {
    if (value != null && value !== "") fields[key] = id(value);
  };
  if (
    [
      "viewer_count_updated",
      "follower_count_updated",
      "subscriber_count_updated",
    ].includes(event)
  ) {
    number("count", data["number_of_" + event.split("_")[0] + "s"]);
  } else if (event.startsWith("subathon_")) {
    scalar("expires_at", data.expires_at);
  } else if (event !== "stream_started" && event !== "stream_ending") {
    const author = data.author ? object(data.author) : data;
    scalar("username", author.username ?? data.who);
    // Neither the envelope ID nor a display name identifies this viewer.
    // Conflicting author and event IDs have ambiguous ownership.
    const identity = (actor: unknown) =>
      typeof actor === "number" && Number.isSafeInteger(actor)
        ? String(actor)
        : typeof actor === "string"
          ? actor
          : undefined;
    const viewerId = identity(author.user_id ?? data.user_id);
    if (
      Schema.is(viewerUserId)(viewerId) &&
      (data.user_id == null || identity(data.user_id) === viewerId)
    )
      fields.viewer_id = viewerId;
    fields.has_viewer_id = fields.viewer_id !== undefined;
    if (author.badges) {
      const badges = object(author.badges);
      for (const key of [
        "mod",
        "subscriber",
        "streamer",
        "bot",
        "host",
        "staff",
      ]) {
        if (typeof badges[key] === "boolean")
          fields[key === "mod" ? "is_moderator" : "is_" + key] = badges[key];
      }
    }
    if (event === "new_message") {
      fields.message = text(data.text, 10000);
      scalar("nickname", author.nickname);
      if (typeof data.highlight === "boolean")
        fields.highlight = data.highlight;
    } else if (event === "tipped") {
      number("amount", data.how_much ?? data.amount);
      number("total_tipped", data.total_tipped);
      const item = data.tip_menu_item;
      const detail =
        item && typeof item === "object" ? object(item) : undefined;
      scalar("menu_id", data.tip_menu_id ?? detail?.tip_menu_id);
      scalar("item_id", data.tip_menu_item_id ?? detail?.id);
      scalar(
        "item_title",
        typeof item === "string"
          ? item
          : (detail?.title ?? data.tip_menu_item_title),
      );
      fields.item_identity = fields.item_id
        ? "id"
        : fields.item_title
          ? "title"
          : "unknown";
      number("item_amount", detail?.amount);
      number("item_cooldown", detail?.cooldown);
      number("item_position", detail?.position);
      for (const key of ["active", "single_use"]) {
        const value = detail?.[key];
        if (typeof value === "boolean") fields["item_" + key] = value;
      }
    } else if (
      event === "resubscribed" ||
      event === "gifted_subscriptions" ||
      event === "subscribed"
    ) {
      number("months", data.months);
      number("count", data.count ?? data.quantity);
      scalar("tier", data.tier);
    } else if (
      event === "tip_goal_increased" ||
      event === "tip_goal_met" ||
      event === "milestone_completed"
    ) {
      number("current", data.current);
      number("amount", data.amount);
      scalar("title", data.title);
      scalar("goal_id", data.tip_goal_id);
      scalar("milestone_id", data.milestone_id);
    } else if (event === "wheel_spin_claimed") {
      scalar("wheel_id", data.tip_wheel_id);
      scalar("prize", data.prize);
    }
  }
  return {
    id: JSON.stringify(["joysticktv", accountId, eventId]),
    source: "joysticktv",
    type: "event",
    event,
    userId: typeof fields.viewer_id === "string" ? fields.viewer_id : "",
    fields,
  };
}
function segment(value: string) {
  if (!value.trim() || value === "." || value === ".." || /[/%\\]/.test(value))
    throw new RequestError("Enter a valid JoystickTV resource ID or username.");
  return encodeURIComponent(value);
}
export async function responseData(response: Response) {
  if (!response.body) return {};
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.byteLength) > 512 * 1024) invalid();
      chunks.push(value);
    }
    return size ? object(JSON.parse(Buffer.concat(chunks).toString())) : {};
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function joystickOperation(
  op: RemoteJoystick,
  accountId: string,
  token: string,
  signal: AbortSignal,
  request: typeof fetch,
  unmute?: (username: string, signal: AbortSignal) => Promise<void>,
): Promise<AutomationRuntimeFields> {
  if (op.channelId !== accountId)
    throw new RequestError(
      "JoystickTV channel changed. Check the selected channel.",
      409,
    );
  const send = async (
    path: string,
    method = "GET",
    body?: Record<string, unknown>,
  ) => {
    if (signal.aborted)
      throw new RequestError("JoystickTV connection changed.", 409);
    try {
      const response = await request("https://api.joystick.tv/api/v1/" + path, {
        method,
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        redirect: "error",
        signal,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        if (response.status === 401)
          throw new RequestError("Refresh the JoystickTV access token.", 401);
        if (response.status === 403)
          throw new RequestError(
            "Grant the JoystickTV scope required by this operation.",
            403,
          );
        if (response.status >= 500 || response.status === 408) invalid();
        throw new RequestError(
          "JoystickTV rejected the request (" + response.status + ").",
          response.status,
        );
      }
      return await responseData(response);
    } catch (error) {
      if (error instanceof RequestError && error.status < 500) throw error;
      if (method !== "GET")
        throw new OperationError(
          "unknown",
          "JoystickTV did not confirm the change. Check the channel before retrying.",
        );
      throw new RequestError("Could not read the JoystickTV response.", 502);
    }
  };
  const update = async (
    path: string,
    method: string,
    body?: Record<string, unknown>,
  ) => {
    const result = await send(path, method, body);
    if (result.sent === false || result.success === false)
      throw new OperationError("failure", "JoystickTV declined this change.");
    if (
      (op.type === "joystick-chat" || op.type === "joystick-whisper") &&
      result.sent !== true
    )
      throw new OperationError(
        "unknown",
        "JoystickTV did not confirm delivery.",
      );
    return { acknowledged: true };
  };
  switch (op.type) {
    case "joystick-identity":
    case "joystick-stream": {
      const identity = op.type === "joystick-identity";
      const row = await send(identity ? "me/identity" : "me/stream");
      if (row.channel_id !== accountId)
        throw new RequestError(
          "JoystickTV token belongs to another channel.",
          401,
        );
      const live = flag(row.live);
      return identity
        ? {
            channelId: accountId,
            live,
            username: id(row.username),
            ...(row.nickname ? { nickname: id(row.nickname) } : {}),
            ...(row.photo_url ? { photoUrl: text(row.photo_url, 2000) } : {}),
          }
        : {
            channelId: accountId,
            live,
            title: text(row.stream_title ?? "", 2000),
            viewers: count(row.view_count),
          };
    }
    case "joystick-title":
      return update("me/stream", "PUT", { stream_title: op.title });
    case "joystick-chat":
      return update("chat/messages", "POST", { text: op.text });
    case "joystick-whisper":
      return update("chat/whispers", "POST", {
        text: op.text,
        username: op.username,
      });
    case "joystick-delete":
      return update("chat/messages/" + segment(op.messageId), "DELETE");
    case "joystick-mute":
    case "joystick-ban":
      return update(
        "chat/messages/" +
          segment(op.messageId) +
          (op.type === "joystick-mute" ? "/mute" : "/ban"),
        "POST",
      );
    case "joystick-unmute":
      if (!unmute)
        throw new RequestError(
          "Connect the JoystickTV gateway to unmute viewers.",
          409,
        );
      await unmute(op.username, signal);
      return { submitted: true, confirmed: false };
    case "joystick-unban":
      return update("chat/users/" + segment(op.username) + "/ban", "DELETE");
    case "joystick-moderator":
      return op.active
        ? update("moderators", "POST", { username: op.username })
        : update("moderators/" + segment(op.username), "DELETE");
    case "joystick-word":
      return update("banned-words", op.active ? "POST" : "DELETE", {
        word: op.word,
      });
    case "joystick-words": {
      const words = list((await send("banned-words")).banned_words);
      return {
        names: words.slice((op.page - 1) * 20, op.page * 20).map(id),
        nextPage: op.page * 20 < words.length ? op.page + 1 : null,
      };
    }
    case "joystick-users": {
      const result = await send(op.list + "?page=" + op.page + "&per_page=20");
      const names = list(result.items).map((value) =>
        id(object(value).username),
      );
      if (names.length > 20) invalid();
      return {
        names,
        nextPage:
          op.page < count(object(result.pagination).total_pages)
            ? op.page + 1
            : null,
      };
    }
    case "joystick-menu":
    case "joystick-goal": {
      const menu = op.type === "joystick-menu";
      const key = menu ? op.menuId : op.goalId;
      const row = await send(
        (menu ? "tip-menus/" : "tip-goals/") + segment(key),
      );
      if (id(row.id) !== key) invalid();
      const all = list(menu ? row.items : row.milestones);
      const items = all.slice((op.page - 1) * 20, op.page * 20).map((value) => {
        const item = object(value);
        return {
          id: id(item.id),
          title: text(item.title),
          amount: count(item.amount),
          ...(item.active == null ? {} : { active: flag(item.active) }),
          ...(item.cooldown == null ? {} : { cooldown: count(item.cooldown) }),
          ...(item.position == null ? {} : { position: count(item.position) }),
          ...(item.single_use == null
            ? {}
            : { singleUse: flag(item.single_use) }),
        };
      });
      return {
        id: key,
        title: text(row.title),
        active: flag(row.active),
        ...(!menu && row.amount != null ? { amount: count(row.amount) } : {}),
        ...(!menu && row.current != null
          ? { current: count(row.current) }
          : {}),
        ...(menu && row.subscriber_only != null
          ? { subscriberOnly: flag(row.subscriber_only) }
          : {}),
        items,
        total: all.length,
      };
    }
    case "joystick-menu-state":
      return update("tip-menus/" + segment(op.menuId), "PUT", {
        active: op.active,
      });
    case "joystick-goal-state":
      return update("tip-goals/" + segment(op.goalId), "PUT", {
        active: op.active,
      });
    case "joystick-goal-amount":
      return update("tip-goals/" + segment(op.goalId), "PUT", {
        amount: op.amount,
      });
    case "joystick-goal-reset":
      return update("tip-goals/" + segment(op.goalId) + "/reset", "POST");
    case "joystick-item-state":
    case "joystick-item-amount":
      return update(
        "tip-menus/" + segment(op.menuId) + "/items/" + segment(op.itemId),
        "PUT",
        op.type === "joystick-item-state"
          ? { active: op.active }
          : { amount: op.amount },
      );
    case "joystick-milestone":
      return update(
        "tip-goals/" +
          segment(op.goalId) +
          "/milestones/" +
          segment(op.milestoneId),
        "PUT",
        { amount: op.amount },
      );
  }
}
