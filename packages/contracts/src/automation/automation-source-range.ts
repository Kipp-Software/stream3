import * as Schema from "effect/Schema";

export const AutomationSourceRangeSchema = Schema.Struct({
  alwaysRun: Schema.Boolean,
});
export type AutomationSourceRange = typeof AutomationSourceRangeSchema.Type;
export type SourceRangeRank = "exact" | "range" | "any";
type Bounds = {
  readonly min?: number | string;
  readonly max?: number | string;
};
// Structural input avoids coupling this rule to publication or recovery schemas.
type RangeTrigger = {
  readonly type: string;
  readonly source?: string;
  readonly event?: string;
  readonly viewerCountRange?: Bounds;
  readonly twitchViewerCount?: Bounds;
  readonly twitchCharity?: Bounds;
  readonly twitchCheerRaid?: Bounds;
  readonly twitchHypeTrain?: Bounds & { readonly event: string };
  readonly twitchNotification?: Bounds & {
    readonly kind: string;
    readonly milestone?: Bounds;
  };
};
export type SourceRangeDescriptor = {
  cohort: string;
  dimension: string;
  rank: SourceRangeRank;
};

/** Eligibility is independent of opt-in. Values are matched by the existing criteria. */
export function getSourceRangeDescriptor(
  trigger: RangeTrigger,
): SourceRangeDescriptor | undefined {
  if (trigger.type !== "event") return undefined;
  const { source, event } = trigger;
  let bounds: Bounds | undefined;
  let dimension: string;
  let maximumIsExact = true;
  if (source === "kick" && event === "stream3.kick.viewer_count.updated") {
    bounds = trigger.viewerCountRange;
    dimension = "viewer_count";
  } else if (source === "twitch") {
    switch (event) {
      case "stream3.twitch.viewer_count.updated":
        bounds = trigger.twitchViewerCount;
        dimension = "viewerCount";
        break;
      case "charity":
        bounds = trigger.twitchCharity;
        dimension = "charity.amount.value";
        break;
      case "cheer":
      case "raid":
        bounds = trigger.twitchCheerRaid;
        dimension = event === "cheer" ? "bits" : "viewers";
        break;
      case "hype_train_progress":
        if (trigger.twitchHypeTrain?.event !== "level-up") return undefined;
        bounds = trigger.twitchHypeTrain;
        dimension = "event_level";
        break;
      case "channel.chat.notification.modiversary":
      case "channel.chat.notification.shared_chat_modiversary":
      case "channel.chat.notification.watch_streak":
        bounds = trigger.twitchNotification;
        dimension = event.endsWith("watch_streak")
          ? "details.streak_count"
          : "details.months";
        break;
      case "channel.chat.notification.resub":
        bounds = trigger.twitchNotification;
        dimension = "details.cumulative_months";
        break;
      case "channel.chat.notification.community_sub_gift":
        bounds = trigger.twitchNotification;
        dimension = "details.total";
        break;
      case "channel.chat.notification.sub_gift":
        bounds = trigger.twitchNotification?.milestone;
        dimension = "details.cumulative_total";
        maximumIsExact = false;
        break;
      default:
        return undefined;
    }
  } else return undefined;
  const hasMin = bounds?.min !== undefined;
  const hasMax = bounds?.max !== undefined;
  const rank: SourceRangeRank =
    !hasMin && !hasMax
      ? "any"
      : !hasMin && hasMax && maximumIsExact
        ? "exact"
        : "range";
  return { cohort: `${source}:${event}:${dimension}`, dimension, rank };
}
