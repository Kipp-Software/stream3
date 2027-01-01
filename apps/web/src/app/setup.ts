import {
  canBroadcast,
  destinationReadiness,
  liveCapabilities,
  platformNames,
  type AccountConnection,
  type AccountProvider,
  type Snapshot,
} from "@stream3/contracts";
import { sourceInventoryCount } from "../live/model";

export const providers = Object.keys(platformNames) as AccountProvider[];
export type SetupState = Pick<
  Snapshot,
  "obs" | "accounts" | "twitchBot" | "youtubeBot" | "kickBot" | "multistream"
>;

export function setupStorageKey(hostId: string) {
  return `stream3-setup:${hostId}`;
}

export function shouldGuideSetup(storageKey: string, completed: number) {
  const preference = localStorage.getItem(storageKey);
  return preference === "show" || (preference !== "done" && completed < 2);
}

export function setupState(state: SetupState) {
  const accounts = state.accounts ?? [];
  const bots = {
    twitch: state.twitchBot,
    youtube: state.youtubeBot,
    kick: state.kickBot,
  };
  const channels = accounts.filter(canBroadcast);
  const connectedBots = channels.flatMap(({ provider }) => {
    const bot = bots[provider];
    return bot?.status === "connected" &&
      bot.accountId &&
      liveCapabilities(bot).send
      ? [bot]
      : [];
  });
  const sourceCount = sourceInventoryCount(state.obs) ?? 0;
  const destinations =
    state.multistream?.config.destinations.filter((d) => d.enabled) ?? [];
  const issues = destinations.flatMap((destination) => {
    const issue = destinationReadiness(destination, accounts);
    return issue ? [destination.name + " · " + issue] : [];
  });
  const destinationComplete = destinations.length > 0 && !issues.length;
  const completed = Number(sourceCount > 0) + Number(destinationComplete);
  return {
    channels,
    connectedBots,
    bots,
    sourceCount,
    destinations,
    destinationComplete,
    completed,
    destinationIssue: issues[0],
  };
}

export function accountStatus(
  account: AccountConnection | undefined,
  role: "channel" | "bot",
) {
  if (!account) return "Unavailable";
  switch (account.status) {
    case "connected":
      if (!account.accountId) return "Reconnect";
      if (
        role === "channel"
          ? !canBroadcast(account)
          : !liveCapabilities(account).send
      )
        return "Update permissions";
      return account.displayName || "Connected";
    case "authorizing":
      return "Finish sign-in";
    case "reconnecting":
      return "Reconnecting";
    case "auth-required":
      return "Reconnect";
    case "error":
      return "Needs attention";
    case "disconnected":
      return account.configured ? "Not connected" : "Setup needed";
  }
}
