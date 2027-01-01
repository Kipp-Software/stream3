import {
  isAutomationScalar,
  alertEvents,
  alertPlatforms,
  alertFields,
  alertTestActivity,
  projectAlertActivity,
  projectPinnedAlertActivity,
  sampleAlertActivity,
  type Activity,
  type AlertSettings,
  type AutomationInput,
  type MetricsSnapshot,
} from "@stream3/contracts";

/** Event inputs retain their identity; manual/chat/timer actions use explicit sample generation. */
export function automationAlertActivity(
  settings: AlertSettings,
  input: AutomationInput,
  metrics: MetricsSnapshot,
): Activity {
  const platform = input.fields.platform;
  if (
    input.type === "event" &&
    typeof platform === "string" &&
    Object.hasOwn(alertPlatforms, platform)
  ) {
    const type =
      platform === "custom" && input.alertProjection
        ? input.alertProjection.type
        : platform === "custom" && !Object.hasOwn(alertEvents, input.event)
          ? "custom"
          : input.event;
    if (type === "all" || !Object.hasOwn(alertEvents, type))
      throw new Error("Choose an audience event for this alert action");
    const identity = (key: string) =>
      typeof input.fields[key] === "string" && input.fields[key]
        ? input.fields[key]
        : undefined;
    const provider = platform as NonNullable<Activity["platform"]>;
    const projection =
      platform === "custom" ? input.alertProjection : undefined;
    const event: Activity = {
      id: input.id,
      originalEventId: input.id,
      type: type as Activity["type"],
      platform: provider,
      sourceId: input.source,
      actor:
        provider !== "custom" && input.userId
          ? { provider, userId: input.userId }
          : null,
      channelId: projection ? undefined : identity("channel_id"),
      resourceId: projection ? undefined : identity("resource_id"),
      redemptionId: projection ? undefined : identity("redemption_id"),
      providerType:
        typeof input.fields.providerType === "string"
          ? input.fields.providerType
          : undefined,
      name: "",
      detail: "",
      createdAt: "",
      test: true,
      origin: "test",
    };
    const values = {
      ...(Object.fromEntries(
        Object.entries(input.fields).filter(([, value]) =>
          isAutomationScalar(value),
        ),
      ) as Record<string, string | number | boolean | null>),
      ...(Object.hasOwn(input.fields, "rewardId") &&
      isAutomationScalar(input.fields.rewardId)
        ? {
            reward_id: input.fields.rewardId as
              | string
              | number
              | boolean
              | null,
          }
        : {}),
    };
    return projection
      ? projectPinnedAlertActivity(event, values, projection)
      : projectAlertActivity(event, values, metrics);
  }
  const effective = {
    ...settings,
    platform: sampleAlertActivity(settings).platform,
  };
  const fields = Object.fromEntries(
    alertFields(effective, metrics).flatMap(({ name }) => {
      const key =
        name === "reward_id" && Object.hasOwn(input.fields, "rewardId")
          ? "rewardId"
          : name;
      return Object.hasOwn(input.fields, key) &&
        isAutomationScalar(input.fields[key])
        ? [[name, input.fields[key] as string | number | boolean | null]]
        : [];
    }),
  );
  return alertTestActivity(effective, fields, metrics);
}
