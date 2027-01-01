import {
  type AlertFilter,
  alertEventLabel,
  matchesAlert,
  type Activity,
  type Snapshot,
} from "@stream3/contracts";

// An unavailable inventory is distinct from an empty scene. Never prompt to
// create a first source while the engine is still restoring existing inputs.
export function sourceInventoryCount(obs: Snapshot["obs"]) {
  return obs.connected && !obs.error ? obs.sourceCount : undefined;
}

/** One event label with its useful fields; viewer messages are rendered separately. */
export function activitySummary(event: Activity): string[] {
  if (event.type === "threshold") return [event.detail];
  const tier =
    event.platform === "twitch" && event.tier !== undefined
      ? `Tier ${event.tier} `
      : "";
  const months =
    event.months !== undefined
      ? `${event.months} ${event.months === 1 ? "month" : "months"}`
      : "";
  if (event.platform === "kick") {
    switch (event.type) {
      case "follow":
        return ["Followed"];
      case "subscription":
        return ["New sub"];
      case "resub":
        return [months ? `Resub for ${months}` : "Resub"];
      case "gift":
        return [
          `Gifted ${event.quantity !== undefined ? `${event.quantity} ` : ""}${event.quantity === 1 ? "sub" : "subs"}`,
        ];
      case "kicks":
        return [giftSummary(event, "kick")];
    }
  }
  if (event.platform === "youtube") {
    const level = event.level?.trim();
    const membershipLevel =
      level && level.toLowerCase() !== "member" ? level : undefined;
    const withLevel = (summary: string) =>
      membershipLevel ? `${summary} (${membershipLevel})` : summary;
    switch (event.type) {
      case "subscription":
        return [withLevel("New member")];
      case "resub":
        return [
          withLevel(months ? `Member for ${months}` : "Member milestone"),
        ];
      case "upgrade":
        return [
          membershipLevel
            ? `Upgraded to ${membershipLevel}`
            : "Upgraded membership",
        ];
      case "gift":
        return [
          withLevel(
            `Gifted ${event.quantity !== undefined ? `${event.quantity} ` : ""}${event.quantity === 1 ? "membership" : "memberships"}`,
          ),
        ];
      case "gift_received":
        return [withLevel("Received a gifted membership")];
      case "super_chat":
      case "super_sticker": {
        const amount =
          event.amount !== undefined
            ? `${event.currency ? `${event.currency} ` : ""}${event.amount} `
            : "";
        return [
          `${amount}${event.type === "super_chat" ? "Super Chat" : "Super Sticker"}`,
        ];
      }
      case "jewels":
        return [giftSummary(event, "jewel")];
    }
  }
  if (event.platform === "twitch") {
    switch (event.type) {
      case "subscription":
        return [`${tier}sub`];
      case "resub":
        return [`${tier}resub${months ? ` for ${months}` : ""}`];
      case "gift": {
        const count =
          event.quantity !== undefined
            ? `${event.quantity}${tier ? " ×" : ""} `
            : "";
        return [
          `Gifted ${count}${tier}${event.quantity === 1 ? "sub" : "subs"}`,
        ];
      }
      case "cheer":
        return [
          event.quantity !== undefined
            ? `Cheered ${event.quantity} ${event.quantity === 1 ? "bit" : "bits"}`
            : "Cheered",
        ];
    }
  }
  const label =
    event.type === "system" ||
    event.type === "custom" ||
    ((!event.platform || event.platform === "custom") && !event.test)
      ? event.detail
      : alertEventLabel(event.type, event.platform);
  const parts = [label];
  if (tier) parts.push(tier.trim());
  if (event.level) parts.push(event.level);
  if (months) parts.push(months);
  if (event.amount !== undefined)
    parts.push(`${event.currency ? `${event.currency} ` : ""}${event.amount}`);
  if (event.quantity !== undefined && event.quantity > 1)
    parts.push(`${event.quantity}${event.unit ? ` ${event.unit}` : ""}`);
  return parts;
}

function giftSummary(event: Activity, unit: "kick" | "jewel"): string {
  const name = event.level?.trim();
  const amount =
    event.quantity !== undefined
      ? `${event.quantity} ${unit}${event.quantity === 1 ? "" : "s"}`
      : "";
  return name
    ? `Sent ${name}${amount ? ` for ${amount}` : ""}`
    : amount
      ? `Sent ${amount}`
      : "Sent a gift";
}

/** Use the actual published filters, including a republished older version. */
export function publishedAlertFilters(
  snapshot: Snapshot,
): Array<AlertFilter & { layerId?: string; layerName?: string }> {
  return snapshot.overlays.flatMap((summary) => summary.publishedAlerts);
}

export function publishedAlertMatches(
  snapshot: Pick<Snapshot, "overlays">,
  event: Activity,
) {
  return snapshot.overlays.flatMap((summary) => {
    if (event.targetOverlayId && event.targetOverlayId !== summary.id)
      return [];
    const filters = summary.publishedAlerts;
    return filters
      .filter(
        (filter) =>
          (!event.targetLayerId || filter.layerId === event.targetLayerId) &&
          matchesAlert(event, filter),
      )
      .map((filter) => ({
        overlayId: summary.id,
        overlayName: summary.name,
        layerId: filter.layerId,
        layerName: filter.layerName ?? "Alert",
        filter,
      }));
  });
}
