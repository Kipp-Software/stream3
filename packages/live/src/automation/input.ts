import { chatPermissionFailure } from "./chat-permissions.ts";
import { obsTriggerEvents } from "./trigger-index.ts";
import {
  matchesCustomEvent,
  automationTriggerCatalog,
  isCallableManualTrigger,
  automationChatMetadata,
  type ChatAssetResolver,
  matchesAutomationValueTarget,
  dispatchVariant,
  type VariantHandlers,
  matchesTwitchGuestStar,
  matchesTwitchHypeTrain,
  matchesTwitchCheerRaid,
  matchesTwitchStreamUpdate,
  matchesTwitchViewerCount,
  matchesTwitchNotificationFilter,
  matchesTwitchPowerUpTrigger,
  matchesTwitchCharityTrigger,
  matchesYoutubeTimeoutDuration,
  activityFields,
  matchesTwitchRewardTrigger,
  matchesKickViewerCount,
  kickPresenceEvent,
  twitchPresenceEvent,
  twitchPresenceCriteria,
  youtubePresenceEvent,
  youtubePresenceCriteria,
  kickPresenceMinutes,
  type AutomationValue,
  automationCondition,
  type AutomationDefinition,
  type AutomationInput,
  type AutomationFields,
  type AutomationRuntimeFields,
  type Activity,
  type ChatMessage,
} from "@stream3/contracts";

const scalarText = (value: AutomationValue | undefined) =>
  value == null || typeof value === "object" ? "" : String(value);

export type AutomationMatch =
  | { matched: true; input: AutomationInput; triggerIndex: number }
  | {
      matched: false;
      reason:
        | "trigger"
        | "permission"
        | "viewer"
        | "arguments"
        | "condition"
        | "first-words"
        | "event-variant";
    };
/** Bounded tokenizer accepts quoted words without evaluating escapes or expressions. */
function commandTokens(text: string): string[] | undefined {
  const words: string[] = [];
  let word = "",
    quote = "",
    active = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (
      char === "\\" &&
      quote &&
      (text[i + 1] === quote || text[i + 1] === "\\")
    ) {
      word += text[++i];
      active = true;
      continue;
    }
    if (quote) {
      if (char === quote) quote = "";
      else word += char;
      active = true;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      active = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (active) {
        words.push(word);
        word = "";
        active = false;
      }
      continue;
    }
    word += char;
    active = true;
  }
  if (quote) return;
  if (active) words.push(word);
  return words;
}
type Trigger = AutomationDefinition["triggers"][number];
type TriggerMismatch =
  | "trigger"
  | "permission"
  | "viewer"
  | "arguments"
  | "first-words"
  | "event-variant";
type TriggerResult =
  | { fields: AutomationRuntimeFields }
  | { reason: TriggerMismatch };
const matchesObsConnection = (
  id: string | undefined,
  fields: AutomationRuntimeFields,
) => (fields.obs_connection_id ?? "native") === (id ?? "native");

export const automationTriggerMatchers = {
  manual: (trigger, input) => ({
    fields: trigger.test ? { ...input.fields, isTest: true } : input.fields,
  }),
  timer: (_trigger, input) =>
    input.event === "cron" ? { reason: "trigger" } : { fields: input.fields },
  cron: (trigger, input) =>
    input.event === "cron" &&
    input.fields.expression === trigger.expression &&
    input.fields.timezone === trigger.timezone
      ? { fields: input.fields }
      : { reason: "trigger" },
  obs: (trigger, input) => {
    let fields: AutomationRuntimeFields = input.fields;
    let reason: TriggerMismatch = "trigger";
    {
      if (
        input.source !== "obs" ||
        !matchesObsConnection(trigger.connectionId, input.fields)
      )
        return { reason };
      if (input.event !== obsTriggerEvents[trigger.event]) return { reason };
      if (
        trigger.event === "scene" &&
        trigger.scene &&
        input.fields.scene !== trigger.scene
      )
        return { reason };
      if (trigger.event.endsWith("started") && input.fields.state !== "started")
        return { reason };
      if (trigger.event.endsWith("stopped") && input.fields.state !== "stopped")
        return { reason };
      return { fields };
    }
  },
  value: (trigger, input) => {
    let fields: AutomationRuntimeFields = input.fields;
    let reason: TriggerMismatch = "trigger";
    {
      if (
        input.event !== "automation.value" ||
        !matchesAutomationValueTarget(trigger.scope, input.fields) ||
        (trigger.key !== "" && input.fields.key !== trigger.key)
      )
        return { reason };
      const beforeExists = input.fields.previousExists === true;
      const afterExists = input.fields.currentExists === true;
      if (
        (trigger.match.type === "created" && (beforeExists || !afterExists)) ||
        (trigger.match.type === "updated" && (!beforeExists || !afterExists)) ||
        (trigger.match.type === "deleted" && (!beforeExists || afterExists))
      )
        return { reason };
      if (trigger.match.type === "crosses") {
        const before = input.fields.previous,
          after = input.fields.current;
        if (typeof before !== "number" || typeof after !== "number")
          return { reason };
        const { direction, threshold } = trigger.match;
        if (
          !(direction === "above"
            ? before <= threshold && after > threshold
            : before >= threshold && after < threshold)
        )
          return { reason };
      }
      return { fields };
    }
  },
  event: (trigger, input) => {
    let fields: AutomationRuntimeFields = input.fields;
    let reason: TriggerMismatch = "trigger";
    if (
      (trigger.customEvent &&
        !matchesCustomEvent(trigger.customEvent, input.fields)) ||
      (trigger.source && trigger.source !== input.source) ||
      (trigger.accountId && trigger.accountId !== input.fields.account_id) ||
      (input.source === "obs" &&
        !matchesObsConnection(trigger.obsConnectionId, input.fields)) ||
      (trigger.obsEventName
        ? input.source !== "obs" ||
          input.fields.protocol_event !== trigger.obsEventName
        : trigger.event !== input.event)
    )
      return { reason };
    if (trigger.denyUsers?.includes(input.userId)) return { reason: "viewer" };
    reason = "event-variant";
    if (
      (trigger.twitchGuestStar &&
        !matchesTwitchGuestStar(trigger.twitchGuestStar, input.fields)) ||
      (trigger.twitchNotification &&
        !matchesTwitchNotificationFilter(
          trigger.twitchNotification,
          trigger.event,
          input.fields,
        )) ||
      (trigger.twitchCheerRaid &&
        !matchesTwitchCheerRaid(trigger.twitchCheerRaid, input.fields)) ||
      (trigger.twitchStreamUpdate &&
        !matchesTwitchStreamUpdate(trigger.twitchStreamUpdate, input.fields)) ||
      (trigger.twitchViewerCount &&
        !matchesTwitchViewerCount(
          trigger.twitchViewerCount,
          input.fields.viewerCount,
        )) ||
      (trigger.twitchHypeTrain &&
        !matchesTwitchHypeTrain(trigger.twitchHypeTrain, input.fields)) ||
      (trigger.twitchCharity &&
        !matchesTwitchCharityTrigger(trigger.twitchCharity, input.fields)) ||
      (trigger.youtubeTimeout &&
        !matchesYoutubeTimeoutDuration(trigger.youtubeTimeout, input.fields)) ||
      (trigger.twitchPowerUp &&
        !matchesTwitchPowerUpTrigger(trigger.twitchPowerUp, input.fields)) ||
      (trigger.twitchReward &&
        !matchesTwitchRewardTrigger(trigger.twitchReward, input.fields)) ||
      ((trigger.kickChannelUpdate?.gameOnly ||
        trigger.kickChannelUpdate?.categoryId) &&
        (input.fields.category_updated !== true ||
          (trigger.kickChannelUpdate.categoryId !== undefined &&
            trigger.kickChannelUpdate.categoryId !==
              input.fields.category_id))) ||
      (trigger.viewerCountRange &&
        !matchesKickViewerCount(
          trigger.viewerCountRange,
          input.fields.viewer_count,
        )) ||
      (trigger.kickGiftKind &&
        trigger.kickGiftKind !== input.fields.gift_kind) ||
      (trigger.source === "kick" &&
        trigger.event === "follow" &&
        input.fields.follow_first_in_run !== true) ||
      (trigger.event === twitchPresenceEvent &&
        (() => {
          const criteria = twitchPresenceCriteria(trigger.twitchPresence);
          return (
            !criteria ||
            input.fields.mode !== criteria.mode ||
            (criteria.mode === "recent"
              ? input.fields.within_minutes !== criteria.withinMinutes
              : input.fields.interval_minutes !== criteria.intervalMinutes)
          );
        })()) ||
      (trigger.event === kickPresenceEvent &&
        input.fields.within_minutes !==
          kickPresenceMinutes(trigger.kickPresence)) ||
      (trigger.event === youtubePresenceEvent &&
        input.fields.within_minutes !==
          youtubePresenceCriteria(trigger.youtubePresence)?.withinMinutes)
    )
      return { reason };
    return { fields };
  },
  chat: (trigger, input) => {
    let fields: AutomationRuntimeFields = input.fields;
    let reason: TriggerMismatch = "trigger";
    {
      if (trigger.provider !== input.source) return { reason };
      const mode = trigger.mode ?? "command";
      const message = scalarText(input.fields.message).toLowerCase();
      const binding = (trigger.commandBindings ?? trigger.commands).findIndex(
        (pattern) =>
          pattern !== null &&
          (mode === "command"
            ? pattern.toLowerCase() === input.fields.command
            : mode === "exact"
              ? pattern.toLowerCase() === message
              : mode === "contains" && message.includes(pattern.toLowerCase())),
      );
      const matches =
        mode === "any" ||
        (mode === "first" &&
          (trigger.firstWordsPolicy === "until-reset"
            ? input.fields.firstWordsUntilReset === true
            : input.fields.firstMessage === true)) ||
        binding !== -1;
      if (!matches)
        return { reason: mode === "first" ? "first-words" : reason };
      if (
        trigger.firstWordsUser &&
        (trigger.firstWordsUser.kind === "id"
          ? input.userId !== trigger.firstWordsUser.value
          : typeof input.fields.username !== "string" ||
            input.fields.username.toLowerCase() !==
              trigger.firstWordsUser.value.toLowerCase())
      ) {
        reason = "viewer";
        return { reason };
      }
      const denied = chatPermissionFailure(
        trigger,
        input.userId,
        input.fields.role,
      );
      if (denied) {
        reason = denied;
        return { reason };
      }
      const original = trigger.commands[binding];
      if (
        trigger.commandBindings &&
        original &&
        original !== trigger.commandBindings[binding]
      ) {
        // Keep author-side command routing stable. Provider IDs are unchanged.
        fields = {
          ...fields,
          command: original.trim().split(/\s+/, 1)[0]!.toLowerCase(),
          ...(mode === "exact"
            ? { args: original.trim().split(/\s+/).slice(1).join(" ") }
            : {}),
          message:
            mode === "exact"
              ? original
              : scalarText(input.fields.message).replace(/\S+/, () => original),
        };
      }
      if (trigger.arguments?.length) {
        const words = commandTokens(
          scalarText(
            mode === "command" ? (fields.args ?? "") : (fields.message ?? ""),
          ),
        );
        if (!words || words.length > trigger.arguments.length) {
          reason = "arguments";
          return { reason };
        }
        const parsed: Record<string, AutomationFields[string]> = {};
        let valid = true;
        for (const [i, arg] of trigger.arguments.entries()) {
          const word = words[i];
          if (word === undefined) {
            if (arg.required) valid = false;
            continue;
          }
          const value =
            arg.type === "number"
              ? word.trim()
                ? Number(word)
                : NaN
              : arg.type === "boolean"
                ? /^(true|false)$/i.test(word)
                  ? word.toLowerCase() === "true"
                  : null
                : word;
          if (
            (arg.type === "number" && !Number.isFinite(value)) ||
            (arg.type === "boolean" && value === null)
          )
            valid = false;
          else parsed[`command.${arg.name}`] = value;
        }
        if (!valid) {
          reason = "arguments";
          return { reason };
        }
        fields = { ...fields, ...parsed };
      }
      return { fields };
    }
  },
} satisfies VariantHandlers<Trigger, AutomationInput, TriggerResult>;

function scanAutomationMatches(
  definition: AutomationDefinition,
  input: AutomationInput,
  stored: AutomationRuntimeFields,
  firstOnly: boolean,
  mode: "live" | "simulate",
): {
  matches: Array<Extract<AutomationMatch, { matched: true }>>;
  reason: Extract<AutomationMatch, { matched: false }>["reason"];
} {
  const matches: Array<Extract<AutomationMatch, { matched: true }>> = [];
  let reason: Extract<AutomationMatch, { matched: false }>["reason"] =
    "trigger";
  for (const [triggerIndex, trigger] of definition.triggers.entries()) {
    if (trigger.enabled === false) continue;
    if (
      input.type === "timer" &&
      input.fields.triggerId !== undefined &&
      input.fields.triggerId !== trigger.triggerId
    )
      continue;
    if (
      mode === "live" &&
      trigger.type === "manual" &&
      !isCallableManualTrigger(trigger)
    )
      continue;
    if (automationTriggerCatalog[trigger.type].inputKind !== input.type)
      continue;
    let fields: AutomationRuntimeFields = input.fields;
    const matched = dispatchVariant<Trigger, AutomationInput, TriggerResult>(
      automationTriggerMatchers,
      trigger,
      input,
    );
    if ("reason" in matched) {
      reason = matched.reason;
      continue;
    }
    fields =
      trigger.triggerId &&
      (trigger.type === "chat" ||
        trigger.type === "timer" ||
        trigger.type === "cron")
        ? { ...matched.fields, triggerId: trigger.triggerId }
        : matched.fields;

    const conditionFields = {
      ...Object.fromEntries(
        Object.entries(fields).filter(
          ([key]) => !/^(global|metric|variable|obs)\./.test(key),
        ),
      ),
      ...stored,
    };
    if (!(
      definition.conditions.length === 0 ||
      definition.conditions[
        definition.conditionMatch === "any" ? "some" : "every"
      ]((condition) => automationCondition(condition, conditionFields))
    )) {
      reason = "condition";
      continue;
    }
    matches.push({ matched: true, input: { ...input, fields }, triggerIndex });
    if (firstOnly) break;
  }
  return { matches, reason };
}
export function enumerateAutomationMatches(
  definition: AutomationDefinition,
  input: AutomationInput,
  stored: AutomationRuntimeFields = {},
) {
  return scanAutomationMatches(definition, input, stored, false, "live");
}
export function matchAutomationInput(
  definition: AutomationDefinition,
  input: AutomationInput,
  stored: AutomationRuntimeFields = {},
  mode: "live" | "simulate" = "live",
): AutomationMatch {
  const result = scanAutomationMatches(definition, input, stored, true, mode);
  return result.matches[0] ?? { matched: false, reason: result.reason };
}
export function matchesAutomation(
  definition: AutomationDefinition,
  input: AutomationInput,
): boolean {
  return matchAutomationInput(definition, input).matched;
}
export function activityInput(event: Activity): AutomationInput | undefined {
  if (
    event.test ||
    event.origin === "replay" ||
    event.type === "system" ||
    event.targetLayerId
  )
    return;
  const fields = activityFields(event);
  return {
    id: event.id,
    type: "event",
    ...(event.alertProjection
      ? { alertProjection: event.alertProjection }
      : {}),
    source: event.sourceId ?? event.platform ?? "",
    event:
      event.platform === "custom" &&
      (event.type === "custom" || event.alertProjection)
        ? (event.providerType ?? event.type)
        : event.type,
    userId:
      event.actor && event.actor.provider === event.platform
        ? event.actor.userId
        : "",
    fields: {
      ...event.structuredFields,
      ...fields,
      name: event.name,
      message: fields.message ?? "",
      amount: fields.amount ?? null,
      currency: fields.currency ?? "",
      quantity: fields.quantity ?? null,
      detail: event.detail,
      providerType: event.providerType ?? "",
      rewardId: fields.reward_id ?? "",
      status: fields.status ?? "",
      userId:
        event.actor && event.actor.provider === event.platform
          ? event.actor.userId
          : "",
      user_id:
        event.actor && event.actor.provider === event.platform
          ? event.actor.userId
          : "",
      channel_id: event.channelId ?? "",
      resource_id: fields.resource_id ?? "",
      redemption_id: fields.redemption_id ?? "",
    },
  };
}
export function chatInput(
  message: ChatMessage,
  ownUserId?: string,
  resolveAsset?: ChatAssetResolver,
): AutomationInput | undefined {
  if (Date.now() - message.timestamp > 60000) return;
  return chatCommandInput(message, ownUserId, resolveAsset);
}
/** Project command fields; the intake boundary owns admission age. */
export function chatCommandInput(
  message: ChatMessage,
  ownUserId?: string,
  resolveAsset?: ChatAssetResolver,
): AutomationInput | undefined {
  const text = message.fragments.map((f) => f.text).join("");
  const [command, ...args] = text.trim().split(/\s+/);
  if (ownUserId && message.authorId === ownUserId && !command?.startsWith("!"))
    return;
  if (!command) return;
  const badges = new Set(message.badges.map((b) => b.kind ?? b.label));
  const role =
    badges.has("broadcaster") || badges.has("owner")
      ? "broadcaster"
      : badges.has("moderator")
        ? "moderator"
        : badges.has("subscriber") || badges.has("member")
          ? "subscriber"
          : "everyone";
  return {
    id: message.id,
    type: "chat",
    source: message.platform,
    event: "command",
    userId: message.authorId,
    fields: {
      name: message.author,
      ...(message.username ? { username: message.username } : {}),
      ...(message.providerMessageId
        ? { message_id: message.providerMessageId }
        : {}),
      channel_id: message.channelId,
      chat_id: message.id,
      ...(message.replyTo ? { reply_to: message.replyTo } : {}),
      command: command.toLowerCase(),
      args: args.join(" "),
      message: text,
      chat: automationChatMetadata(message, resolveAsset),
      ...(message.platform === "twitch"
        ? {
            mentions_status:
              message.fragments.filter((fragment) => fragment.mention).length <=
              24
                ? "available"
                : "overflow",
            mentions:
              message.fragments.filter((fragment) => fragment.mention).length <=
              24
                ? message.fragments.flatMap((fragment) =>
                    fragment.mention ? [{ ...fragment.mention }] : [],
                  )
                : [],
          }
        : {}),
      role,
      userId: message.authorId,
    },
  };
}

export function firstWordsInput(
  definition: AutomationDefinition,
  input: AutomationInput,
): AutomationInput {
  return input.type === "chat" &&
    definition.triggers.some(
      (t) =>
        t.type === "chat" &&
        t.mode === "first" &&
        t.firstWordsPolicy === "until-reset",
    )
    ? {
        ...input,
        fields: {
          ...input.fields,
          firstMessage: input.fields.firstWordsUntilReset === true,
        },
      }
    : input;
}
