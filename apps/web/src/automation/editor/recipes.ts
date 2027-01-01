import {
  parseAutomation,
  type ApiOutput,
  type AutomationDefinition,
  type AutomationFields,
  type AccountProvider,
} from "@stream3/contracts";

export const automationRecipes = [
  {
    id: "reward",
    name: "Reward effect",
    detail: "Channel reward → overlay",
    icon: "sparkles",
  },
  {
    id: "raid",
    name: "Raid welcome",
    detail: "Raid → overlay + chat",
    icon: "users",
  },
  {
    id: "brb",
    name: "Moderator BRB",
    detail: "Command → scene + mute",
    icon: "coffee",
  },
  {
    id: "roll",
    name: "Roll once per stream",
    detail: "Viewer command → remembered percentage",
    icon: "users",
  },
] as const;
export type RecipeKind = (typeof automationRecipes)[number]["id"];
export type RecipeCatalog = ApiOutput<"/api/automations/catalog">;
export type RecipeReward = { id: string; title: string; enabled: boolean };
type RecipeCommon = {
  name: string;
  provider: AccountProvider;
  message: string;
};
export type RecipeSetup = RecipeCommon &
  (
    | { kind: "reward"; eventKey: string; alertKey: string; rewardId: string }
    | { kind: "raid"; eventKey: string; alertKey: string }
    | { kind: "roll"; command: string; minimum: string; maximum: string }
    | { kind: "brb"; scene: string; microphone: string; connectionId?: string }
  );
export const recipeAlertKey = (alert: RecipeCatalog["alerts"][number]) =>
  JSON.stringify([alert.overlayId, alert.layerId]);
export function recipeAlertCompatible(
  kind: RecipeKind,
  alert: RecipeCatalog["alerts"][number],
  event?: RecipeCatalog["events"][number],
): boolean {
  const settings = alert.settings;
  return (
    kind !== "brb" &&
    kind !== "roll" &&
    event?.twitchReward?.event !== "automatic" &&
    !!settings &&
    settings.playback === "actions" &&
    (!event ||
      ((!settings.platform || settings.platform === event.platform) &&
        (!settings.sourceId || settings.sourceId === event.source))) &&
    settings.event === (kind === "reward" ? "reward" : "raid") &&
    !settings.conditions?.length &&
    !settings.tier &&
    !settings.threshold &&
    (kind !== "reward" ||
      !settings.platform ||
      settings.platform === "twitch" ||
      settings.platform === "kick")
  );
}
export function recipeEventCompatible(
  kind: RecipeKind,
  event: RecipeCatalog["events"][number],
): boolean {
  return (
    kind !== "brb" &&
    kind !== "roll" &&
    event?.twitchReward?.event !== "automatic" &&
    event.event === (kind === "reward" ? "reward" : "raid") &&
    !!event.source &&
    (kind === "reward"
      ? event.platform === "twitch" || event.platform === "kick"
      : event.platform === "twitch" ||
        event.platform === "kick" ||
        event.platform === "youtube")
  );
}
export function recipeDefaults<K extends RecipeKind>(
  kind: K,
  catalog: RecipeCatalog | null,
): Extract<RecipeSetup, { kind: K }>;
export function recipeDefaults(
  kind: RecipeKind,
  catalog: RecipeCatalog | null,
): RecipeSetup {
  const common: RecipeCommon = {
    name: automationRecipes.find((item) => item.id === kind)!.name,
    provider: "twitch",
    message: "",
  };
  switch (kind) {
    case "roll":
      return {
        ...common,
        kind,
        command: "!chaos",
        minimum: "0",
        maximum: "100",
        message: "@{{name}} is {{result.roll.after}}% chaotic.",
      };
    case "brb":
      return {
        ...common,
        kind,
        message: "Taking a short break. Back soon!",
        scene:
          catalog?.obs.scenes.find((item) =>
            /\bbrb\b|break|be right back/i.test(item),
          ) ?? "",
        microphone:
          catalog?.obs.inputs.find((item) => /mic|microphone/i.test(item)) ??
          "",
      };
    case "reward":
    case "raid": {
      const event = catalog?.events.find((item) =>
        recipeEventCompatible(kind, item),
      );
      const alerts =
        catalog?.alerts.filter((alert) =>
          recipeAlertCompatible(kind, alert, event),
        ) ?? [];
      const selection = {
        ...common,
        eventKey: event?.key ?? "",
        alertKey: alerts.length === 1 ? recipeAlertKey(alerts[0]) : "",
      };
      return kind === "reward"
        ? { ...selection, kind, rewardId: "" }
        : {
            ...selection,
            kind,
            message:
              "Welcome {{name}} and {{quantity}} raiders! Make yourselves at home.",
          };
    }
  }
}

const fail = (message: string): never => {
  throw new Error(message);
};
function eventRecipe(
  setup: Extract<RecipeSetup, { kind: "reward" | "raid" }>,
  catalog: RecipeCatalog,
) {
  const event =
    catalog.events.find(
      (item) =>
        item.key === setup.eventKey && recipeEventCompatible(setup.kind, item),
    ) ??
    fail(
      `Connect a ${setup.kind === "reward" ? "channel reward" : "raid"} event source`,
    );
  const alert =
    catalog.alerts.find(
      (item) =>
        recipeAlertKey(item) === setup.alertKey &&
        recipeAlertCompatible(setup.kind, item, event),
    ) ??
    fail(
      `Set a ${setup.kind} alert Playback to Actions, remove filters, then publish`,
    );
  return {
    triggers: [
      {
        type: "event",
        event: event.event,
        source: event.source,
        ...(event.twitchNotification
          ? { twitchNotification: event.twitchNotification }
          : {}),
        ...(event.twitchReward ? { twitchReward: event.twitchReward } : {}),
        ...(event.twitchStreamUpdate
          ? { twitchStreamUpdate: event.twitchStreamUpdate }
          : {}),
        ...(event.twitchHypeTrain
          ? { twitchHypeTrain: event.twitchHypeTrain }
          : {}),
        ...(event.twitchCharity ? { twitchCharity: event.twitchCharity } : {}),
        ...(event.twitchPowerUp ? { twitchPowerUp: event.twitchPowerUp } : {}),
      },
    ],
    steps: [
      { type: "alert", overlayId: alert.overlayId, layerId: alert.layerId },
    ],
  } satisfies Pick<AutomationDefinition, "triggers" | "steps">;
}

/** Resolve only selected resources. Draft creation never publishes or invokes providers. */
export function buildAutomationRecipe(
  setup: RecipeSetup,
  catalog: RecipeCatalog,
  rewards: readonly RecipeReward[],
  id: string,
): { definition: AutomationDefinition; sample: AutomationFields } {
  if (!setup.name.trim()) fail("Name this action");
  const base = {
    id,
    name: setup.name.trim(),
    queue: "default",
    conditions: [],
    cooldownSeconds: 0,
    userCooldownSeconds: 0,
  };
  const finish = (
    definition: AutomationDefinition,
    sample: AutomationFields,
  ) => ({
    definition: parseAutomation({
      ...definition,
      steps: [
        ...definition.steps,
        ...(setup.message.trim()
          ? [
              {
                type: "chat",
                provider: setup.provider,
                text: setup.message.trim(),
              },
            ]
          : []),
      ],
    }),
    sample,
  });
  switch (setup.kind) {
    case "roll":
      if (!/^![^\s!]{1,63}$/.test(setup.command.trim()))
        fail("Enter a single command starting with !");
      const range = [setup.minimum, setup.maximum].map((value) =>
        value.trim() ? Number(value) : NaN,
      );
      if (
        !range.every(Number.isSafeInteger) ||
        range[0] > range[1] ||
        !Number.isSafeInteger(range[1] - range[0] + 1)
      )
        fail("Enter a valid inclusive integer range");
      if (!setup.message.trim()) fail("Enter a reply for this command");
      return finish(
        {
          ...base,
          triggers: [
            {
              type: "chat",
              provider: setup.provider,
              commands: [setup.command.trim()],
              permission: "everyone",
            },
          ],
          conditions: [{ field: "live", operator: "equals", value: true }],
          steps: [
            {
              type: "calculate",
              key: "draw",
              operation: {
                type: "random",
                minimum: setup.minimum,
                maximum: setup.maximum,
                integer: true,
              },
            },
            {
              type: "value",
              scope: "stream_viewer",
              key: `roll_${id.replace(/[^a-zA-Z0-9_]/g, "_")}`,
              operation: "compare-set",
              expectation: { type: "missing" },
              value: "{{local.draw}}",
              output: "roll",
            },
          ],
        },
        { name: "Sample viewer", live: true },
      );
    case "brb": {
      const target = setup.connectionId
        ? { connectionId: setup.connectionId }
        : {};
      if (!catalog.obs.connected)
        fail(
          setup.connectionId
            ? "Reconnect OBS Studio"
            : "Start the production engine",
        );
      if (!catalog.obs.scenes.includes(setup.scene)) fail("Choose a BRB scene");
      if (!catalog.obs.inputs.includes(setup.microphone))
        fail("Choose an audio input to mute");
      return finish(
        {
          ...base,
          cooldownSeconds: 10,
          triggers: [
            {
              type: "chat",
              provider: setup.provider,
              commands: ["!brb", "!break"],
              permission: "moderator",
            },
            { type: "manual" },
          ],
          steps: [
            {
              type: "obs",
              ...target,
              operation: { type: "scene", name: setup.scene },
            },
            {
              type: "obs",
              ...target,
              operation: { type: "mute", name: setup.microphone, value: true },
            },
          ],
        },
        { name: "Sample viewer" },
      );
    }
    case "raid":
      return finish(
        { ...base, ...eventRecipe(setup, catalog) },
        { name: "FriendlyRaider", quantity: 25 },
      );
    case "reward": {
      const event = eventRecipe(setup, catalog);
      const reward =
        rewards.find((item) => item.id === setup.rewardId && item.enabled) ??
        fail("Choose an enabled channel reward");
      const selected = catalog.events.find(
        (item) => item.key === setup.eventKey,
      );
      const kick = selected?.platform === "kick";
      const providerType = kick
        ? "channel.reward.redemption.updated"
        : `channel.channel_points_custom_reward_redemption.${selected?.twitchReward?.event ?? "add"}`;
      return finish(
        {
          ...base,
          ...event,
          conditions: [
            { field: "rewardId", operator: "equals", value: reward.id },
            { field: "providerType", operator: "equals", value: providerType },
            ...(kick
              ? [
                  {
                    field: "status",
                    operator: "equals" as const,
                    value: "pending",
                  },
                ]
              : []),
          ],
        },
        {
          name: "Sample viewer",
          rewardId: reward.id,
          reward_id: reward.id,
          detail: reward.title,
          message: "An excellent stream!",
          providerType,
          ...(kick
            ? { status: "pending" }
            : selected?.twitchReward?.event === "update"
              ? { status: selected.twitchReward.status ?? "fulfilled" }
              : {}),
        },
      );
    }
  }
}

export type RecipeIssue = {
  target:
    | "name"
    | "resources"
    | "chat"
    | "obs"
    | "scene"
    | "input"
    | "event"
    | "reward"
    | "alert";
  message: string;
  next: string;
};
export type RecipeAssessment =
  | { type: "blocked"; issues: readonly RecipeIssue[] }
  | {
      type: "ready";
      value: ReturnType<typeof buildAutomationRecipe>;
      summary: readonly { label: string; value: string }[];
    };
/** Explain only facts exposed by the resource catalog; provider eligibility stays with its adapter. */
export function assessAutomationRecipe(
  setup: RecipeSetup,
  catalog: RecipeCatalog | null,
  rewards: readonly RecipeReward[],
  providers: readonly AccountProvider[],
): RecipeAssessment {
  const issues: RecipeIssue[] = [];
  const add = (target: RecipeIssue["target"], message: string, next: string) =>
    issues.push({ target, message, next });
  if (!setup.name.trim())
    add(
      "name",
      "This action needs a name.",
      "Enter a name to identify it in Actions and run history.",
    );
  if (
    (setup.kind === "brb" || setup.message.trim()) &&
    !providers.includes(setup.provider)
  )
    add(
      "chat",
      `The selected ${setup.provider} chat account is not connected.`,
      "Connect that account in Integrations or select a connected chat provider.",
    );
  if (!catalog) {
    add(
      "resources",
      "Stream resources are unavailable.",
      "Check the Live connection, then refresh resources.",
    );
    return { type: "blocked", issues };
  }
  const summary: { label: string; value: string }[] = [];
  if (setup.kind === "roll") {
    summary.push({
      label: "Trigger",
      value: `${setup.command} while streaming`,
    });
  } else if (setup.kind === "brb") {
    if (!catalog.obs.connected)
      add(
        "obs",
        setup.connectionId
          ? "OBS Studio is offline."
          : "The production engine is offline.",
        catalog.obs.error ||
          (setup.connectionId
            ? "Reconnect in Connections → OBS Studio, then refresh resources."
            : "Open Live to start the production engine, then refresh resources."),
      );
    if (!catalog.obs.scenes.includes(setup.scene))
      add(
        "scene",
        setup.scene
          ? `The scene “${setup.scene}” is no longer available.`
          : "No BRB scene is selected.",
        setup.connectionId
          ? "Choose a scene or create one in OBS Studio and refresh."
          : "Choose a scene or create one in Live and refresh.",
      );
    if (!catalog.obs.inputs.includes(setup.microphone))
      add(
        "input",
        setup.microphone
          ? `The input “${setup.microphone}” is no longer available.`
          : "No input is selected for muting.",
        "Choose the input carrying your microphone audio.",
      );
    summary.push(
      {
        label: "Trigger",
        value: `${setup.provider} / !brb / !break / moderators and broadcaster`,
      },
      {
        label: "Production",
        value: `Switch to ${setup.scene || "a scene"}; mute ${setup.microphone || "an input"}`,
      },
      { label: "Cooldown", value: "10 seconds between runs" },
    );
  } else {
    const event = catalog.events.find(
      (item) =>
        item.key === setup.eventKey && recipeEventCompatible(setup.kind, item),
    );
    if (!event)
      add(
        "event",
        "No compatible connected event source is selected.",
        `Connect an account that supplies ${setup.kind === "reward" ? "reward redemptions" : "raid events"} in Integrations, refresh, and choose its source.`,
      );
    else if (
      (event.platform === "twitch" ||
        event.platform === "kick" ||
        event.platform === "youtube") &&
      !providers.includes(event.platform)
    )
      add(
        "event",
        `The selected ${event.platform} event account is not connected.`,
        "Connect that account in Integrations, then refresh resources.",
      );
    const alert = catalog.alerts.find(
      (item) => recipeAlertKey(item) === setup.alertKey,
    );
    if (!alert)
      add(
        "alert",
        "No published overlay effect is selected.",
        `Create a ${setup.kind} alert, set Playback to Actions, publish the overlay, then refresh.`,
      );
    else if (!recipeAlertCompatible(setup.kind, alert, event))
      add(
        "alert",
        `“${alert.layerName}” does not match this recipe.`,
        "Use a matching event/platform/source, set Playback to Actions, remove tier/threshold/condition filters, and publish. Other alerts are unchanged.",
      );
    if (setup.kind === "reward") {
      const reward = rewards.find((item) => item.id === setup.rewardId);
      if (!reward || !reward.enabled)
        add(
          "reward",
          reward
            ? `“${reward.title}” is disabled.`
            : rewards.length
              ? "Choose a channel reward."
              : "No rewards are available for this account.",
          "Select an enabled reward, or create/enable one in Audience → Rewards and refresh.",
        );
      summary.push({
        label: "Trigger",
        value: `${event?.label ?? "Reward redemption"} / ${reward?.title ?? "choose a reward"}`,
      });
    } else
      summary.push({
        label: "Trigger",
        value: event?.label ?? "Incoming raid",
      });
    summary.push({
      label: "Overlay",
      value: alert
        ? `${alert.overlayName} / ${alert.layerName}`
        : "Choose a published effect",
    });
  }
  if (issues.length) return { type: "blocked", issues };
  try {
    return {
      type: "ready",
      value: buildAutomationRecipe(setup, catalog, rewards, "recipe-preview"),
      summary: [
        ...summary,
        {
          label: "Chat",
          value: setup.message.trim()
            ? `${setup.provider} / ${setup.message.trim()}`
            : "No message",
        },
        {
          label: "Publication",
          value:
            "Create a draft, then save to apply it to live. New actions start disabled.",
        },
      ],
    };
  } catch (error) {
    return {
      type: "blocked",
      issues: [
        {
          target: "resources",
          message:
            error instanceof Error
              ? error.message
              : "Check the recipe settings.",
          next: "Review the selected resources and entered values.",
        },
      ],
    };
  }
}
