import { Status } from "../ui/Status";
import { Spinner } from "../ui/Spinner";
import {
  destinationReadiness,
  type AccountConnection,
  type DestinationStatus,
  type MultistreamState,
} from "@stream3/contracts";

export function ConnectingLabel({
  reconnecting = false,
}: {
  reconnecting?: boolean;
}) {
  return (
    <Status aria-label={reconnecting ? "Reconnecting" : "Connecting"}>
      <Spinner size={12} />
      {reconnecting ? "Reconnecting" : "Connecting"}
    </Status>
  );
}

export const destinationLabels = {
  idle: "Off",
  connecting: "Connecting",
  sending: "Sending",
  reconnecting: "Reconnecting",
  failed: "Failed",
} satisfies Record<DestinationStatus["state"], string>;

/** During a session, per-destination commands can change the route set without
 * changing the saved selection for the next broadcast. */
export function destinationSummary(
  state: MultistreamState,
  accounts: readonly AccountConnection[],
) {
  const { session, config, destinations } = state;
  switch (session.state) {
    case "observed":
      return { targets: [], label: "Stream active" };
    case "failed":
      return {
        targets: [],
        label: "Broadcast interrupted",
        issue: session.message,
      };
    case "stopping":
      return { targets: [], label: "Ending…" };
    case "starting":
    case "idle": {
      const targets = config.destinations.filter((item) => item.enabled);
      if (session.state === "starting")
        return { targets, label: "Connecting…" };
      for (const item of targets) {
        const problem = destinationReadiness(item, accounts);
        if (problem) {
          return {
            targets,
            label: `${targets.length} selected`,
            issue: `${item.name} · ${problem}`,
          };
        }
      }
      return {
        targets,
        label: targets.length ? `${targets.length} selected` : "None selected",
      };
    }
    case "active": {
      const targets = config.destinations.filter(
        (item) => (destinations[item.id]?.state ?? "idle") !== "idle",
      );
      const sending = targets.filter(
        (item) => destinations[item.id]?.state === "sending",
      ).length;
      const failed = targets.find(
        (item) => destinations[item.id]?.state === "failed",
      );
      const retrying = targets.find(
        (item) => destinations[item.id]?.state === "reconnecting",
      );
      return {
        targets,
        label: targets.length
          ? `${sending}/${targets.length} sending`
          : "No destinations sending",
        issue: failed
          ? `${failed.name} failed`
          : retrying
            ? `${retrying.name} reconnecting`
            : undefined,
      };
    }
  }
}

export function BroadcastStatusLabel({ label }: { label: string }) {
  return label === "Connecting" || label === "Reconnecting" ? (
    <ConnectingLabel reconnecting={label === "Reconnecting"} />
  ) : (
    <>{label}</>
  );
}

/** Local delivery wins over delayed provider polling, but only for this account. */
export function accountBroadcastLabel(
  account: AccountConnection,
  broadcast: MultistreamState | undefined,
  providerLive: unknown,
): string {
  if (broadcast && broadcast.session.state !== "observed") {
    const destinations = broadcast.config.destinations.filter(
      (item) =>
        item.kind === "account" &&
        item.provider === account.provider &&
        item.accountId === account.accountId,
    );
    const states = destinations.map(
      (item) => broadcast.destinations[item.id]?.state ?? "idle",
    );
    const locallyStopped = destinations.some(
      (item) => broadcast.destinations[item.id]?.state === "idle",
    );
    if (broadcast.session.state === "idle" && locallyStopped)
      return providerLive === false ? "Offline" : "Off";
    const participating =
      locallyStopped ||
      states.some((state) => state !== "idle") ||
      (broadcast.session.state === "starting" &&
        destinations.some((item) => item.enabled));
    if (participating) {
      if (broadcast.session.state === "stopping") return "Ending";
      if (broadcast.session.state === "failed") return "Failed";
      for (const state of [
        "sending",
        "reconnecting",
        "connecting",
        "failed",
      ] as const)
        if (states.includes(state))
          return state === "sending" && providerLive === true
            ? "Live"
            : destinationLabels[state];
      return locallyStopped ? "Off" : "Connecting";
    }
  }
  return providerLive === true
    ? "Live"
    : providerLive === false
      ? "Offline"
      : "—";
}
