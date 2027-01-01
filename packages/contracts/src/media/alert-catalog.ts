import {
  alertEventLabel,
  alertProjectionFieldTypes,
  type AlertProjection,
  isDefaultAlertEvent,
  alertsForPlatform,
  alertVariables,
  variablesForAlert,
  activityFields,
  sampleAlertActivity,
  validateAlertSettings,
  type Activity,
  type AlertSettings,
  type AlertVariable,
} from "./alerts";
import { alertProviderEvents } from "./alert-providers";
import {
  customAlertProjection,
  type CustomEventDefinition,
} from "./custom-alerts";
import { parseMetricSample } from "../integrations/custom-metrics";
import type {
  MetricsSnapshot,
  MetricValue,
  SourceKind,
} from "../integrations/metrics";
export type AlertField = {
  name: string;
  label: string;
  type: "number" | "string" | "boolean";
  optional: boolean;
  example?: MetricValue;
};
export type AlertDefinition = {
  key: string;
  event: AlertSettings["event"];
  platform?: SourceKind;
  sourceId?: string;
  eventType?: string;
  label: string;
  description: string;
  aliases: string;
  fields: AlertField[];
  requiredScopeGroups?: readonly (readonly string[])[];
};
const numeric = new Set([
  "tier",
  "quantity",
  "amount",
  "months",
  "streak_months",
  "cumulative_gifts",
  "current",
  "target",
  "event_level",
  "progress",
  "goal",
  "support_level",
  "combo_count",
  "option_count",
  "total_votes",
  "total_points",
]);
const alertDescriptions: Partial<Record<AlertSettings["event"], string>> = {
  follow: "A viewer follows the channel.",
  subscription: "A viewer becomes a subscriber or paid member.",
  resub: "A subscription renews or a member shares a milestone.",
  upgrade: "A member upgrades their membership level.",
  gift: "A viewer purchases a batch of gift subscriptions or memberships.",
  cheer: "A viewer cheers with Bits.",
  super_chat: "A viewer sends a paid highlighted chat message.",
  super_sticker: "A viewer sends a paid sticker.",
  kicks: "A viewer sends a gift using Kicks.",
  jewels: "A viewer sends a gift using Jewels.",
  raid: "Another channel brings its viewers to your stream.",
  reward:
    "A viewer redeems channel points. Filter status to handle lifecycle updates.",
  tip: "An integration reports a tip with amount and currency.",
  power_up: "A viewer redeems a custom Power-up with Bits.",
  hype_train_begin: "A Hype Train starts on your channel.",
  hype_train_progress:
    "A Hype Train advances. Frequent updates require this explicit trigger.",
  hype_train_end: "A Hype Train finishes on your channel.",
  poll_begin: "A poll opens for voting.",
  poll_progress: "Poll votes change. Select explicitly for live updates.",
  poll_end: "A poll closes; results are included when available.",
  prediction_begin: "A prediction opens for participation.",
  prediction_progress: "Prediction participation changes.",
  prediction_lock: "A prediction closes to new participation.",
  prediction_end: "A prediction resolves or is canceled.",
  charity: "A viewer donates to a charity campaign.",
  shoutout: "Another broadcaster gives your channel a shoutout.",
  stream_online: "The channel starts a livestream.",
  stream_offline: "The channel ends a livestream.",
  channel_update: "The channel's title or category changes.",
};
export function alertFields(
  settings: Pick<
    AlertSettings,
    "event" | "platform" | "sourceId" | "eventType"
  >,
  metrics?: MetricsSnapshot,
): AlertField[] {
  const platforms: SourceKind[] = settings.platform
    ? [settings.platform]
    : ["twitch", "youtube", "kick", "custom"];
  const choices = platforms.flatMap((platform) =>
    (settings.event === "all"
      ? alertsForPlatform(platform).filter(isDefaultAlertEvent)
      : [settings.event]
    ).map((event) => variablesForAlert({ platform, event })),
  );
  const names = [...new Set(choices.flat())];
  const sample = activityFields(sampleAlertActivity(settings));
  if (settings.event === "custom") names.push("name", "detail", "message");
  const fields: AlertField[] = [...new Set(names)].map((name) => ({
    name,
    label: alertVariables[name],
    type:
      numeric.has(name) || /^option_\d+_(votes|points)$/.test(name)
        ? "number"
        : name === "anonymous"
          ? "boolean"
          : "string",
    optional: !["name", "platform", "detail"].includes(name),
    example: sample[name],
  }));
  if (settings.event === "threshold") return fields;
  if (settings.platform === "custom" || !settings.platform) {
    const definitions =
      metrics?.sources
        .filter(
          (source) =>
            source.kind === "custom" &&
            (!settings.sourceId || source.id === settings.sourceId),
        )
        .flatMap((source) => source.eventDefinitions ?? [])
        .filter(
          (definition) =>
            definition.intake !== "chat" &&
            (!settings.eventType || definition.type === settings.eventType) &&
            (settings.event === "all" ||
              (definition.activityType ?? "custom") === settings.event),
        ) ?? [];
    for (const definition of definitions)
      for (const [target, key] of Object.entries(definition.mapping)) {
        const name = target === "rewardId" ? "reward_id" : target;
        if (!fields.some((field) => field.name === name)) {
          const type = parseMetricSample(definition.sample).find(
            (field) => field.key === key,
          )!.type;
          fields.push({
            name,
            label: alertVariables[name as AlertVariable] ?? name,
            type,
            optional: name !== "name",
          });
        }
      }
    for (const definition of definitions)
      for (const field of parseMetricSample(definition.sample))
        if (!fields.some((item) => item.name === field.key))
          fields.push({
            name: field.key,
            label: field.path.join(" → "),
            type: field.type,
            optional: true,
          });
  }
  return fields;
}
export function alertCatalog(metrics?: MetricsSnapshot): AlertDefinition[] {
  const result: AlertDefinition[] = [
    {
      key: "all",
      event: "all",
      label: "Any event",
      description:
        "Audience activity across sources. Gift recipients, progress, operational events and thresholds require explicit selection.",
      aliases: "all any",
      fields: alertFields({ event: "all" }, metrics),
    },
  ];
  for (const event of alertsForPlatform().filter(
    (event) => event !== "all" && event !== "custom",
  ))
    result.push({
      key: `any:${event}`,
      event,
      label: alertEventLabel(event),
      description: "Across matching platforms and sources.",
      aliases: event,
      fields: alertFields({ event }, metrics),
    });
  for (const platform of ["twitch", "youtube", "kick", "custom"] as const)
    for (const event of alertsForPlatform(platform).filter(
      (event) => event !== "all" && event !== "custom",
    ))
      result.push({
        key: `${platform}:${event}`,
        platform,
        event,
        label: alertEventLabel(event, platform),
        description:
          event === "gift_received"
            ? "Celebrate individual recipients separately from the gift batch."
            : (alertDescriptions[event] ??
              "Audience activity from this source."),
        aliases: `${event} ${["subscription", "resub", "gift", "upgrade"].includes(event) ? "sub member membership subscriber" : ""} ${["tip", "super_chat", "super_sticker", "cheer", "kicks", "jewels"].includes(event) ? "donation support money" : ""}`,
        fields: alertFields({ platform, event }, metrics),
        requiredScopeGroups: alertProviderEvents
          .filter((item) => item.platform === platform && item.event === event)
          .flatMap((item) =>
            item.scopeAlternatives
              ? [item.scopeAlternatives]
              : item.scope
                ? [[item.scope]]
                : [],
          ),
      });
  for (const source of metrics?.sources ?? [])
    for (const definition of source.eventDefinitions ?? []) {
      if (definition.intake === "chat") continue;
      result.push({
        key: `${source.id}:${definition.type}`,
        event: definition.activityType ?? "custom",
        platform: "custom",
        sourceId: source.id,
        eventType: definition.type,
        label: definition.label,
        description: definition.type,
        aliases: `${source.id} ${definition.type}`,
        fields: alertFields(
          {
            event: definition.activityType ?? "custom",
            platform: "custom",
            sourceId: source.id,
            eventType: definition.type,
          },
          metrics,
        ),
      });
    }
  result.push({
    key: "threshold",
    event: "threshold",
    label: "Variable threshold",
    description:
      "Celebrate when a fresh numeric expression crosses its target.",
    aliases: "goal milestone target metric variable",
    fields: alertFields({ event: "threshold" }),
  });
  return result;
}
/** Only payload fields advertised by the selected definition can enter simulated activity. */
export function alertTestActivity(
  settings: Partial<AlertSettings>,
  input: unknown = {},
  metrics?: MetricsSnapshot,
): Activity {
  if (settings.sourceId !== undefined && typeof settings.sourceId !== "string")
    throw new Error("Invalid alert source ID");
  if (
    settings.eventType !== undefined &&
    typeof settings.eventType !== "string"
  )
    throw new Error("Invalid custom event type");
  validateAlertSettings({
    event: settings.event ?? "subscription",
    platform: settings.platform,
    sourceId: settings.sourceId,
    eventType: settings.eventType,
    threshold: settings.threshold,
    confetti: false,
    holdMs: 1000,
  });
  const event = sampleAlertActivity(settings);
  if (settings.platform === "custom" && settings.eventType) {
    if (
      !metrics?.sources.some(
        (source) =>
          source.id === settings.sourceId &&
          source.eventDefinitions?.some(
            (definition) =>
              definition.intake !== "chat" &&
              definition.type === settings.eventType &&
              (definition.activityType ?? "custom") === settings.event,
          ),
      )
    )
      throw new Error("Choose a registered custom event");
    event.providerType = settings.eventType;
  }
  event.sourceId = settings.sourceId;
  event.origin = "test";
  const fields = alertFields(
    {
      event: event.type === "system" ? "all" : event.type,
      platform: event.platform,
      sourceId: settings.sourceId,
      eventType: settings.eventType,
    },
    metrics,
  );
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Test fields must be an object");
  const values = { ...activityFields(event) };
  for (const [name, value] of Object.entries(input)) {
    validateAlertField(fields, name, value);
    values[name] = value as MetricValue;
  }
  const customDefinition = metrics?.sources
    .find((source) => source.id === settings.sourceId)
    ?.eventDefinitions?.find(
      (definition) => definition.type === settings.eventType,
    );
  if (customDefinition) {
    event.alertProjection = customAlertProjection(customDefinition);
    values.detail = customDefinition.label;
    for (const field of parseMetricSample(customDefinition.sample))
      if (!Object.hasOwn(values, field.key))
        values[field.key] =
          field.type === "number"
            ? 1
            : field.type === "boolean"
              ? false
              : field.key.includes("currency")
                ? "USD"
                : "Example";
    for (const [target, key] of Object.entries(customDefinition.mapping)) {
      const name = target === "rewardId" ? "reward_id" : target;
      if (
        target === "currency" &&
        !Object.hasOwn(input, name) &&
        !Object.hasOwn(input, key)
      )
        values[key] = "USD";
      if (
        Object.hasOwn(input, name) &&
        Object.hasOwn(input, key) &&
        values[name] !== values[key]
      )
        throw new Error(`Conflicting test fields: ${name} and ${key}`);
      if (Object.hasOwn(input, name)) values[key] = values[name];
      else values[name] = values[key];
    }
  }
  return applyAlertValues(
    event,
    values,
    fields,
    canonicalCustomFields(customDefinition),
  );
}

/** Live payload projection uses the concrete event, without sample values or routing fields. */
export function projectAlertActivity(
  event: Activity,
  input: Record<string, MetricValue>,
  metrics?: MetricsSnapshot,
): Activity {
  if (event.alertProjection)
    return projectPinnedAlertActivity(event, input, event.alertProjection);
  const fields = alertFields(
    {
      event: event.type === "system" ? "all" : event.type,
      platform: event.platform,
      sourceId: event.sourceId,
      eventType: event.platform === "custom" ? event.providerType : undefined,
    },
    metrics,
  );
  const values = Object.fromEntries(
    fields.flatMap(({ name }) =>
      Object.hasOwn(input, name) ? [[name, input[name]]] : [],
    ),
  );
  for (const [name, value] of Object.entries(values))
    validateAlertField(fields, name, value);
  const definition =
    event.platform === "custom"
      ? metrics?.sources
          .find((source) => source.id === event.sourceId)
          ?.eventDefinitions?.find(
            (definition) => definition.type === event.providerType,
          )
      : undefined;
  return applyAlertValues(
    event,
    values,
    fields,
    canonicalCustomFields(definition),
  );
}

/** Reconstruction uses admitted presentation ownership, never mutable source definitions. */
export function projectPinnedAlertActivity(
  event: Activity,
  input: Record<string, MetricValue>,
  projection: AlertProjection,
): Activity {
  if (
    Object.keys(input).length > 64 ||
    Object.keys(input).some((key) => key.length > 100)
  )
    throw new Error(
      "Alert projection supports at most 64 fields with 100-character names",
    );
  const canonical = new Set<string>(projection.canonicalFields);
  const fields: AlertField[] = Object.entries(input).map(([name, value]) => ({
    name,
    label: name,
    optional: true,
    type: canonical.has(name)
      ? alertProjectionFieldTypes[
          name as keyof typeof alertProjectionFieldTypes
        ]
      : value === null
        ? "string"
        : (typeof value as "string" | "number" | "boolean"),
  }));
  for (const [name, value] of Object.entries(input))
    validateAlertField(fields, name, value);
  return applyAlertValues(
    { ...event, type: projection.type, alertProjection: projection },
    input,
    fields,
    canonical,
  );
}

function validateAlertField(
  fields: readonly AlertField[],
  name: string,
  value: unknown,
) {
  const field = fields.find((field) => field.name === name);
  if (
    !field ||
    (value !== null &&
      !["string", "number", "boolean"].includes(typeof value)) ||
    (value !== null &&
      (typeof value !== field.type ||
        (typeof value === "number" && !Number.isFinite(value))))
  )
    throw new Error(`Invalid test field: ${name}`);
  if (typeof value === "string" && value.length > 2000)
    throw new Error("Test text must be at most 2,000 characters");
}

// A custom payload spelling alone does not opt into standard alert semantics.
function canonicalCustomFields(definition: CustomEventDefinition | undefined) {
  return definition
    ? new Set(customAlertProjection(definition).canonicalFields)
    : undefined;
}

function applyAlertValues(
  event: Activity,
  values: Record<string, MetricValue>,
  fields: readonly AlertField[],
  canonicalFields?: ReadonlySet<string>,
): Activity {
  const canonical = (name: string) =>
    !canonicalFields || canonicalFields.has(name);
  if (
    canonical("amount") &&
    values.amount !== undefined &&
    values.amount !== null &&
    (Number(values.amount) <= 0 ||
      !/^[A-Z]{3}$/.test(String(values.currency ?? "")))
  )
    throw new Error("Money tests require a positive amount and ISO currency");
  for (const name of [
    "quantity",
    "months",
    "streak_months",
    "cumulative_gifts",
  ])
    if (
      canonical(name) &&
      values[name] != null &&
      (!Number.isSafeInteger(values[name]) || Number(values[name]) < 0)
    )
      throw new Error(`${name} requires a nonnegative whole number`);
  const giftQuantity = Object.hasOwn(values, "quantity")
    ? values.quantity
    : event.quantity;
  if (
    event.type === "gift" &&
    (!Number.isSafeInteger(giftQuantity) || Number(giftQuantity) <= 0)
  )
    throw new Error("Gift events require a positive whole quantity");
  const map: Record<string, keyof Activity> = {
    streak_months: "streakMonths",
    cumulative_gifts: "cumulativeGifts",
    reward_id: "rewardId",
    channel_id: "channelId",
    resource_id: "resourceId",
    redemption_id: "redemptionId",
  };
  const output = { ...event, fields: { ...values } } as Activity &
    Record<string, unknown>;
  const standardFields = new Set([
    "name",
    "detail",
    "tier",
    "level",
    "quantity",
    "unit",
    "amount",
    "currency",
    "months",
    "message",
    "anonymous",
    "status",
    ...Object.keys(map),
  ]);
  for (const field of fields)
    if (
      canonical(field.name) &&
      standardFields.has(field.name) &&
      Object.hasOwn(values, field.name)
    ) {
      (output as Record<string, unknown>)[map[field.name] ?? field.name] =
        values[field.name] ?? undefined;
      // Canonical values have one owner; clearing them must not resurrect a preview copy.
      delete output.fields![field.name];
    }
  if (!output.name?.trim()) throw new Error("Enter a test name");
  return output;
}
