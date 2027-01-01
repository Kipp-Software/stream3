import * as Schema from "effect/Schema";
import {
  TwitchNotificationCommonWireSchema,
  TwitchNotificationSelectedWireSchema,
  twitchNotificationDisplayOnlyTypes,
  twitchNotificationNoticeTypes,
  type AutomationRuntimeFields,
  type AutomationValue,
  type TwitchNotificationEvent,
} from "@stream3/contracts";

export type TwitchNotificationProjection =
  | { kind: "display-only"; channelId: string }
  | {
      kind: "selected";
      channelId: string;
      eventType: TwitchNotificationEvent;
      userId: string;
      fields: AutomationRuntimeFields;
    };

const discriminator = Schema.Struct({ notice_type: Schema.String });
/** The reference uses sub_tier; the official shared-resub example uses sub_plan. */
function documentedTier(payload: unknown, notice: string): unknown {
  const envelope = Schema.decodeUnknownSync(
    Schema.Record(Schema.String, Schema.Unknown),
  )(payload);
  const detail = envelope[notice];
  if (!detail || typeof detail !== "object" || !("sub_plan" in detail))
    return envelope;
  if ("sub_tier" in detail && detail.sub_tier !== detail.sub_plan)
    throw Error("Conflicting Twitch notification tiers.");
  return { ...envelope, [notice]: { ...detail, sub_tier: detail.sub_plan } };
}

function actorIdentity(wire: typeof TwitchNotificationCommonWireSchema.Type) {
  if (
    !wire.chatter_is_anonymous &&
    (!wire.chatter_user_id ||
      !wire.chatter_user_login ||
      !wire.chatter_user_name)
  )
    throw Error("Missing Twitch notification actor.");
}

export function projectTwitchNotification(
  payload: unknown,
): TwitchNotificationProjection {
  const { notice_type: notice } =
    Schema.decodeUnknownSync(discriminator)(payload);
  if (twitchNotificationDisplayOnlyTypes.some((type) => type === notice)) {
    const common = Schema.decodeUnknownSync(TwitchNotificationCommonWireSchema)(
      payload,
    );
    actorIdentity(common);
    return { kind: "display-only", channelId: common.broadcaster_user_id };
  }
  if (!twitchNotificationNoticeTypes.some((type) => type === notice))
    throw Error("Unsupported Twitch notification type.");
  const wire = Schema.decodeUnknownSync(TwitchNotificationSelectedWireSchema)(
    documentedTier(payload, notice),
  );
  actorIdentity(wire);
  const shared = wire.notice_type.startsWith("shared_chat_");
  if (
    shared &&
    (!wire.source_broadcaster_user_id ||
      wire.source_broadcaster_user_id === wire.broadcaster_user_id ||
      !wire.source_broadcaster_user_login ||
      !wire.source_broadcaster_user_name)
  )
    throw Error("Missing shared notification source.");
  const fields: Record<string, AutomationValue> = {
    broadcaster_user_id: wire.broadcaster_user_id,
    broadcaster_user_login: wire.broadcaster_user_login,
    broadcaster_user_name: wire.broadcaster_user_name,
    chatter_is_anonymous: wire.chatter_is_anonymous,
    chatter_user_id: wire.chatter_user_id,
    chatter_user_login: wire.chatter_user_login,
    chatter_user_name: wire.chatter_user_name,
    message_id: wire.message_id,
    notice_type: wire.notice_type,
    message: wire.message.text,
    system_message: wire.system_message,
    systemMessage: wire.system_message,
    fromSharedChat: shared,
  };
  for (const key of [
    "source_broadcaster_user_id",
    "source_broadcaster_user_login",
    "source_broadcaster_user_name",
    "source_message_id",
  ] as const)
    if (wire[key] !== undefined) fields[key] = wire[key];
  const tiers = {
    "1000": "tier 1",
    "2000": "tier 2",
    "3000": "tier 3",
  } as const;
  const tier = (value: keyof typeof tiers) => tiers[value];
  switch (wire.notice_type) {
    case "bits_badge_tier":
      fields.details = {
        notice_type: wire.notice_type,
        ...wire.bits_badge_tier,
      };
      break;
    case "modiversary":
      fields.details = { notice_type: wire.notice_type, ...wire.modiversary };
      break;
    case "shared_chat_modiversary":
      fields.details = {
        notice_type: wire.notice_type,
        ...wire.shared_chat_modiversary,
      };
      break;
    case "watch_streak":
      fields.details = { notice_type: wire.notice_type, ...wire.watch_streak };
      fields.watchStreak = wire.watch_streak.streak_count;
      fields.channelPointsAwarded = wire.watch_streak.channel_points_awarded;
      break;
    case "announcement":
    case "shared_chat_announcement": {
      const details =
        wire.notice_type === "announcement"
          ? wire.announcement
          : wire.shared_chat_announcement;
      fields.details = { notice_type: wire.notice_type, ...details };
      fields.announceColor = details.color;
      break;
    }
    case "gift_paid_upgrade":
      fields.details = {
        notice_type: wire.notice_type,
        ...wire.gift_paid_upgrade,
      };
      break;
    case "shared_chat_gift_paid_upgrade":
      fields.details = {
        notice_type: wire.notice_type,
        ...wire.shared_chat_gift_paid_upgrade,
      };
      break;
    case "pay_it_forward":
      fields.details = {
        notice_type: wire.notice_type,
        ...wire.pay_it_forward,
      };
      break;
    case "shared_chat_pay_it_forward":
      fields.details = {
        notice_type: wire.notice_type,
        ...wire.shared_chat_pay_it_forward,
      };
      break;
    case "prime_paid_upgrade":
    case "shared_chat_prime_paid_upgrade": {
      const details =
        wire.notice_type === "prime_paid_upgrade"
          ? wire.prime_paid_upgrade
          : wire.shared_chat_prime_paid_upgrade;
      fields.details = { notice_type: wire.notice_type, ...details };
      fields.upgradeTier = Number(details.sub_tier);
      fields.upgradeTierString = tier(details.sub_tier);
      break;
    }
    case "community_sub_gift":
    case "shared_chat_community_sub_gift": {
      const details =
        wire.notice_type === "community_sub_gift"
          ? wire.community_sub_gift
          : wire.shared_chat_community_sub_gift;
      fields.details = { notice_type: wire.notice_type, ...details };
      fields.anonymous = wire.chatter_is_anonymous;
      fields.gifts = details.total;
      fields.tier = tier(details.sub_tier);
      if (details.cumulative_total !== undefined) {
        fields.totalGiftsShared = details.cumulative_total !== null;
        if (details.cumulative_total !== null)
          fields.totalGifts = details.cumulative_total;
      }
      break;
    }
    case "shared_chat_raid":
      fields.details = {
        notice_type: wire.notice_type,
        ...wire.shared_chat_raid,
      };
      break;
    case "resub":
    case "shared_chat_resub": {
      const details =
        wire.notice_type === "resub" ? wire.resub : wire.shared_chat_resub;
      if (wire.notice_type === "resub") {
        fields.isMultiMonth = details.duration_months > 1;
        fields.multiMonthDuration = details.duration_months;
      }
      fields.details = { notice_type: wire.notice_type, ...details };
      fields.cumulative = details.cumulative_months;
      if (details.streak_months !== undefined) {
        fields.streakShared = details.streak_months !== null;
        if (details.streak_months !== null)
          fields.monthStreak = details.streak_months;
      }
      if (details.is_prime !== undefined || details.sub_tier !== "1000")
        fields.tier = details.is_prime ? "prime" : tier(details.sub_tier);
      break;
    }
    case "sub":
    case "shared_chat_sub": {
      const details =
        wire.notice_type === "sub" ? wire.sub : wire.shared_chat_sub;
      if (wire.notice_type === "sub") {
        fields.isMultiMonth = details.duration_months > 1;
        fields.multiMonthDuration = details.duration_months;
      }
      fields.details = { notice_type: wire.notice_type, ...details };
      if (details.is_prime !== undefined || details.sub_tier !== "1000")
        fields.tier = details.is_prime ? "prime" : tier(details.sub_tier);
      break;
    }
    case "sub_gift":
    case "shared_chat_sub_gift": {
      const details =
        wire.notice_type === "sub_gift"
          ? wire.sub_gift
          : wire.shared_chat_sub_gift;
      fields.details = { notice_type: wire.notice_type, ...details };
      fields.anonymous = wire.chatter_is_anonymous;
      fields.recipientId = details.recipient_user_id;
      fields.recipientUser = details.recipient_user_name;
      fields.recipientUserName = details.recipient_user_login;
      fields.monthsGifted = details.duration_months;
      fields.tier = tier(details.sub_tier);
      if (details.community_gift_id !== undefined)
        fields.fromGiftBomb = details.community_gift_id !== null;
      if (details.cumulative_total !== undefined)
        fields.totalSubsGiftedShared = details.cumulative_total !== null;
      if (
        details.cumulative_total !== undefined &&
        details.cumulative_total !== null
      )
        fields.totalSubsGifted = details.cumulative_total;
      break;
    }
  }
  if (
    wire.notice_type === "announcement" ||
    wire.notice_type === "shared_chat_announcement" ||
    wire.notice_type === "sub" ||
    wire.notice_type === "resub" ||
    wire.notice_type === "community_sub_gift"
  ) {
    if (wire.message.fragments !== undefined)
      fields.messageStripped = wire.message.fragments
        .filter((part) => part.type !== "emote")
        .map((part) => part.text)
        .join("");
    const badges =
      wire.notice_type === "shared_chat_announcement"
        ? wire.source_badges
        : wire.badges;
    if (badges) {
      fields.isSubscribed = badges.some(
        (badge) => badge.set_id === "subscriber" || badge.set_id === "founder",
      );
      fields.role = badges.some((badge) => badge.set_id === "broadcaster")
        ? "Broadcaster"
        : badges.some((badge) => badge.set_id === "moderator")
          ? "Moderator"
          : badges.some((badge) => badge.set_id === "vip")
            ? "VIP"
            : "Viewer";
    }
  }
  return {
    kind: "selected",
    channelId: wire.broadcaster_user_id,
    eventType: `channel.chat.notification.${wire.notice_type}`,
    userId: wire.chatter_is_anonymous ? "" : wire.chatter_user_id!,
    fields,
  };
}
