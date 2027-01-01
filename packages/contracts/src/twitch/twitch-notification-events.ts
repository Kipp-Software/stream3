import * as Schema from "effect/Schema";

const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(512).check(Schema.isMinLength(1));
const login = text(100).check(Schema.isMinLength(1));
const name = text(200).check(Schema.isMinLength(1));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const nullable = <S extends Schema.Top>(schema: S) => Schema.NullOr(schema);
const optionalNullable = <S extends Schema.Top>(schema: S) =>
  Schema.optional(nullable(schema));
export const TwitchNotificationTierSchema = Schema.Literals([
  "1000",
  "2000",
  "3000",
]);
export const TwitchNotificationBadgeSchema = Schema.Struct({
  set_id: id,
  id,
  info: text(2000),
});
const badges = Schema.Array(TwitchNotificationBadgeSchema).check(
  Schema.isMaxLength(100),
);
export const TwitchNotificationFragmentSchema = Schema.Struct({
  type: Schema.Literals(["text", "cheermote", "emote", "mention"]),
  text: text(2000),
});
export const TwitchNotificationCommonWireSchema = Schema.Struct({
  broadcaster_user_id: id,
  broadcaster_user_login: login,
  broadcaster_user_name: name,
  chatter_user_id: nullable(id),
  chatter_user_login: nullable(login),
  chatter_user_name: nullable(name),
  chatter_is_anonymous: Schema.Boolean,
  message_id: id,
  notice_type: text(100).check(Schema.isMinLength(1)),
  system_message: text(2000),
  message: Schema.Struct({ text: text(2000) }),
  source_broadcaster_user_id: optionalNullable(id),
  source_broadcaster_user_login: optionalNullable(login),
  source_broadcaster_user_name: optionalNullable(name),
  source_message_id: optionalNullable(id),
});
const announcement = Schema.Struct({
  color: text(100).check(Schema.isMinLength(1)),
});
const giftPaid = Schema.Struct({
  gifter_is_anonymous: Schema.Boolean,
  gifter_user_id: optionalNullable(id),
  gifter_user_name: optionalNullable(name),
  gifter_user_login: optionalNullable(login),
});
const payForward = Schema.Struct({
  gifter_is_anonymous: Schema.Boolean,
  gifter_user_id: nullable(id),
  gifter_user_name: optionalNullable(name),
  gifter_user_login: nullable(login),
});
const primePaid = Schema.Struct({ sub_tier: TwitchNotificationTierSchema });
const subGift = Schema.Struct({
  duration_months: count,
  cumulative_total: optionalNullable(count),
  recipient_user_id: id,
  recipient_user_login: login,
  recipient_user_name: name,
  sub_tier: TwitchNotificationTierSchema,
  community_gift_id: optionalNullable(id),
});
const subscription = Schema.Struct({
  sub_tier: TwitchNotificationTierSchema,
  is_prime: Schema.Boolean,
  duration_months: count,
});
const resubscription = Schema.Struct({
  cumulative_months: count,
  duration_months: count,
  streak_months: optionalNullable(count),
  sub_tier: TwitchNotificationTierSchema,
  is_prime: Schema.optional(Schema.Boolean),
  is_gift: Schema.Boolean,
  gifter_is_anonymous: Schema.optional(Schema.Boolean),
  gifter_user_id: optionalNullable(id),
  gifter_user_name: optionalNullable(name),
  gifter_user_login: optionalNullable(login),
});
const communityGift = Schema.Struct({
  id,
  total: count,
  sub_tier: TwitchNotificationTierSchema,
  cumulative_total: optionalNullable(count),
});
export const twitchNotificationDetailSchemas = {
  sub: subscription,
  resub: resubscription,
  community_sub_gift: communityGift,
  bits_badge_tier: Schema.Struct({ tier: count }),
  modiversary: Schema.Struct({ months: count }),
  watch_streak: Schema.Struct({
    streak_count: count,
    channel_points_awarded: count,
  }),
  announcement,
  gift_paid_upgrade: giftPaid,
  pay_it_forward: payForward,
  prime_paid_upgrade: primePaid,
  sub_gift: subGift,
  shared_chat_modiversary: Schema.Struct({ months: count }),
  shared_chat_announcement: announcement,
  shared_chat_gift_paid_upgrade: giftPaid,
  shared_chat_pay_it_forward: payForward,
  shared_chat_prime_paid_upgrade: primePaid,
  shared_chat_community_sub_gift: communityGift,
  shared_chat_raid: Schema.Struct({
    user_id: id,
    user_login: login,
    user_name: name,
    viewer_count: count,
    profile_image_url: text(2000),
  }),
  shared_chat_resub: resubscription,
  shared_chat_sub: subscription,
  shared_chat_sub_gift: subGift,
} as const;
/** Selected notification facts used by the receipt-owned gift-batch lookup. */
export const TwitchGiftBatchInputFieldsSchema = Schema.Struct({
  account_id: id,
  channel_id: id,
  broadcaster_user_id: id,
  source_broadcaster_user_id: optionalNullable(id),
  chatter_is_anonymous: Schema.Boolean,
  chatter_user_id: nullable(id),
  details: Schema.Union([
    Schema.Struct({
      notice_type: Schema.Literal("community_sub_gift"),
      ...communityGift.fields,
    }),
    Schema.Struct({
      notice_type: Schema.Literal("shared_chat_community_sub_gift"),
      ...communityGift.fields,
    }),
    Schema.Struct({
      notice_type: Schema.Literal("sub_gift"),
      ...subGift.fields,
    }),
    Schema.Struct({
      notice_type: Schema.Literal("shared_chat_sub_gift"),
      ...subGift.fields,
    }),
  ]),
}).check(
  Schema.makeFilter(
    (value) =>
      value.account_id === value.channel_id &&
      value.account_id === value.broadcaster_user_id &&
      (value.chatter_is_anonymous || value.chatter_user_id !== null) &&
      (!value.details.notice_type.startsWith("shared_chat_") ||
        (value.source_broadcaster_user_id != null &&
          value.source_broadcaster_user_id !== value.account_id)),
  ),
);
export type TwitchGiftBatchInputFields =
  typeof TwitchGiftBatchInputFieldsSchema.Type;
export const TwitchGiftBatchStatusSchema = Schema.Literals([
  "matched",
  "unavailable",
  "not-associated",
]);
export const TwitchGiftBatchFieldsSchema = Schema.Union([
  Schema.Struct({
    gift_batch_status: Schema.Literal("matched"),
    subBombCount: count,
  }),
  Schema.Struct({
    gift_batch_status: Schema.Literals(["unavailable", "not-associated"]),
    subBombCount: Schema.optional(Schema.Never),
  }),
]);
export type TwitchGiftBatchFields = typeof TwitchGiftBatchFieldsSchema.Type;
export const TwitchGiftBatchRecipientsSchema = Schema.Array(
  Schema.Struct({
    userId: id,
    userName: login,
    user: name,
  }),
).check(
  Schema.isMaxLength(100),
  Schema.makeFilter(
    (values) =>
      new Set(values.map((value) => value.userId)).size === values.length,
  ),
);
export type TwitchGiftBatchRecipients =
  typeof TwitchGiftBatchRecipientsSchema.Type;
export const TwitchGiftBatchRecipientFactsSchema = Schema.Union([
  Schema.Struct({
    gift_batch_recipients_status: Schema.Literal("complete"),
    giftBatchRecipients: TwitchGiftBatchRecipientsSchema,
  }),
  Schema.Struct({
    gift_batch_recipients_status: Schema.Literals([
      "pending",
      "unavailable",
      "over-limit",
    ]),
    giftBatchRecipients: Schema.optional(Schema.Never),
  }),
]);

export const twitchNotificationNoticeTypes = [
  "sub",
  "resub",
  "community_sub_gift",
  "bits_badge_tier",
  "modiversary",
  "watch_streak",
  "announcement",
  "gift_paid_upgrade",
  "pay_it_forward",
  "prime_paid_upgrade",
  "sub_gift",
  "shared_chat_modiversary",
  "shared_chat_announcement",
  "shared_chat_gift_paid_upgrade",
  "shared_chat_pay_it_forward",
  "shared_chat_prime_paid_upgrade",
  "shared_chat_community_sub_gift",
  "shared_chat_raid",
  "shared_chat_resub",
  "shared_chat_sub",
  "shared_chat_sub_gift",
] as const;
export type TwitchNotificationNoticeType =
  (typeof twitchNotificationNoticeTypes)[number];
export type TwitchNotificationEvent =
  `channel.chat.notification.${TwitchNotificationNoticeType}`;
export const twitchNotificationEventNames = twitchNotificationNoticeTypes.map(
  (type): TwitchNotificationEvent => `channel.chat.notification.${type}`,
);
export const twitchNotificationDisplayOnlyTypes = [
  "raid",
  "unraid",
  "charity_donation",
  "gifted_drops_summary",
  "shared_chat_gifted_drops_summary",
  "unknown",
] as const;
export function isTwitchNotificationEvent(
  type: string,
): type is TwitchNotificationEvent {
  return twitchNotificationEventNames.some((name) => name === type);
}
export const TwitchNotificationAnnouncementMetadataSchema = Schema.Struct({
  message: Schema.Struct({
    text: text(2000),
    fragments: Schema.Array(TwitchNotificationFragmentSchema).check(
      Schema.isMaxLength(100),
    ),
  }),
  badges,
  source_badges: optionalNullable(badges),
});

export const TwitchNotificationSubscriptionMetadataSchema = Schema.Struct({
  message: Schema.Struct({
    text: text(2000),
    fragments: Schema.optional(
      Schema.Array(TwitchNotificationFragmentSchema).check(
        Schema.isMaxLength(100),
      ),
    ),
  }),
  badges: Schema.optional(badges),
});
export const TwitchNotificationSelectedWireSchema = Schema.Union([
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    ...TwitchNotificationSubscriptionMetadataSchema.fields,
    notice_type: Schema.Literal("sub"),
    sub: twitchNotificationDetailSchemas.sub,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    ...TwitchNotificationSubscriptionMetadataSchema.fields,
    notice_type: Schema.Literal("resub"),
    resub: twitchNotificationDetailSchemas.resub,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    ...TwitchNotificationSubscriptionMetadataSchema.fields,
    notice_type: Schema.Literal("community_sub_gift"),
    community_sub_gift: twitchNotificationDetailSchemas.community_sub_gift,
  }),

  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("bits_badge_tier"),
    bits_badge_tier: twitchNotificationDetailSchemas.bits_badge_tier,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("modiversary"),
    modiversary: twitchNotificationDetailSchemas.modiversary,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("watch_streak"),
    watch_streak: twitchNotificationDetailSchemas.watch_streak,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    ...TwitchNotificationAnnouncementMetadataSchema.fields,
    notice_type: Schema.Literal("announcement"),
    announcement: twitchNotificationDetailSchemas.announcement,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("gift_paid_upgrade"),
    gift_paid_upgrade: twitchNotificationDetailSchemas.gift_paid_upgrade,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("pay_it_forward"),
    pay_it_forward: twitchNotificationDetailSchemas.pay_it_forward,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("prime_paid_upgrade"),
    prime_paid_upgrade: twitchNotificationDetailSchemas.prime_paid_upgrade,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("sub_gift"),
    sub_gift: twitchNotificationDetailSchemas.sub_gift,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("shared_chat_modiversary"),
    shared_chat_modiversary:
      twitchNotificationDetailSchemas.shared_chat_modiversary,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    ...TwitchNotificationAnnouncementMetadataSchema.fields,
    notice_type: Schema.Literal("shared_chat_announcement"),
    shared_chat_announcement:
      twitchNotificationDetailSchemas.shared_chat_announcement,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("shared_chat_gift_paid_upgrade"),
    shared_chat_gift_paid_upgrade:
      twitchNotificationDetailSchemas.shared_chat_gift_paid_upgrade,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("shared_chat_pay_it_forward"),
    shared_chat_pay_it_forward:
      twitchNotificationDetailSchemas.shared_chat_pay_it_forward,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("shared_chat_prime_paid_upgrade"),
    shared_chat_prime_paid_upgrade:
      twitchNotificationDetailSchemas.shared_chat_prime_paid_upgrade,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("shared_chat_community_sub_gift"),
    shared_chat_community_sub_gift:
      twitchNotificationDetailSchemas.shared_chat_community_sub_gift,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("shared_chat_raid"),
    shared_chat_raid: twitchNotificationDetailSchemas.shared_chat_raid,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("shared_chat_resub"),
    shared_chat_resub: twitchNotificationDetailSchemas.shared_chat_resub,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("shared_chat_sub"),
    shared_chat_sub: twitchNotificationDetailSchemas.shared_chat_sub,
  }),
  Schema.Struct({
    ...TwitchNotificationCommonWireSchema.fields,
    notice_type: Schema.Literal("shared_chat_sub_gift"),
    shared_chat_sub_gift: twitchNotificationDetailSchemas.shared_chat_sub_gift,
  }),
]);
export type TwitchNotificationSelectedWire =
  typeof TwitchNotificationSelectedWireSchema.Type;

const criteriaRange = (draft: boolean) =>
  Schema.Struct({
    min: Schema.optional(draft ? Schema.Union([count, text(100)]) : count),
    max: Schema.optional(draft ? Schema.Union([count, text(100)]) : count),
  }).check(
    Schema.makeFilter(
      (range) =>
        draft ||
        range.min === undefined ||
        range.max === undefined ||
        (typeof range.min === "number" &&
          typeof range.max === "number" &&
          range.min <= range.max),
      { message: "Minimum must not exceed maximum." },
    ),
  );
const tiers = Schema.Array(
  Schema.Literals(["prime", "1000", "2000", "3000"]),
).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(4),
  Schema.makeFilter((values) => new Set(values).size === values.length, {
    message: "Choose each tier once.",
  }),
);
export const twitchNotificationFilterSchema = (draft: boolean) =>
  Schema.Union([
    Schema.Struct({
      kind: Schema.Literal("resub"),
      tiers: Schema.optional(tiers),
      ...criteriaRange(draft).fields,
    }).check(
      Schema.makeFilter(
        (r) =>
          draft ||
          r.min === undefined ||
          r.max === undefined ||
          (typeof r.min === "number" &&
            typeof r.max === "number" &&
            r.min <= r.max),
        { message: "Minimum must not exceed maximum." },
      ),
    ),
    Schema.Struct({
      kind: Schema.Literal("bomb"),
      tiers: Schema.optional(
        Schema.Array(TwitchNotificationTierSchema).check(
          Schema.isMinLength(1),
          Schema.isMaxLength(3),
        ),
      ),
      anonymous: Schema.optional(Schema.Boolean),
      minimumGifts: Schema.optional(Schema.Literal(2)),
      ...criteriaRange(draft).fields,
    }).check(
      Schema.makeFilter(
        (r) =>
          draft ||
          r.min === undefined ||
          r.max === undefined ||
          (typeof r.min === "number" &&
            typeof r.max === "number" &&
            r.min <= r.max),
        { message: "Minimum must not exceed maximum." },
      ),
    ),
    Schema.Struct({
      kind: Schema.Literal("range"),
      ...criteriaRange(draft).fields,
    }).check(
      Schema.makeFilter(
        (range) =>
          draft ||
          range.min === undefined ||
          range.max === undefined ||
          (typeof range.min === "number" &&
            typeof range.max === "number" &&
            range.min <= range.max),
        { message: "Minimum must not exceed maximum." },
      ),
    ),
    Schema.Struct({
      kind: Schema.Literal("tier"),
      tiers: Schema.optional(tiers),
    }),
    Schema.Struct({
      kind: Schema.Literal("gift"),
      tiers: Schema.optional(
        Schema.Array(TwitchNotificationTierSchema).check(
          Schema.isMinLength(1),
          Schema.isMaxLength(3),
        ),
      ),
      anonymous: Schema.optional(Schema.Boolean),
      months: Schema.optional(
        Schema.Array(Schema.Literals([1, 3, 6, 12])).check(
          Schema.isMinLength(1),
          Schema.isMaxLength(4),
        ),
      ),
      milestone: Schema.optional(criteriaRange(draft)),
    }),
  ]);
export const TwitchNotificationFilterSchema =
  twitchNotificationFilterSchema(false);
export type TwitchNotificationFilter =
  typeof TwitchNotificationFilterSchema.Type;
export function twitchNotificationCriteriaKind(event: string) {
  if (event === "channel.chat.notification.sub") return "tier";
  if (event === "channel.chat.notification.resub") return "resub";
  if (event === "channel.chat.notification.community_sub_gift") return "bomb";
  if (
    ["modiversary", "shared_chat_modiversary", "watch_streak"].some(
      (type) => event === `channel.chat.notification.${type}`,
    )
  )
    return "range";
  if (event === "channel.chat.notification.sub_gift") return "gift";
  if (
    ["shared_chat_sub", "shared_chat_resub"].some(
      (type) => event === `channel.chat.notification.${type}`,
    )
  )
    return "tier";
  return undefined;
}
export function matchesTwitchNotificationFilter(
  filter: TwitchNotificationFilter,
  event: string,
  fields: Record<string, unknown>,
): boolean {
  if (twitchNotificationCriteriaKind(event) !== filter.kind) return false;
  const details = fields.details;
  if (!details || typeof details !== "object" || Array.isArray(details))
    return false;
  const data = details as Record<string, unknown>;
  const rangeMatches = (
    value: unknown,
    range: { min?: number | string; max?: number | string },
    exactMax: boolean,
  ) => {
    if (
      (range.min !== undefined && typeof range.min !== "number") ||
      (range.max !== undefined && typeof range.max !== "number")
    )
      return false;
    if (range.min === undefined && range.max === undefined) return true;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
      return false;
    return range.min === undefined && exactMax
      ? value === range.max
      : (range.min === undefined || value >= range.min) &&
          (range.max === undefined || value <= range.max);
  };
  if (filter.kind === "range")
    return rangeMatches(
      event.endsWith(".watch_streak") ? data.streak_count : data.months,
      filter,
      true,
    );
  if (filter.kind === "bomb")
    return (
      (filter.minimumGifts === undefined ||
        (typeof data.total === "number" &&
          data.total >= filter.minimumGifts)) &&
      (!filter.tiers || filter.tiers.some((t) => t === data.sub_tier)) &&
      (filter.anonymous === undefined ||
        fields.chatter_is_anonymous === filter.anonymous) &&
      rangeMatches(data.total, filter, true)
    );
  if (filter.kind === "tier" || filter.kind === "resub") {
    if (
      filter.kind === "resub" &&
      !rangeMatches(data.cumulative_months, filter, true)
    )
      return false;
    if (!filter.tiers) return true;
    const tier =
      data.is_prime === true
        ? "prime"
        : data.sub_tier === "1000" && data.is_prime === undefined
          ? undefined
          : data.sub_tier;
    return (
      typeof tier === "string" && filter.tiers.some((value) => value === tier)
    );
  }
  return (
    (!filter.tiers || filter.tiers.some((tier) => tier === data.sub_tier)) &&
    (filter.anonymous === undefined ||
      fields.chatter_is_anonymous === filter.anonymous) &&
    (!filter.months ||
      filter.months.some((month) => month === data.duration_months)) &&
    (!filter.milestone ||
      rangeMatches(data.cumulative_total, filter.milestone, false))
  );
}

export const twitchNotificationLabels: Record<
  TwitchNotificationNoticeType,
  string
> = {
  sub: "Subscription Details",
  resub: "Resubscription Details",
  community_sub_gift: "Community Gift Notice (all counts)",
  bits_badge_tier: "Bits Badge Tier",
  modiversary: "Modiversary",
  watch_streak: "Watch Streak",
  announcement: "Announcement",
  gift_paid_upgrade: "Gift Paid Upgrade",
  pay_it_forward: "Pay It Forward",
  prime_paid_upgrade: "Prime Paid Upgrade",
  sub_gift: "Gift Subscription Details",
  shared_chat_modiversary: "Shared Modiversary",
  shared_chat_announcement: "Shared Announcement",
  shared_chat_gift_paid_upgrade: "Shared Gift Paid Upgrade",
  shared_chat_pay_it_forward: "Shared Pay It Forward",
  shared_chat_prime_paid_upgrade: "Shared Prime Paid Upgrade",
  shared_chat_community_sub_gift: "Shared Community Sub Gift",
  shared_chat_raid: "Shared Raid",
  shared_chat_resub: "Shared Resub",
  shared_chat_sub: "Shared Sub",
  shared_chat_sub_gift: "Shared Sub Gift",
};
const giftExample = {
  duration_months: 3,
  cumulative_total: 12,
  recipient_user_id: "34567",
  recipient_user_login: "recipient",
  recipient_user_name: "Recipient",
  sub_tier: "1000",
  community_gift_id: null,
};
const upgradeExample = {
  gifter_is_anonymous: false,
  gifter_user_id: "34567",
  gifter_user_login: "gifter",
  gifter_user_name: "Gifter",
};
export const twitchNotificationDetailExamples = {
  sub: { sub_tier: "1000", is_prime: true, duration_months: 1 },
  resub: {
    sub_tier: "2000",
    is_prime: false,
    duration_months: 3,
    cumulative_months: 12,
    streak_months: null,
    is_gift: false,
  },
  community_sub_gift: {
    id: "gift-batch",
    total: 5,
    sub_tier: "1000",
    cumulative_total: 42,
  },
  bits_badge_tier: { tier: 1000 },
  modiversary: { months: 12 },
  watch_streak: { streak_count: 5, channel_points_awarded: 450 },
  announcement: { color: "BLUE" },
  gift_paid_upgrade: upgradeExample,
  pay_it_forward: upgradeExample,
  prime_paid_upgrade: { sub_tier: "2000" },
  sub_gift: { ...giftExample, community_gift_id: "gift-batch" },
  shared_chat_modiversary: { months: 12 },
  shared_chat_announcement: { color: "BLUE" },
  shared_chat_gift_paid_upgrade: upgradeExample,
  shared_chat_pay_it_forward: upgradeExample,
  shared_chat_prime_paid_upgrade: { sub_tier: "2000" },
  shared_chat_community_sub_gift: {
    id: "gift-batch",
    total: 5,
    sub_tier: "1000",
    cumulative_total: 42,
  },
  shared_chat_raid: {
    user_id: "34567",
    user_login: "raider",
    user_name: "Raider",
    viewer_count: 25,
    profile_image_url: "https://example.com/avatar.png",
  },
  shared_chat_resub: {
    cumulative_months: 12,
    duration_months: 1,
    streak_months: null,
    sub_tier: "1000",
    is_gift: false,
  },
  shared_chat_sub: { sub_tier: "1000", is_prime: false, duration_months: 1 },
  shared_chat_sub_gift: giftExample,
} as const;
export function twitchNotificationWireExample(
  type: TwitchNotificationNoticeType,
) {
  return {
    broadcaster_user_id: "12345",
    broadcaster_user_login: "channel",
    broadcaster_user_name: "Channel",
    chatter_user_id: "23456",
    chatter_user_login: "alex",
    chatter_user_name: "Alex",
    chatter_is_anonymous: false,
    message_id: "notice-example",
    notice_type: type,
    system_message: "Twitch notification",
    message: {
      text: "Hello Kappa",
      fragments: [
        { type: "text", text: "Hello " },
        { type: "emote", text: "Kappa" },
      ],
    },
    badges: [],
    ...(type.startsWith("shared_chat_")
      ? {
          source_broadcaster_user_id: "45678",
          source_broadcaster_user_login: "origin",
          source_broadcaster_user_name: "Origin",
          source_message_id: "origin-notice",
          source_badges: [{ set_id: "moderator", id: "1", info: "" }],
        }
      : {}),
    [type]: twitchNotificationDetailExamples[type],
  };
}
const notificationAliasExamples = {
  sub: {
    tier: "prime",
    isMultiMonth: false,
    multiMonthDuration: 1,
    messageStripped: "Hello ",
    role: "Viewer",
    isSubscribed: false,
  },
  resub: {
    tier: "tier 2",
    isMultiMonth: true,
    multiMonthDuration: 3,
    cumulative: 12,
    streakShared: false,
    messageStripped: "Hello ",
    role: "Viewer",
    isSubscribed: false,
  },
  community_sub_gift: {
    anonymous: false,
    gifts: 5,
    tier: "tier 1",
    totalGifts: 42,
    totalGiftsShared: true,
    messageStripped: "Hello ",
    role: "Viewer",
    isSubscribed: false,
  },
  watch_streak: { watchStreak: 5, channelPointsAwarded: 450 },
  announcement: {
    announceColor: "BLUE",
    messageStripped: "Hello ",
    role: "Viewer",
    isSubscribed: false,
  },
  shared_chat_announcement: {
    announceColor: "BLUE",
    messageStripped: "Hello ",
    role: "Moderator",
    isSubscribed: false,
  },
  prime_paid_upgrade: { upgradeTier: 2000, upgradeTierString: "tier 2" },
  shared_chat_prime_paid_upgrade: {
    upgradeTier: 2000,
    upgradeTierString: "tier 2",
  },
  shared_chat_community_sub_gift: {
    anonymous: false,
    gifts: 5,
    tier: "tier 1",
    totalGifts: 42,
    totalGiftsShared: true,
  },
  shared_chat_resub: { cumulative: 12, streakShared: false },
  shared_chat_sub: { tier: "tier 1" },
  sub_gift: {
    anonymous: false,
    recipientId: "34567",
    recipientUser: "Recipient",
    recipientUserName: "recipient",
    monthsGifted: 3,
    tier: "tier 1",
    fromGiftBomb: true,
    totalSubsGifted: 12,
    totalSubsGiftedShared: true,
  },
  shared_chat_sub_gift: {
    anonymous: false,
    recipientId: "34567",
    recipientUser: "Recipient",
    recipientUserName: "recipient",
    monthsGifted: 3,
    tier: "tier 1",
    fromGiftBomb: false,
    totalSubsGifted: 12,
    totalSubsGiftedShared: true,
  },
} satisfies Partial<
  Record<
    TwitchNotificationNoticeType,
    Record<string, string | number | boolean>
  >
>;
export function twitchNotificationExample(type: TwitchNotificationNoticeType) {
  const wire = twitchNotificationWireExample(type);
  const batch: {
    gift_batch_status?: typeof TwitchGiftBatchStatusSchema.Type;
    subBombCount?: number;
  } =
    type === "sub_gift"
      ? { gift_batch_status: "matched", subBombCount: 5 }
      : type === "shared_chat_sub_gift"
        ? { gift_batch_status: "not-associated" }
        : {};
  return {
    ...(type in notificationAliasExamples
      ? notificationAliasExamples[
          type as keyof typeof notificationAliasExamples
        ]
      : {}),
    ...batch,
    ...(type === "watch_streak"
      ? {
          irc_metadata_status: "matched" as const,
          watchStreakId: "watch-streak-example",
        }
      : type === "sub_gift" || type === "shared_chat_sub_gift"
        ? { irc_metadata_status: "matched" as const, cumulativeMonths: 0 }
        : {}),
    account_id: "12345",
    channel_id: "12345",
    broadcaster_user_id: wire.broadcaster_user_id,
    broadcaster_user_login: wire.broadcaster_user_login,
    broadcaster_user_name: wire.broadcaster_user_name,
    chatter_user_id: wire.chatter_user_id,
    chatter_user_login: wire.chatter_user_login,
    chatter_user_name: wire.chatter_user_name,
    chatter_is_anonymous: wire.chatter_is_anonymous,
    message_id: wire.message_id,
    notice_type: type,
    message: wire.message.text,
    systemMessage: wire.system_message,
    fromSharedChat: type.startsWith("shared_chat_"),
    system_message: wire.system_message,
    ...(wire.source_broadcaster_user_id
      ? {
          source_broadcaster_user_id: wire.source_broadcaster_user_id,
          source_broadcaster_user_login: wire.source_broadcaster_user_login!,
          source_broadcaster_user_name: wire.source_broadcaster_user_name!,
          source_message_id: wire.source_message_id!,
        }
      : {}),
    details: { notice_type: type, ...twitchNotificationDetailExamples[type] },
  };
}
export const twitchNotificationExamples = Object.fromEntries(
  twitchNotificationNoticeTypes.map((type) => [
    `channel.chat.notification.${type}`,
    twitchNotificationExample(type),
  ]),
) as Record<
  TwitchNotificationEvent,
  ReturnType<typeof twitchNotificationExample>
>;
export const twitchNotificationEventLabels = Object.fromEntries(
  twitchNotificationNoticeTypes.map((type) => [
    `channel.chat.notification.${type}`,
    `Twitch · ${twitchNotificationLabels[type]}`,
  ]),
) as Record<TwitchNotificationEvent, string>;

/** Source Gift Bomb is distinct from the raw all-count community notice. */
export function isTwitchGiftBombPreset(
  filter: TwitchNotificationFilter | undefined,
) {
  return filter?.kind === "bomb" && filter.minimumGifts === 2;
}

/** A recipient arriving before its batch keeps this unavailable snapshot on replay. */
export const twitchGiftBatchUnavailableExample = (() => {
  const { subBombCount: _count, ...sample } =
    twitchNotificationExample("sub_gift");
  return { ...sample, gift_batch_status: "unavailable" as const };
})();

export function twitchNotificationIrcUnavailableExample(
  type: "watch_streak" | "sub_gift" | "shared_chat_sub_gift",
) {
  const sample = { ...twitchNotificationExample(type) };
  Reflect.deleteProperty(sample, "watchStreakId");
  Reflect.deleteProperty(sample, "cumulativeMonths");
  return { ...sample, irc_metadata_status: "unavailable" as const };
}
