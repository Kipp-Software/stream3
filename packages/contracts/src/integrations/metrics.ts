import * as Schema from "effect/Schema";
import {
  CustomEventDefinitionSchema,
  validateCustomEvents,
} from "../media/custom-alerts";
import { parseMetricSample } from "./custom-metrics";
import { YoutubeModerationIdentitySchema } from "../youtube/youtube-moderation";

export const SourceKindSchema = Schema.Literals([
  "twitch",
  "youtube",
  "kick",
  "custom",
]);
export type SourceKind = Schema.Schema.Type<typeof SourceKindSchema>;
export const SourceConfigSchema = Schema.Struct({
  id: Schema.String,
  kind: SourceKindSchema,
  enabled: Schema.Boolean,
  transport: Schema.Literals(["poll", "push"]),
  accountId: Schema.String,
  resourceId: Schema.optional(Schema.String),
  url: Schema.optional(Schema.String),
  sample: Schema.optional(Schema.String),
  eventDefinitions: Schema.optional(Schema.Array(CustomEventDefinitionSchema)),
  intervalMs: Schema.Number,
  // Endpoint capabilities are opt-in: lack of membership permission must not stop viewer metrics.
  capabilities: Schema.Array(
    Schema.Literals([
      "channel",
      "viewers",
      "followers",
      "subscriptions",
      "members",
    ]),
  ),
});
export type SourceConfig = Schema.Schema.Type<typeof SourceConfigSchema>;
export type SourceHealth = {
  status:
    | "disabled"
    | "disconnected"
    | "connecting"
    | "connected"
    | "degraded"
    | "auth-required";
  error: string | null;
  updatedAt: number;
};
export type MetricValue = number | string | boolean | null;
export type MetricDefinition = {
  key: string;
  label: string;
  type: "number" | "string" | "boolean";
  semantics: "gauge" | "counter" | "field";
  unit: string;
};
export type MetricReading = MetricDefinition & {
  sourceId: string;
  value: MetricValue;
  observedAt: number;
  receivedAt: number;
  staleAfterMs: number;
  status: "fresh" | "stale" | "unavailable";
  origin: "api" | "event" | "manual";
};
export const VariableSchema = Schema.Struct({
  name: Schema.String,
  expression: Schema.String,
  missing: Schema.Literals(["unknown", "zero"]),
});
export type VariableDefinition = Schema.Schema.Type<typeof VariableSchema>;
export type VariableValue = {
  value: MetricValue;
  status: "fresh" | "stale" | "unavailable";
  error: string | null;
};
export type MetricsSnapshot = {
  sources: (SourceConfig & SourceHealth)[];
  metrics: Record<string, MetricReading>;
  definitions: VariableDefinition[];
  variables: Record<string, VariableValue>;
};
export const BindingSchema = Schema.Struct({
  expression: Schema.String,
  target: Schema.optional(Schema.Number),
});
export type MetricBinding = Schema.Schema.Type<typeof BindingSchema>;
export const metricKeyPattern = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/;
export function validateSource(input: unknown): SourceConfig {
  const source = Schema.decodeUnknownSync(SourceConfigSchema)(input);
  if (source.eventDefinitions) {
    if (source.kind !== "custom")
      throw new Error("Only custom sources define events");
    validateCustomEvents(source.eventDefinitions);
  }
  if (source.sample !== undefined) {
    if (source.kind !== "custom")
      throw new Error("Only custom sources accept sample JSON");
    parseMetricSample(source.sample);
  }
  if (
    !/^[a-z][a-z0-9_]{0,39}$/.test(source.id) ||
    (source.kind === "youtube"
      ? [source.accountId, source.resourceId].some(
          (value) =>
            value !== undefined &&
            value !== "" &&
            !Schema.is(YoutubeModerationIdentitySchema)(value),
        )
      : source.accountId.length > 120 ||
        (source.resourceId?.length ?? 0) > 120) ||
    !Number.isInteger(source.intervalMs) ||
    source.intervalMs < 10000 ||
    source.intervalMs > 3600000
  )
    throw new Error(
      "Invalid source ID, account, or polling interval (10 seconds–1 hour)",
    );
  if (
    source.enabled &&
    source.transport === "poll" &&
    source.kind !== "custom" &&
    !source.accountId
  )
    throw new Error("A platform account ID is required for polling");
  if (
    source.enabled &&
    source.kind === "custom" &&
    source.transport === "poll"
  ) {
    const url = new URL(source.url ?? "");
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.hash ||
      url.search ||
      url.href.length > 4096
    )
      throw new Error(
        "Custom sources require an HTTP(S) URL without credentials, query, or fragment",
      );
  } else if (
    source.url &&
    (source.kind !== "custom" || source.transport !== "poll")
  )
    throw new Error("Only custom polling sources accept a URL");
  const capabilities: Record<SourceKind, string[]> = {
    twitch: ["channel", "viewers", "followers", "subscriptions"],
    youtube: ["channel", "viewers", "members"],
    kick: ["channel", "viewers", "subscriptions"],
    custom: [],
  };
  if (
    source.capabilities.some(
      (capability) => !capabilities[source.kind].includes(capability),
    )
  )
    throw new Error("This source does not support the selected capability");
  if (
    source.kind === "youtube" &&
    source.enabled &&
    source.transport === "poll" &&
    source.capabilities.includes("viewers") &&
    !source.resourceId
  )
    throw new Error("YouTube viewer metrics require a video ID");
  return source;
}
export const defaultSources: SourceConfig[] = ["twitch", "youtube", "kick"].map(
  (kind) => ({
    id: kind,
    kind: kind as SourceKind,
    enabled: false,
    transport: "poll",
    accountId: "",
    intervalMs: 60000,
    capabilities: ["channel", "viewers"],
  }),
);
export const defaultVariables: VariableDefinition[] = [
  {
    name: "members",
    expression: "twitch.subscriptions + youtube.members + kick.subscriptions",
    missing: "unknown",
  },
  {
    name: "followers",
    expression: "twitch.followers + youtube.subscribers + kick.followers",
    missing: "unknown",
  },
  {
    name: "viewers",
    expression: "twitch.viewers + youtube.viewers + kick.viewers",
    missing: "unknown",
  },
];
export const platformMetrics: Record<
  Exclude<SourceKind, "custom">,
  MetricDefinition[]
> = {
  twitch: [
    ["subscriptions", "Active subscriptions", "count"],
    ["subscription_points", "Subscription points", "points"],
    ["followers", "Followers", "count"],
    ["viewers", "Concurrent viewers", "count"],
  ].map(([key, label, unit]) => ({
    key,
    label,
    unit,
    type: "number",
    semantics: "gauge",
  })),
  youtube: [
    ["members", "Active paid members", "count"],
    ["subscribers", "Channel subscribers (rounded by YouTube)", "count"],
    ["views", "Channel views", "count"],
    ["videos", "Channel videos", "count"],
    ["viewers", "Concurrent viewers", "count"],
    ["video_views", "Video views", "count"],
    ["likes", "Video likes", "count"],
    ["comments", "Video comments", "count"],
  ].map(([key, label, unit]) => ({
    key,
    label,
    unit,
    type: "number",
    semantics: "gauge",
  })),
  kick: [
    ["followers", "Followers (bridge or manual total)", "count"],
    ["subscriptions", "Active subscriptions", "count"],
    ["gifted_subscriptions", "Active gifted subscriptions", "count"],
    ["canceled_subscriptions", "Canceled subscriptions", "count"],
    ["viewers", "Concurrent viewers", "count"],
  ].map(([key, label, unit]) => ({
    key,
    label,
    unit,
    type: "number",
    semantics: "gauge",
  })),
};
for (const kind of ["twitch", "youtube", "kick"] as const)
  platformMetrics[kind].push(
    {
      key: "title",
      label: "Stream title",
      type: "string",
      semantics: "field",
      unit: "",
    },
    {
      key: "category",
      label: "Category",
      type: "string",
      semantics: "field",
      unit: "",
    },
    {
      key: "is_live",
      label: "Live",
      type: "boolean",
      semantics: "field",
      unit: "",
    },
  );

for (const [key, label] of [
  ["category_id", "Category ID"],
  ["category_thumbnail", "Category thumbnail"],
  ["started_at", "Stream start time"],
  ["broadcaster_username", "Broadcaster name"],
  ["broadcaster_profile_image", "Broadcaster profile image"],
] as const)
  platformMetrics.kick.push({
    key,
    label,
    type: "string",
    semantics: "field",
    unit: "",
  });
