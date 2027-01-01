import { randomUUID } from "node:crypto";
import type { YoutubeBroadcastState } from "./metrics/youtube-broadcasts.ts";
import type { YoutubePollState } from "./metrics/youtube-polls.ts";
import type { YoutubeSubscriberState } from "./youtube-subscribers.ts";
import type { KickMetadataState } from "./metrics/kick-metadata.ts";
import {
  integer,
  index,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import type {
  TwitchChatSettingsSnapshot,
  TwitchLatestSubscriberObservation,
  TwitchSubCounterState,
  TwitchPyramidState,
  TwitchGiftBatchRecipients,
  FirstWordsStatus,
  Activity,
  AutomationSaved,
  AutomationInput,
  AutomationPlanStep,
  AutomationRun,
  SourceConfig,
  SourceHealth,
  MetricReading,
  validateVariables,
} from "@stream3/contracts";

export const externalMessages = sqliteTable("external_messages", {
  id: text().primaryKey(),
  json: text({ mode: "json" }).$type<Activity>().notNull(),
});
export const activities = sqliteTable("activities", {
  id: text().primaryKey(),
  created: text().notNull(),
  json: text({ mode: "json" }).$type<Activity>().notNull(),
});
export const retiredChatActivities = sqliteTable("retired_chat_activities", {
  id: text()
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
});
export const metricSources = sqliteTable("metric_sources", {
  id: text().primaryKey(),
  kickMetadata: text("kick_metadata", {
    mode: "json",
  }).$type<KickMetadataState>(),
  json: text({ mode: "json" }).$type<SourceConfig & SourceHealth>().notNull(),
});
export const metrics = sqliteTable("metrics", {
  key: text().primaryKey(),
  json: text({ mode: "json" }).$type<MetricReading>().notNull(),
});
export const variables = sqliteTable("variables", {
  id: integer().primaryKey(),
  json: text({ mode: "json" })
    .$type<ReturnType<typeof validateVariables>>()
    .notNull(),
});
/** Distinguishes bounded raw-message proof inside the shared receipt owner. */
export const youtubeChatMessageReceiptPrefix = "youtube-message:";
export const youtubeSubscriberReceiptPrefix = "youtube-subscriber:";
export const metricReceipts = sqliteTable(
  "metric_receipts",
  {
    source: text().notNull(),
    id: text().notNull(),
    received: integer().notNull(),
    fingerprint: text(),
  },
  (table) => [primaryKey({ columns: [table.source, table.id] })],
);
export const twitchLatestSubscribers = sqliteTable(
  "twitch_latest_subscribers",
  {
    accountId: text("account_id").primaryKey(),
    json: text({ mode: "json" })
      .$type<TwitchLatestSubscriberObservation>()
      .notNull(),
  },
);
export const twitchSubCounters = sqliteTable("twitch_sub_counters", {
  accountId: text("account_id").primaryKey(),
  json: text({ mode: "json" }).$type<TwitchSubCounterState>().notNull(),
});
export const twitchPyramidAccounts = sqliteTable("twitch_pyramid_accounts", {
  accountId: text("account_id").primaryKey(),
  json: text({ mode: "json" }).$type<TwitchPyramidState>().notNull(),
  attempt: text({ mode: "json" }).$type<unknown>(),
});
export const twitchPyramidUsers = sqliteTable(
  "twitch_pyramid_users",
  {
    accountId: text("account_id")
      .notNull()
      .references(() => twitchPyramidAccounts.accountId),
    userId: text("user_id").notNull(),
    successes: integer().notNull(),
    broken: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.userId] })],
);
/** Bounded identity/counting proof, retained while the original gift remains eligible. */
export const youtubeGiftObservations = sqliteTable(
  "youtube_gift_observations",
  {
    id: text().primaryKey(),
    accountId: text().notNull(),
    liveChatId: text().notNull(),
    messageId: text().notNull(),
    publishedAt: integer().notNull(),
    authorId: text(),
    canonical: integer({ mode: "boolean" }).notNull(),
  },
);
export const youtubeGiftVersions = sqliteTable("youtube_gift_versions", {
  id: text().primaryKey(),
  giftId: text().notNull(),
  publishedAt: integer().notNull(),
  fingerprint: text().notNull(),
});
export const youtubeBroadcastAccounts = sqliteTable(
  "youtube_broadcast_accounts",
  {
    accountId: text().primaryKey(),
    json: text({ mode: "json" }).$type<YoutubeBroadcastState>().notNull(),
  },
);
export const youtubeSubscriberAccounts = sqliteTable(
  "youtube_subscriber_accounts",
  {
    accountId: text().primaryKey(),
    json: text({ mode: "json" }).$type<YoutubeSubscriberState>().notNull(),
  },
);
export const youtubeBroadcastFrames = sqliteTable("youtube_broadcast_frames", {
  id: text().primaryKey(),
  fingerprint: text().notNull(),
  receivedAt: integer().notNull(),
});
export const youtubePollObservations = sqliteTable(
  "youtube_poll_observations",
  {
    id: text().primaryKey(),
    terminal: integer({ mode: "boolean" }).notNull(),
    lastObservedAt: integer().notNull(),
    json: text({ mode: "json" }).$type<YoutubePollState>().notNull(),
  },
);
export const youtubePollDeliveries = sqliteTable("youtube_poll_deliveries", {
  id: text().primaryKey(),
  pollId: text().notNull(),
  observedAt: integer().notNull(),
  fingerprint: text().notNull(),
});
export const latestCustomEvents = sqliteTable("latest_custom_events", {
  source: text()
    .primaryKey()
    .references(() => metricSources.id, { onDelete: "cascade" }),
  id: text().notNull(),
  type: text().notNull(),
  json: text({ mode: "json" }).$type<unknown>().notNull(),
  received: integer().notNull(),
});
export const metricEvents = sqliteTable(
  "metric_events",
  {
    source: text().notNull(),
    id: text().notNull(),
    type: text().notNull(),
    json: text({ mode: "json" }).$type<unknown>().notNull(),
    received: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.source, table.id] })],
);
export const kickFollowSeen = sqliteTable(
  "kick_follow_seen",
  {
    accountId: text().notNull(),
    userId: text().notNull(),
    epoch: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.userId] })],
);
export const alertThresholds = sqliteTable("alert_thresholds", {
  identity: text().primaryKey(),
  above: integer({ mode: "boolean" }).notNull(),
  fired: integer({ mode: "boolean" }).notNull(),
});

export const automationDefinitions = sqliteTable("automation_definitions", {
  id: text().primaryKey(),
  json: text({ mode: "json" }).$type<AutomationSaved>().notNull(),
  deployed: text({ mode: "json" }).$type<
    {
      step: AutomationPlanStep;
      source: NonNullable<AutomationRun["sources"]>[number];
    }[]
  >(),
});
export const automationInputReceipts = sqliteTable(
  "automation_input_receipts",
  {
    source: text().notNull(),
    id: text().notNull(),
    fingerprint: text().notNull(),
    received: integer().notNull(),
    kind: text({ enum: ["durable", "chat"] })
      .notNull()
      .default("durable"),
  },
  (table) => [
    primaryKey({ columns: [table.source, table.id] }),
    index("automation_input_receipts_kind_received").on(
      table.kind,
      table.received,
    ),
  ],
);

export const automationEventIntents = sqliteTable("automation_event_intents", {
  sequence: integer().primaryKey({ autoIncrement: true }),
  bytes: integer().notNull(),
  payload: text({ mode: "json" })
    .$type<{
      definition: AutomationSaved;
      triggerIndex: number;
      input: AutomationInput;
      plan: NonNullable<typeof automationDefinitions.$inferSelect.deployed>;
      acceptedAt: number;
      bypassQueue?: boolean;
      dependencies: AutomationRun["dependencies"];
    }>()
    .notNull(),
});

export const firstWordsAccounts = sqliteTable(
  "automation_first_words_accounts",
  {
    provider: text().notNull(),
    accountId: text().notNull(),
    epoch: text().notNull(),
    startedAt: integer().notNull(),
    resetAt: integer(),
    viewerCount: integer().notNull().default(0),
    ruleRevision: text()
      .notNull()
      .$defaultFn(() => randomUUID()),
    resetAfterHours: integer(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.accountId] })],
);
export const firstWordsSeen = sqliteTable(
  "automation_first_words_seen",
  {
    provider: text().notNull(),
    accountId: text().notNull(),
    epoch: text().notNull(),
    userId: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.accountId, t.epoch, t.userId] }),
  ],
);

export const firstWordsLifecycle = sqliteTable(
  "automation_first_words_lifecycle",
  {
    id: integer().primaryKey(),
    runId: text(),
    state: text({ enum: ["running", "stopped", "restored"] }).notNull(),
    stoppedAt: integer(),
    startup: text({ mode: "json" }).$type<FirstWordsStatus["startup"]>(),
  },
);

export const twitchChatSettingsState = sqliteTable(
  "twitch_chat_settings_state",
  {
    id: integer().primaryKey(),
    accountId: text().notNull(),
    epoch: text().notNull(),
    snapshot: text({ mode: "json" })
      .$type<TwitchChatSettingsSnapshot>()
      .notNull(),
  },
);

export const hypeTrainObservations = sqliteTable(
  "twitch_hype_train_observations",
  {
    accountId: text().notNull(),
    trainId: text().notNull(),
    highWater: integer().notNull(),
    terminal: integer({ mode: "boolean" }).notNull(),
    retainedAt: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.trainId] })],
);
export const hypeTrainGeneration = sqliteTable("twitch_hype_train_generation", {
  id: integer().primaryKey(),
  accountId: text().notNull(),
  generation: text().notNull(),
});

export const twitchChannelMetadataState = sqliteTable(
  "twitch_channel_metadata_state",
  {
    id: integer().primaryKey(),
    accountId: text().notNull(),
    epoch: text().notNull(),
    title: text().notNull(),
    categoryId: text().notNull(),
    categoryName: text().notNull(),
    boxArt: text().notNull(),
  },
);

export const twitchGiftBatches = sqliteTable(
  "twitch_gift_batches",
  {
    receiver: text().notNull(),
    origin: text().notNull(),
    batchId: text().notNull(),
    total: integer().notNull(),
    tier: text().notNull(),
    actorId: text(),
    anonymous: integer({ mode: "boolean" }).notNull(),
    received: integer().notNull(),
    conflicted: integer({ mode: "boolean" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.receiver, table.origin, table.batchId] }),
    index("twitch_gift_batches_age").on(
      table.received,
      table.receiver,
      table.origin,
      table.batchId,
    ),
  ],
);

/** Optional native complete-set observations share the retained batch lifetime. */
export const twitchGiftBatchRecipients = sqliteTable(
  "twitch_gift_batch_recipients",
  {
    receiver: text().notNull(),
    origin: text().notNull(),
    batchId: text().notNull(),
    recipients: text({ mode: "json" })
      .$type<TwitchGiftBatchRecipients>()
      .notNull(),
    overLimit: integer({ mode: "boolean" }).notNull(),
    conflicted: integer({ mode: "boolean" }).notNull(),
    completed: integer({ mode: "boolean" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.receiver, table.origin, table.batchId] }),
  ],
);
