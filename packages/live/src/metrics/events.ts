import { projectYoutubeGiftActivity } from "@stream3/providers/youtube-gift-events";
import { projectYoutubeMembershipActivity } from "@stream3/providers/youtube-membership-events";
import { projectYoutubeSupportActivity } from "@stream3/providers/youtube-support-events";
import { projectKickFollow } from "@stream3/providers/kick-follow";
import { projectKickStream } from "@stream3/providers/kick-stream";
import { projectKickReward } from "@stream3/providers/kick-rewards";
import {
  isTwitchCheerRaidType,
  projectTwitchCheerRaid,
} from "@stream3/providers/twitch-cheer-raid-events";
import {
  isTwitchChannelLifecycleType,
  projectTwitchChannelLifecycle,
} from "@stream3/providers/twitch-channel-lifecycle-events";
import { projectTwitchHypeTrain } from "@stream3/providers/twitch-hype-train-events";
import { projectTwitchCharityDonation } from "@stream3/providers/twitch-charity-donation";
import {
  isTwitchBitsUseType,
  projectTwitchBitsUse,
} from "@stream3/providers/twitch-powerup-events";
import {
  projectTwitchAutomaticReward,
  projectTwitchCustomPowerUp,
} from "@stream3/providers/twitch-automatic-powerup-events";
import { projectTwitchCustomReward } from "@stream3/providers/twitch-reward-events";
import { projectTwitchPrediction } from "@stream3/providers/twitch-predictions";
import { projectTwitchPoll } from "@stream3/providers/twitch-polls";
import * as Schema from "effect/Schema";
import { projectKickMetadata } from "@stream3/providers/kick-metadata";
import { projectKickKicks } from "@stream3/providers/kick-kicks";
import { projectKickSubscription } from "@stream3/providers/kick-subscriptions";
import { projectKickGifts } from "@stream3/providers/kick-gifts";
import {
  normalizeCustomActivity,
  type SourceConfig,
  type Activity,
  type SourceKind,
  type PlatformEvent,
} from "@stream3/contracts";
import type { MetricBatch } from "./repository.ts";

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown) =>
  typeof value === "string" ? value.slice(0, 2000) : "";
const providerId = (value: unknown): string | undefined => {
  if (typeof value === "string" && value.length > 0 && value.length <= 512)
    return value;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0)
    return String(value);
  return undefined;
};
const identity = (
  provider: "twitch" | "youtube" | "kick",
  value: unknown,
  anonymous = false,
): Activity["actor"] => {
  const userId = anonymous ? undefined : providerId(value);
  return userId ? { provider, userId } : null;
};
const number = (value: unknown): number | undefined => {
  if (value === undefined || value === null) return undefined;
  const result =
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof result !== "number" || !Number.isSafeInteger(result) || result < 0)
    throw new Error("Event quantities must be nonnegative whole numbers");
  return result;
};
const quantity = (value: unknown) => {
  const result = number(value);
  if (!result) throw new Error("Event requires a positive quantity");
  return result;
};
const tier = (value: unknown): Activity["tier"] => {
  if (value === undefined || value === null) return undefined;
  if (value === "1000") return 1;
  if (value === "2000") return 2;
  if (value === "3000") return 3;
  throw new Error("Unknown Twitch subscription tier");
};
const CustomAlertSchema = Schema.Struct({
  name: Schema.String,
  detail: Schema.optional(Schema.String),
  quantity: Schema.optional(Schema.Number),
  unit: Schema.optional(Schema.String),
  amount: Schema.optional(Schema.Number),
  currency: Schema.optional(Schema.String),
  message: Schema.optional(Schema.String),
});

/** Provider bodies, not transport envelopes. Unknown types still enter the raw journal. */
export function normalizeEvent(
  event: PlatformEvent,
  platform: SourceKind,
  source?: SourceConfig,
  customProjection?: Partial<Activity>,
): Activity | undefined {
  if (platform === "twitch" && isTwitchBitsUseType(event.type)) {
    const result = normalizeTwitchBitsUseEvent(event);
    return result.kind === "selected" ? result.activity : undefined;
  }
  const p = object(event.payload);
  let data: Partial<Activity> | undefined;
  if (platform === "twitch") {
    const actor = {
      actor: identity("twitch", p.user_id, p.is_anonymous === true),
      name:
        p.is_anonymous === true
          ? "Anonymous"
          : text(p.user_name) || text(p.user_login) || "Unknown",
      anonymous: p.is_anonymous === true,
    };
    switch (event.type) {
      case "channel.hype_train.begin":
      case "channel.hype_train.progress":
      case "channel.hype_train.end":
        data = projectTwitchHypeTrain(event.type, event.payload);
        break;
      case "channel.poll.begin":
      case "channel.poll.progress":
      case "channel.poll.end":
        data = projectTwitchPoll(event.type, event.payload, event.observedAt);
        break;
      case "channel.prediction.begin":
      case "channel.prediction.progress":
      case "channel.prediction.lock":
      case "channel.prediction.end":
        data = projectTwitchPrediction(
          event.type,
          event.payload,
          event.observedAt,
        );
        break;
      case "channel.charity_campaign.donate":
        data = projectTwitchCharityDonation(event.payload, event.observedAt);
        break;
      case "channel.custom_power_up_redemption.add":
        data = projectTwitchCustomPowerUp(event.payload, event.observedAt);
        break;
      case "channel.shoutout.receive":
      case "stream.online":
      case "stream.offline":
      case "channel.update":
      case "channel.follow":
        data = projectTwitchChannelLifecycle(
          event.type,
          event.payload,
          event.observedAt,
        );
        break;
      case "channel.subscribe":
        data = {
          ...actor,
          type: p.is_gift === true ? "gift_received" : "subscription",
          tier: tier(p.tier),
          quantity: 1,
          unit: "subscriptions",
        };
        break;
      case "channel.subscription.gift":
        data = {
          ...actor,
          type: "gift",
          tier: tier(p.tier),
          quantity: quantity(p.total),
          unit: "subscriptions",
          cumulativeGifts: number(p.cumulative_total),
        };
        break;
      case "channel.subscription.message":
        data = {
          ...actor,
          type: "resub",
          tier: tier(p.tier),
          months: number(p.cumulative_months),
          streakMonths: number(p.streak_months),
          message: text(object(p.message).text),
        };
        break;
      case "channel.cheer":
      case "channel.raid":
        data = projectTwitchCheerRaid(event.type, event.payload);
        break;
      case "channel.channel_points_custom_reward_redemption.add":
      case "channel.channel_points_custom_reward_redemption.update":
        data = projectTwitchCustomReward(
          event.type,
          event.payload,
          event.observedAt,
        );
        break;
      case "channel.channel_points_automatic_reward_redemption.add":
        data = projectTwitchAutomaticReward(event.payload, event.observedAt);
        break;
    }
  } else if (platform === "youtube") {
    const snippet = object(p.snippet);
    if (snippet.type !== undefined && snippet.type !== event.type)
      throw new Error("YouTube message type does not match the event type");
    switch (event.type) {
      case "newSponsorEvent":
      case "memberMilestoneChatEvent":
      case "membershipGiftingEvent":
      case "giftMembershipReceivedEvent":
        data = projectYoutubeMembershipActivity(event.type, event.payload);
        break;
      case "superChatEvent":
      case "superStickerEvent":
        data = projectYoutubeSupportActivity(event.type, event.payload);
        break;
      case "giftEvent":
        data = projectYoutubeGiftActivity(event.payload);
        break;
    }
  } else if (platform === "kick") {
    switch (event.type) {
      case "channel.reward.redemption.updated":
        data = projectKickReward(event.payload);
        break;
      case "livestream.status.updated":
        data = projectKickStream(event.payload);
        break;
      case "livestream.metadata.updated": {
        const metadata = projectKickMetadata(event.payload);
        data = {
          type: "channel_update",
          name: metadata.broadcasterName,
          fields: metadata.fields,
        };
        break;
      }
      case "channel.followed":
        data = projectKickFollow(event.payload);
        break;
      case "channel.subscription.new":
      case "channel.subscription.renewal": {
        const subscription = projectKickSubscription(event.payload);
        data = {
          actor: { provider: "kick", userId: subscription.subscriber.userId },
          name: subscription.subscriber.userName,
          type:
            event.type === "channel.subscription.new"
              ? "subscription"
              : "resub",
          ...(event.type === "channel.subscription.new"
            ? { quantity: 1, unit: "subscriptions" }
            : {}),
          fields: subscription.fields,
        };
        break;
      }
      case "channel.subscription.gifts": {
        const gift = projectKickGifts(event.payload);
        data = {
          actor: gift.gifter
            ? { provider: "kick", userId: gift.gifter.userId }
            : null,
          name: gift.gifter?.userName ?? "Anonymous",
          anonymous: gift.fields.anonymous,
          type: "gift",
          quantity: gift.quantity,
          unit: "subscriptions",
          fields: gift.fields,
          structuredFields: { recipients: gift.recipients },
        };
        break;
      }
      case "kicks.gifted": {
        const gift = projectKickKicks(event.payload);
        data = {
          actor: { provider: "kick", userId: gift.sender.userId },
          name: gift.sender.userName,
          type: "kicks",
          quantity: gift.quantity,
          unit: "kicks",
          level: gift.level,
          message: gift.message,
          fields: gift.fields,
          structuredFields: gift.structuredFields,
        };
        break;
      }
    }
  } else if (
    source?.eventDefinitions?.some(
      (definition) => definition.type === event.type,
    )
  ) {
    data =
      customProjection ??
      normalizeCustomActivity(source, event.type, event.payload);
  } else if (
    [
      "follow",
      "subscription",
      "resub",
      "gift",
      "gift_received",
      "tip",
      "raid",
      "reward",
    ].includes(event.type)
  ) {
    const d = Schema.decodeUnknownSync(CustomAlertSchema)(event.payload);
    if (
      d.amount !== undefined &&
      (!Number.isFinite(d.amount) ||
        d.amount <= 0 ||
        !/^[A-Z]{3}$/.test(d.currency ?? ""))
    )
      throw new Error(
        "Custom money alerts require a positive amount and ISO currency",
      );
    if (d.currency !== undefined && d.amount === undefined)
      throw new Error("Currency requires an amount");
    data = {
      ...d,
      // An adapter can remove private text and still mark the whole payment
      // private. Retain that decision for actions choosing whether to display it.
      ...(typeof p.is_public === "boolean"
        ? { fields: { is_public: p.is_public } }
        : {}),
      name: text(d.name),
      detail: text(d.detail),
      message: text(d.message),
      unit: text(d.unit),
      type: event.type as Activity["type"],
      quantity: d.quantity === undefined ? undefined : quantity(d.quantity),
    };
    if (event.type === "gift" && data.quantity === undefined)
      throw new Error("Gifts require a quantity");
  }
  if (!data?.type) return undefined;
  return finishActivity({ ...data, type: data.type }, event, platform);
}

export function finishActivity(
  data: Partial<Activity> & { type: Activity["type"] },
  event: PlatformEvent,
  platform: SourceKind,
): Activity {
  const p = object(event.payload);
  const labels: Partial<Record<Activity["type"], string>> = {
    follow: "Followed",
    subscription: "Subscribed",
    upgrade: "Upgraded membership",
    resub: "Renewed / member milestone",
    gift: `Gifted ${data.quantity} subscriptions / memberships`,
    gift_received: "Received a gift membership",
    cheer: `Cheered ${data.quantity} bits`,
    raid: `Raided with ${data.quantity} viewers`,
    super_chat: `Super Chat | ${data.amount} ${data.currency}`,
    super_sticker: `Super Sticker | ${data.amount} ${data.currency}`,
    kicks: `Sent ${data.quantity} Kicks`,
    jewels:
      data.quantity === undefined
        ? "Sent a gift using Jewels"
        : `Sent ${data.quantity} Jewels`,
    reward: data.level || "Redeemed a reward",
    tip: "Tipped",
    power_up: "Redeemed a Power-up",
    charity: "Donated to charity",
    shoutout: "Sent a shoutout",
    hype_train_begin: "Hype Train started",
    hype_train_progress: "Hype Train progress",
    hype_train_end: "Hype Train ended",
    poll_begin: "Poll started",
    poll_end: "Poll ended",
    prediction_begin: "Prediction started",
    prediction_end: "Prediction ended",
    stream_online: "Stream started",
    stream_offline: "Stream ended",
    channel_update: "Title or category changed",
  };
  return {
    ...data,
    actor: data.actor ?? null,
    channelId:
      platform === "twitch"
        ? isTwitchCheerRaidType(event.type)
          ? data.channelId
          : providerId(p.broadcaster_user_id ?? p.to_broadcaster_user_id)
        : platform === "kick"
          ? providerId(object(p.broadcaster).user_id)
          : platform === "youtube"
            ? providerId(object(p.snippet).liveChatId)
            : undefined,
    resourceId:
      platform === "twitch" && isTwitchCheerRaidType(event.type)
        ? undefined
        : platform === "twitch" && isTwitchChannelLifecycleType(event.type)
          ? event.type === "stream.online" || event.type === "stream.offline"
            ? providerId(p.id)
            : undefined
          : platform === "kick" &&
              ["livestream.status.updated", "channel.followed"].includes(
                event.type,
              )
            ? undefined
            : !isTwitchBitsUseType(event.type) &&
                (platform === "twitch" ||
                  platform === "kick" ||
                  platform === "youtube")
              ? providerId(p.id)
              : undefined,
    redemptionId:
      !isTwitchBitsUseType(event.type) &&
      (data.type === "reward" || data.type === "power_up")
        ? providerId(p.id)
        : undefined,
    id: JSON.stringify([event.sourceId, event.id]),
    type: data.type,
    name: (data.name || "Unknown").slice(0, 120),
    detail: data.detail || labels[data.type] || data.type,
    sourceId: event.sourceId,
    platform,
    providerType: event.type,
    createdAt: new Date(event.observedAt).toISOString(),
    test: false,
    origin: "live",
  };
}

export function normalizeTwitchBitsUseEvent(
  event: PlatformEvent,
):
  | { kind: "ignored"; channelId: string }
  | { kind: "selected"; activity: Activity } {
  const projected = projectTwitchBitsUse(event.payload, event.observedAt);
  if (projected.kind === "ignored") return projected;
  return {
    kind: "selected",
    activity: finishActivity(projected.activity, event, "twitch"),
  };
}

/** Installation-observed totals, never active/lifetime gauges or estimated revenue. */
export function activityMetrics(activity: Activity): MetricBatch["updates"] {
  const source = activity.sourceId!;
  const lifecycleUpdate =
    activity.type === "reward" &&
    (activity.providerType?.endsWith(".update") ||
      (activity.platform === "kick" && activity.status !== "pending"));
  const updates: Array<MetricBatch["updates"][number]> = [
    {
      key: `${source}.observed.${lifecycleUpdate ? "reward_updates" : activity.type}.count`,
      value: 1,
      operation: "increment",
      unit: "events",
    },
  ];
  const quantityKeys: Partial<Record<Activity["type"], string>> = {
    follow: "followers",
    subscription: "subscriptions",
    gift: "gifted_subscriptions",
    cheer: "bits",
    raid: "raiders",
    kicks: "kicks",
    jewels: "jewels",
  };
  const key = quantityKeys[activity.type];
  if (key && activity.quantity !== undefined)
    updates.push({
      key: `${source}.observed.${key}`,
      value: activity.quantity,
      operation: "increment",
      unit: activity.unit || "count",
    });
  if (
    activity.tier !== undefined &&
    ["subscription", "gift", "resub"].includes(activity.type)
  )
    updates.push({
      key: `${source}.observed.tier_${activity.tier}.${activity.type === "gift" ? "gifted_subscriptions" : activity.type === "resub" ? "resubscriptions" : "subscriptions"}`,
      value: activity.type === "resub" ? 1 : activity.quantity!,
      operation: "increment",
      unit: "count",
    });
  for (const [field, value] of Object.entries({
    name: activity.name,
    tier: activity.tier ?? null,
    level: activity.level ?? "",
    quantity: activity.quantity ?? null,
    unit: activity.unit ?? "",
    amount: activity.amount ?? null,
    currency: activity.currency ?? "",
    months: activity.months ?? null,
    streak_months: activity.streakMonths ?? null,
    cumulative_gifts: activity.cumulativeGifts ?? null,
    message: activity.message ?? "",
    anonymous: activity.anonymous ?? false,
  }))
    updates.push({ key: `${source}.last.${activity.type}.${field}`, value });
  return updates;
}
