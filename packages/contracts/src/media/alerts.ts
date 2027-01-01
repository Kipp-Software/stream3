import type { AutomationValue } from "../automation/automation-value";
import * as Schema from "effect/Schema";
import { audienceInteractions } from "../automation/audience";
import type { SourceKind, MetricValue } from "../integrations/metrics";
import { parseExpression } from "../automation/variables";

import { customActivityTypes, type AlertProjection } from "./alert-projection";
export * from "./alert-projection";

export const alertEvents = {
  all: "Any event",
  follow: "Follow",
  subscription: "New sub / member",
  resub: "Resub / member milestone",
  upgrade: "Membership upgrade",
  gift: "Gifted subs",
  gift_received: "Gift recipient",
  cheer: "Bits",
  super_chat: "Super Chat",
  super_sticker: "Super Sticker",
  kicks: "Kicks",
  jewels: "YouTube Jewels",
  raid: "Raid",
  reward: "Channel reward",
  tip: "Tip",
  custom: "Custom event",
  threshold: "Variable threshold",
  power_up: "Power-up",
  hype_train_begin: "Hype Train started",
  hype_train_progress: "Hype Train progress",
  hype_train_end: "Hype Train ended",
  poll_begin: "Poll started",
  poll_progress: "Poll progress",
  poll_end: "Poll ended",
  prediction_begin: "Prediction started",
  prediction_progress: "Prediction progress",
  prediction_lock: "Prediction locked",
  prediction_end: "Prediction ended",
  charity: "Charity donation",
  shoutout: "Shoutout received",
  stream_online: "Stream started",
  stream_offline: "Stream ended",
  channel_update: "Title or category changed",
} as const;
export type AlertEvent = keyof typeof alertEvents;
export const AlertConditionSchema = Schema.Struct({
  field: Schema.String,
  operator: Schema.Literals(["eq", "gte", "lte", "contains"]),
  value: Schema.Union([Schema.Number, Schema.String, Schema.Boolean]),
});
export const ThresholdSchema = Schema.Struct({
  expression: Schema.String,
  value: Schema.Number,
  repeat: Schema.Literals(["once", "crossing"]),
  resetKey: Schema.String,
});
export const AlertSchema = Schema.Struct({
  playback: Schema.optional(Schema.Literals(["events", "actions"])),
  event: Schema.Literals(
    Object.keys(alertEvents) as [AlertEvent, ...AlertEvent[]],
  ),
  confetti: Schema.Boolean,
  holdMs: Schema.Number,
  platform: Schema.optional(
    Schema.Literals(["twitch", "youtube", "kick", "custom"]),
  ),
  tier: Schema.optional(Schema.Literals([1, 2, 3])),
  sourceId: Schema.optional(Schema.String),
  eventType: Schema.optional(Schema.String),
  conditions: Schema.optional(Schema.Array(AlertConditionSchema)),
  threshold: Schema.optional(ThresholdSchema),
});
export type AlertSettings = Schema.Schema.Type<typeof AlertSchema>;
export type Activity = {
  id: string;
  type: Exclude<AlertEvent, "all"> | "system";
  name: string;
  detail: string;
  createdAt: string;
  test: boolean;
  sourceId?: string;
  platform?: SourceKind;
  providerType?: string;
  arrivalSequence?: number;
  tier?: 1 | 2 | 3;
  level?: string;
  quantity?: number;
  unit?: string;
  amount?: number;
  currency?: string;
  months?: number;
  streakMonths?: number;
  cumulativeGifts?: number;
  message?: string;
  anonymous?: boolean;
  relatedEventId?: string;
  origin?: "live" | "test" | "replay" | "threshold";
  originalEventId?: string;
  fields?: Record<string, MetricValue>;
  alertProjection?: AlertProjection;
  structuredFields?: Record<
    string,
    AutomationValue[] | { [key: string]: AutomationValue }
  >;
  /** Verified provider identifiers only; display names never establish identity. */
  actor?: { provider: "twitch" | "youtube" | "kick"; userId: string } | null;
  /** YouTube channel owner, distinct from the live chat ID, retained for account-scoped support. */
  youtubeAccountId?: string;
  channelId?: string;
  resourceId?: string;
  redemptionId?: string;
  rewardId?: string;
  status?: string;
  targetLayerId?: string;
  targetOverlayId?: string;
  thresholdKey?: string;
};

export const alertPlatforms = {
  twitch: "Twitch",
  youtube: "YouTube",
  kick: "Kick",
  custom: "Custom",
} as const;

export const alertVariables = {
  name: "Name",
  platform: "Platform",
  detail: "Event description",
  tier: "Subscription tier",
  level: "Membership level or gift / reward name",
  quantity: "Quantity",
  unit: "Quantity unit",
  amount: "Money amount",
  currency: "Currency",
  months: "Total months",
  streak_months: "Streak months",
  cumulative_gifts: "Lifetime gifts",
  message: "Message",
  anonymous: "Anonymous sender",
  reward_id: "Reward ID",
  status: "Event status",
  current: "Current threshold value",
  target: "Threshold target",
  title: "Title or poll question",
  category: "Category",
  winning_option: "Winning option",
  interaction_id: "Poll or prediction ID",
  total_votes: "Total votes",
  total_points: "Total prediction points",
  option_count: "Number of options",
  option_1_title: "Option 1 title",
  option_1_votes: "Option 1 votes or participants",
  option_1_points: "Option 1 points",
  option_2_title: "Option 2 title",
  option_2_votes: "Option 2 votes or participants",
  option_2_points: "Option 2 points",
  option_3_title: "Option 3 title",
  option_3_votes: "Option 3 votes or participants",
  option_3_points: "Option 3 points",
  option_4_title: "Option 4 title",
  option_4_votes: "Option 4 votes or participants",
  option_4_points: "Option 4 points",
  option_5_title: "Option 5 title",
  option_5_votes: "Option 5 votes or participants",
  option_5_points: "Option 5 points",
  option_6_title: "Option 6 title",
  option_6_votes: "Option 6 votes or participants",
  option_6_points: "Option 6 points",
  option_7_title: "Option 7 title",
  option_7_votes: "Option 7 votes or participants",
  option_7_points: "Option 7 points",
  option_8_title: "Option 8 title",
  option_8_votes: "Option 8 votes or participants",
  option_8_points: "Option 8 points",
  option_9_title: "Option 9 title",
  option_9_votes: "Option 9 votes or participants",
  option_9_points: "Option 9 points",
  option_10_title: "Option 10 title",
  option_10_votes: "Option 10 votes or participants",
  option_10_points: "Option 10 points",
  progress: "Progress",
  goal: "Event goal",
  event_level: "Hype Train level",
  support_level: "Super Chat / Sticker level",
  amount_display: "Formatted monetary amount",
  sticker_id: "Sticker ID",
  gift_url: "Gift artwork URL",
  combo_count: "Gift combo count",
} as const;
export type AlertVariable = keyof typeof alertVariables;

const interactionFields = (prediction: boolean): readonly AlertVariable[] => [
  "title",
  "status",
  "interaction_id",
  "option_count",
  prediction ? "total_points" : "total_votes",
  ...Array.from(
    {
      length:
        audienceInteractions[prediction ? "predictions" : "polls"].maxChoices,
    },
    (_, i) => i + 1,
  ).flatMap((i): AlertVariable[] => [
    `option_${i}_title` as AlertVariable,
    `option_${i}_votes` as AlertVariable,
    ...(prediction ? [`option_${i}_points` as AlertVariable] : []),
  ]),
];

// Keep this aligned with normalizeEvent: advertise fields the adapter can supply,
// including optional provider fields, without suggesting estimated money or months.
const alertCapabilities: Record<
  SourceKind,
  Partial<Record<Exclude<AlertEvent, "all">, readonly AlertVariable[]>>
> = {
  twitch: {
    follow: ["quantity", "unit"],
    subscription: ["tier", "quantity", "unit"],
    resub: ["tier", "months", "streak_months", "message"],
    gift: ["tier", "quantity", "unit", "cumulative_gifts", "anonymous"],
    gift_received: ["tier", "quantity", "unit"],
    cheer: ["quantity", "unit", "message", "anonymous"],
    raid: ["quantity", "unit"],
    power_up: ["level", "quantity", "unit", "reward_id", "message", "status"],
    hype_train_begin: ["event_level", "progress", "goal"],
    hype_train_progress: ["event_level", "progress", "goal"],
    hype_train_end: ["event_level"],
    poll_begin: interactionFields(false),
    poll_progress: interactionFields(false),
    poll_end: [...interactionFields(false), "winning_option"],
    prediction_begin: interactionFields(true),
    prediction_progress: interactionFields(true),
    prediction_lock: interactionFields(true),
    prediction_end: [...interactionFields(true), "winning_option"],
    charity: ["level", "amount", "currency"],
    shoutout: ["quantity", "unit"],
    stream_online: [],
    stream_offline: [],
    channel_update: ["title", "category"],
    reward: ["level", "quantity", "unit", "message", "reward_id", "status"],
  },
  youtube: {
    subscription: ["level", "quantity", "unit"],
    resub: ["level", "months", "message"],
    upgrade: ["level", "quantity", "unit"],
    gift: ["level", "quantity", "unit"],
    gift_received: ["level", "quantity", "unit"],
    super_chat: [
      "amount",
      "currency",
      "message",
      "support_level",
      "amount_display",
    ],
    super_sticker: [
      "amount",
      "currency",
      "message",
      "support_level",
      "amount_display",
      "sticker_id",
    ],
    jewels: ["level", "quantity", "unit", "gift_url", "combo_count"],
    poll_begin: ["title", "status"],
    poll_end: ["title", "status"],
  },
  kick: {
    follow: ["quantity", "unit"],
    subscription: ["quantity", "unit"],
    resub: [],
    gift: ["quantity", "unit"],
    kicks: ["level", "quantity", "unit", "message", "anonymous"],
    reward: ["level", "quantity", "unit", "message", "reward_id", "status"],
    stream_online: ["title"],
    stream_offline: ["title"],
    channel_update: ["title", "category"],
  },
  custom: Object.fromEntries(
    customActivityTypes.map((event) => [
      event,
      ["quantity", "unit", "amount", "currency", "message"],
    ]),
  ),
};

export function alertsForPlatform(platform?: SourceKind): AlertEvent[] {
  return (Object.keys(alertEvents) as AlertEvent[]).filter(
    (event) =>
      event === "all" ||
      (platform
        ? Object.hasOwn(alertCapabilities[platform], event)
        : Object.values(alertCapabilities).some((events) =>
            Object.hasOwn(events, event),
          )),
  );
}

export function alertEventLabel(
  event: AlertEvent,
  platform?: SourceKind,
): string {
  if (platform === "youtube") {
    const labels: Partial<Record<AlertEvent, string>> = {
      subscription: "New member",
      resub: "Member milestone",
      gift: "Gifted memberships",
      gift_received: "Gift membership received",
    };
    return labels[event] ?? alertEvents[event];
  }
  if (platform === "twitch" || platform === "kick") {
    const labels: Partial<Record<AlertEvent, string>> = {
      subscription: "New subscription",
      resub: "Subscription renewal",
      gift_received: "Gift subscription received",
    };
    return labels[event] ?? alertEvents[event];
  }
  return alertEvents[event];
}

/** Mixed filters expose only fields shared by every event they can match. */
export function variablesForAlert(
  settings: Pick<AlertSettings, "event" | "platform">,
): AlertVariable[] {
  if (settings.event === "threshold")
    return ["name", "detail", "current", "target"];
  const fields = Object.entries(alertCapabilities)
    .filter(
      ([platform]) => !settings.platform || platform === settings.platform,
    )
    .flatMap(([, events]) =>
      Object.entries(events)
        .filter(([event]) =>
          settings.event === "all"
            ? isDefaultAlertEvent(event)
            : event === settings.event,
        )
        .map(([, variables]) => variables),
    );
  return [
    "name",
    "platform",
    "detail",
    ...Object.keys(alertVariables).filter(
      (field) =>
        fields.length > 0 &&
        fields.every((variables) => variables.includes(field as AlertVariable)),
    ),
  ] as AlertVariable[];
}

export function hasSubscriptionTier(
  settings: Pick<AlertSettings, "event" | "platform">,
): boolean {
  return (
    settings.platform === "twitch" &&
    ["subscription", "resub", "gift", "gift_received"].includes(settings.event)
  );
}

/** Platform / event changes are one draft edit, with incompatible filters removed. */
export function changeAlertSelection(
  settings: AlertSettings,
  selection: {
    platform?: SourceKind;
    event?: AlertEvent;
    sourceId?: string;
    eventType?: string;
  },
): AlertSettings {
  const next = { ...settings };
  if (selection.event !== undefined) next.event = selection.event;
  if ("platform" in selection) next.platform = selection.platform;
  if (
    !["custom", "threshold"].includes(next.event) &&
    !alertsForPlatform(next.platform).includes(next.event)
  )
    next.event = "all";
  if (!hasSubscriptionTier(next)) next.tier = undefined;
  if (next.platform !== settings.platform) delete next.sourceId;
  if (
    next.event !== settings.event ||
    next.platform !== settings.platform ||
    ("eventType" in selection && selection.eventType !== settings.eventType)
  ) {
    delete next.conditions;
    delete next.eventType;
    if (next.event !== "threshold") delete next.threshold;
  }
  if ("sourceId" in selection) next.sourceId = selection.sourceId;
  if ("eventType" in selection) next.eventType = selection.eventType;
  if (next.event === "threshold") {
    next.platform = undefined;
    delete next.sourceId;
    next.tier = undefined;
    next.threshold ??= {
      expression: "members",
      value: 100,
      repeat: "once",
      resetKey: "initial",
    };
  }
  return next;
}

export function isDefaultAlertEvent(event: string): boolean {
  return ![
    "all",
    "system",
    "gift_received",
    "threshold",
    "hype_train_progress",
    "poll_begin",
    "poll_progress",
    "poll_end",
    "prediction_begin",
    "prediction_progress",
    "prediction_lock",
    "prediction_end",
    "stream_online",
    "stream_offline",
    "channel_update",
  ].includes(event);
}
export function matchesAlert(event: Activity, settings: AlertFilter) {
  return alertMismatch(event, settings) === undefined;
}

/** The first failed rule, shared by delivery and Studio's draft explanation. */
export function alertMismatch(event: Activity, settings: AlertFilter) {
  // Bulk gifts already celebrate their recipients. A dedicated recipient layer opts in.
  if (
    settings.event === "all"
      ? !isDefaultAlertEvent(event.type)
      : settings.event !== event.type
  )
    return "event";
  if (settings.platform && settings.platform !== event.platform)
    return "platform";
  // Reward updates remain inspectable; lifecycle playback requires an explicit status condition.
  if (
    event.type === "reward" &&
    (["rejected", "canceled", "accepted"].includes(event.status ?? "") ||
      (event.status === "fulfilled" &&
        event.providerType?.endsWith(".update"))) &&
    !(settings.conditions ?? []).some(
      (condition) => condition.field === "status",
    )
  )
    return "reward-status";
  if (settings.sourceId && settings.sourceId !== event.sourceId)
    return "source";
  if (settings.eventType && settings.eventType !== event.providerType)
    return "event-type";
  if (
    settings.event === "threshold" &&
    event.thresholdKey !== thresholdIdentity(settings.threshold)
  )
    return "threshold";
  if (
    settings.tier !== undefined &&
    (event.platform !== "twitch" || event.tier !== settings.tier)
  )
    return "tier";
  if (!settings.conditions?.length) return undefined;
  const fields = activityFields(event);
  return settings.conditions.find(
    (condition) => !meetsCondition(fields[condition.field], condition),
  );
}

function meetsCondition(
  value: MetricValue | undefined,
  condition: AlertCondition,
) {
  if (value === undefined || value === null) return false;
  switch (condition.operator) {
    case "eq":
      return value === condition.value;
    case "contains":
      return (
        typeof value === "string" &&
        typeof condition.value === "string" &&
        value.toLowerCase().includes(condition.value.toLowerCase())
      );
    case "gte":
      return (
        typeof value === "number" &&
        typeof condition.value === "number" &&
        value >= condition.value
      );
    case "lte":
      return (
        typeof value === "number" &&
        typeof condition.value === "number" &&
        value <= condition.value
      );
  }
}

export function sampleAlertActivity(
  settings?: Partial<AlertSettings>,
): Activity {
  const type =
    settings?.event && settings.event !== "all"
      ? settings.event
      : "subscription";
  const platform =
    settings?.platform ??
    (
      Object.keys(alertPlatforms) as Array<NonNullable<Activity["platform"]>>
    ).find((platform) => alertsForPlatform(platform).includes(type)) ??
    "custom";
  const available = variablesForAlert({ event: type, platform });
  const has = (field: (typeof available)[number]) => available.includes(field);
  const units: Partial<Record<Activity["type"], string>> = {
    follow: "followers",
    subscription: platform === "youtube" ? "memberships" : "subscriptions",
    upgrade: "memberships",
    gift: platform === "youtube" ? "memberships" : "subscriptions",
    gift_received: platform === "youtube" ? "memberships" : "subscriptions",
    cheer: "bits",
    kicks: "kicks",
    jewels: "jewels",
    raid: "viewers",
    reward: "points",
    power_up: "bits",
    shoutout: "viewers",
  };
  return {
    id: "preview",
    type,
    name: "Alex",
    detail: "Example alert",
    createdAt: "",
    test: true,
    platform: type === "threshold" ? undefined : platform,
    origin: "test",
    thresholdKey:
      type === "threshold" ? thresholdIdentity(settings?.threshold) : undefined,
    fields:
      type === "threshold"
        ? {
            current: settings?.threshold?.value ?? 100,
            target: settings?.threshold?.value ?? 100,
          }
        : (Object.fromEntries(
            [
              ["event_level", 2],
              ["progress", 150],
              ["goal", 500],
              ["title", "Choose the next game"],
              ["category", "Just Chatting"],
              ["winning_option", "Adventure"],
              ["interaction_id", "example_poll"],
              ["option_count", 2],
              ["total_votes", 42],
              ["total_points", 1200],
              ...Array.from(
                { length: audienceInteractions.predictions.maxChoices },
                (_, index) => index + 1,
              ).flatMap((index) => [
                [
                  `option_${index}_title`,
                  index === 1 ? "Adventure" : index === 2 ? "Puzzle" : "",
                ],
                [
                  `option_${index}_votes`,
                  index === 1 ? 30 : index === 2 ? 12 : 0,
                ],
                [
                  `option_${index}_points`,
                  index === 1 ? 800 : index === 2 ? 400 : 0,
                ],
              ]),
              ["support_level", 2],
              ["amount_display", "$5.00"],
              ["sticker_id", "example_sticker"],
              ["gift_url", "/media/cat-sub.gif"],
              ["combo_count", 3],
            ].filter(([field]) => has(field as AlertVariable)),
          ) as Record<string, MetricValue>),
    sourceId: settings?.sourceId,
    providerType: settings?.eventType,
    tier: has("tier") ? (settings?.tier ?? 1) : undefined,
    level: has("level")
      ? type === "reward"
        ? "Highlight my message"
        : ["kicks", "jewels"].includes(type)
          ? "Rose"
          : "Member"
      : undefined,
    quantity: has("quantity")
      ? type === "gift"
        ? 5
        : type === "raid"
          ? 50
          : ["cheer", "kicks", "jewels", "reward"].includes(type)
            ? 100
            : 1
      : undefined,
    amount: has("amount") ? 5 : undefined,
    currency: has("currency") ? "USD" : undefined,
    months: has("months") ? 12 : undefined,
    streakMonths: has("streak_months") ? 3 : undefined,
    cumulativeGifts: has("cumulative_gifts") ? 20 : undefined,
    unit: has("unit") ? (units[type] ?? "items") : undefined,
    message: has("message") ? "Great stream!" : undefined,
    rewardId: has("reward_id") ? "example_reward" : undefined,
    status: has("status")
      ? type === "reward"
        ? platform === "twitch"
          ? "unfulfilled"
          : "pending"
        : type === "power_up"
          ? "unfulfilled"
          : type === "poll_end"
            ? "closed"
            : "active"
      : undefined,
  };
}

export type AlertFilter = Pick<
  AlertSettings,
  | "event"
  | "platform"
  | "tier"
  | "sourceId"
  | "eventType"
  | "conditions"
  | "threshold"
>;
export type AlertCondition = Schema.Schema.Type<typeof AlertConditionSchema>;
export function thresholdIdentity(
  threshold?: AlertSettings["threshold"],
): string {
  return JSON.stringify(threshold ?? null);
}
export function activityOrigin(
  event: Activity,
): NonNullable<Activity["origin"]> {
  return event.origin ?? (event.test ? "test" : "live");
}
export function activityFields(event: Activity): Record<string, MetricValue> {
  const fields = { ...event.fields };
  // Payload fields cannot establish authenticated actor or channel identity.
  delete fields.userId;
  delete fields.user_id;
  delete fields.channel_id;
  return {
    ...fields,
    ...Object.fromEntries(
      Object.entries({
        name: event.name,
        platform: event.platform,
        detail: event.detail,
        tier: event.tier,
        level: event.level,
        quantity: event.quantity,
        unit: event.unit,
        amount: event.amount,
        currency: event.currency,
        months: event.months,
        streak_months: event.streakMonths,
        cumulative_gifts: event.cumulativeGifts,
        message: event.message,
        anonymous: event.anonymous,
        user_id:
          event.actor?.provider === event.platform
            ? event.actor?.userId
            : undefined,
        channel_id: event.channelId,
        resource_id: event.resourceId,
        redemption_id: event.redemptionId,
        reward_id: event.rewardId,
        status: event.status,
      }).filter(([, value]) => value !== undefined),
    ),
  } as Record<string, MetricValue>;
}
export function validateAlertSettings(settings: AlertSettings): void {
  if (settings.sourceId && !/^[a-z][a-z0-9_]{0,39}$/.test(settings.sourceId))
    throw new Error("Invalid alert source ID");
  if (
    settings.eventType &&
    (settings.eventType.length > 120 ||
      !/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/.test(settings.eventType))
  )
    throw new Error("Invalid custom event type");
  if (
    settings.eventType &&
    (settings.platform !== "custom" ||
      (settings.event !== "custom" &&
        !customActivityTypes.some((type) => type === settings.event)))
  )
    throw new Error(
      "Source event types require a custom platform alert category",
    );
  if ((settings.conditions?.length ?? 0) > 12)
    throw new Error("Use at most 12 alert conditions");
  for (const condition of settings.conditions ?? []) {
    if (!/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/.test(condition.field))
      throw new Error("Invalid alert condition field");
    if (
      typeof condition.value === "number" &&
      !Number.isFinite(condition.value)
    )
      throw new Error("Use a finite filter value");
    if (
      ["gte", "lte"].includes(condition.operator) &&
      typeof condition.value !== "number"
    )
      throw new Error("Numeric comparisons require a number");
    if (
      condition.operator === "contains" &&
      typeof condition.value !== "string"
    )
      throw new Error("Contains requires text");
    if (typeof condition.value === "string" && condition.value.length > 2000)
      throw new Error("Filter text is too long");
  }
  if (
    (settings.conditions ?? []).some(
      (condition) =>
        condition.field === "amount" &&
        ["gte", "lte"].includes(condition.operator),
    ) &&
    !(settings.conditions ?? []).some(
      (condition) =>
        condition.field === "currency" &&
        condition.operator === "eq" &&
        typeof condition.value === "string" &&
        /^[A-Z]{3}$/.test(condition.value),
    )
  )
    throw new Error(
      "Amount comparisons require a currency condition, such as USD",
    );
  if (settings.threshold) {
    if (settings.event !== "threshold")
      throw new Error("Threshold settings require a threshold trigger");
    if (
      settings.platform ||
      settings.sourceId ||
      settings.tier ||
      settings.conditions?.length
    )
      throw new Error(
        "Threshold triggers use their expression and target instead of event filters",
      );
    parseExpression(settings.threshold.expression);
    if (
      !Number.isFinite(settings.threshold.value) ||
      Math.abs(settings.threshold.value) > 1e12 ||
      !settings.threshold.resetKey ||
      settings.threshold.resetKey.length > 100
    )
      throw new Error("Invalid threshold target or reset identity");
  } else if (settings.event === "threshold")
    throw new Error("Choose a threshold expression and target");
}
