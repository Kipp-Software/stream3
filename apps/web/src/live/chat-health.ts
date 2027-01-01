import {
  liveCapabilities,
  platformNames,
  type AccountConnection,
} from "@stream3/contracts";

export function chatChannel(account: AccountConnection) {
  const canRead =
    account.provider === "twitch"
      ? account.scopes.includes("user:read:chat")
      : account.provider === "kick"
        ? account.scopes.includes("events:subscribe")
        : true;
  const state = canRead ? account.events : "permissions";
  const readOnly = !liveCapabilities(account).send;
  const issue =
    state === "permissions" ||
    state === "offline" ||
    state === "degraded" ||
    readOnly;
  const label = {
    permissions: "Check chat permissions",
    connecting: "Connecting",
    degraded: "Delivery interrupted",
    offline: "Chat offline",
    waiting: "Waiting for live chat",
    listening: readOnly ? "Listening · read only" : "Listening",
  }[state];
  return { account, state, issue, label, readOnly };
}

export function chatSummary(
  channels: ReturnType<typeof chatChannel>[],
  externalCount: number,
  connected: boolean,
) {
  if (!connected) return { label: "Reconnecting", tone: "muted" } as const;
  const issues = channels.filter((channel) => channel.issue).length;
  if (issues)
    return {
      label: issues === 1 ? "1 issue" : `${issues} issues`,
      tone: "warning",
    } as const;
  const waiting = channels.filter(({ state }) => state === "waiting").length;
  if (waiting)
    return {
      label:
        channels.length === 1 && !externalCount
          ? "Waiting for live"
          : `${waiting} waiting`,
      tone: "muted",
    } as const;
  if (channels.some(({ state }) => state === "connecting"))
    return { label: "Connecting", tone: "muted" } as const;
  const total = channels.length + externalCount;
  return {
    label: externalCount
      ? total === 1
        ? "1 source"
        : `${total} sources`
      : channels.length === 1
        ? platformNames[channels[0]!.account.provider]
        : `${total} channels`,
    tone: "ready",
  } as const;
}

export function emptyChatState(
  channels: ReturnType<typeof chatChannel>[],
  includesExternal: boolean,
  connected: boolean,
): { description: string; attention?: AccountConnection } {
  if (!connected) return { description: "Reconnecting to chat…" };
  const listening = channels.filter(({ state }) => state === "listening");
  if (listening.length) {
    const names = new Intl.ListFormat("en", { type: "conjunction" }).format(
      listening.map(({ account }) => platformNames[account.provider]),
    );
    return { description: `Listening to ${names}.` };
  }
  if (includesExternal)
    return { description: "Waiting for the first message from your source." };
  if (channels.length === 1 && channels[0]?.state === "waiting")
    return { description: "YouTube chat opens when your broadcast is live." };
  const attention = channels.find(({ issue }) => issue)?.account;
  if (attention)
    return {
      attention,
      description: "Check your channel and chat permissions.",
    };
  return { description: "Connecting to chat…" };
}
