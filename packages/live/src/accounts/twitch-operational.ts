import { twitchSubscriptionKey } from "./twitch-subscription-key.ts";
import { projectTwitchWhisper } from "@stream3/providers/twitch-whispers";
import { projectTwitchGuestStar } from "@stream3/providers/twitch-guest-star-events";
import { projectTwitchCharity } from "@stream3/providers/twitch-charity";
import { projectTwitchRewardDefinition } from "@stream3/providers/twitch-reward-events";
import { projectTwitchGoal } from "@stream3/providers/twitch-goals";
import { projectTwitchSuspicious } from "@stream3/providers/twitch-suspicious";
import { projectTwitchUnbanRequest } from "@stream3/providers/twitch-unban-requests";
import { projectTwitchModerate } from "@stream3/providers/twitch-moderate";
import { projectTwitchAutomod } from "@stream3/providers/twitch-automod";
import { createHash } from "node:crypto";
import * as Schema from "effect/Schema";
import {
  AutomationInputSchema,
  twitchOperationalDescriptors,
  isTwitchRewardDefinition,
  type AutomationInput,
} from "@stream3/contracts";
import { projectTwitchModeration } from "@stream3/providers/twitch-moderation";
import { projectTwitchAdBreak } from "@stream3/providers/twitch-ads";
import { isProviderTimestamp } from "@stream3/providers/provider-time";

export type TwitchOperationalObservation = {
  input: AutomationInput;
  observedAt: number;
  accountId: string;
};
export type TwitchOperationalProjection =
  | { kind: "event"; observation: TwitchOperationalObservation }
  | { kind: "ignored-known-action" };
/** Subscription creation and receiving validation share the exact condition strategy. */
export function twitchOperationalCondition(
  condition: (typeof twitchOperationalDescriptors)[number]["condition"],
  accountId: string,
): Record<string, string> {
  const strategies = {
    broadcaster: () => ({ broadcaster_user_id: accountId }),
    "broadcaster-and-moderator": () => ({
      broadcaster_user_id: accountId,
      moderator_user_id: accountId,
    }),
    user: () => ({ user_id: accountId }),
  } satisfies Record<typeof condition, () => Record<string, string>>;
  return strategies[condition]();
}
/** Full trusted subscription tuple precedes any public-field projection. */
export function projectTwitchOperationalNotification(
  accountId: string,
  scopes: readonly string[],
  notification: unknown,
): TwitchOperationalProjection {
  const envelope = (() => {
    try {
      return Schema.decodeUnknownSync(
        Schema.Struct({
          metadata: Schema.Struct({
            message_id: Schema.String.check(
              Schema.isMinLength(1),
              Schema.isMaxLength(512),
            ),
            message_timestamp: Schema.String.check(Schema.isMaxLength(64)),
            message_type: Schema.Literal("notification"),
            subscription_type: Schema.optional(Schema.String),
            subscription_version: Schema.optional(Schema.String),
          }),
          payload: Schema.Struct({
            subscription: Schema.Struct({
              type: Schema.String,
              version: Schema.String,
              condition: Schema.Record(
                Schema.String,
                Schema.NullOr(Schema.String),
              ),
            }),
            event: Schema.Unknown,
          }),
        }),
      )(notification);
    } catch {
      throw Error("Invalid Twitch operational envelope.");
    }
  })();
  const { subscription, event } = envelope.payload;
  if (
    (envelope.metadata.subscription_type !== undefined &&
      envelope.metadata.subscription_type !== subscription.type) ||
    (envelope.metadata.subscription_version !== undefined &&
      envelope.metadata.subscription_version !== subscription.version)
  )
    throw new Error("Twitch operational metadata identity mismatch.");
  const descriptor = twitchOperationalDescriptors.find(
    (item) => item.type === subscription.type,
  );
  if (
    !descriptor ||
    subscription.version !== descriptor.version ||
    !descriptor.authorization.every((group) =>
      group.some((scope) => scopes.includes(scope)),
    )
  )
    throw new Error("Unsupported or unauthorized Twitch operational event.");
  const expected = twitchOperationalCondition(descriptor.condition, accountId);
  if (
    twitchSubscriptionKey(subscription) !==
    twitchSubscriptionKey({ ...subscription, condition: expected })
  )
    throw new Error("Twitch operational subscription identity mismatch.");
  if (!isProviderTimestamp(envelope.metadata.message_timestamp))
    throw new Error("Invalid Twitch operational observation time.");
  const observedAt = Date.parse(envelope.metadata.message_timestamp);
  if (!Number.isSafeInteger(observedAt) || observedAt < 0)
    throw new Error("Invalid Twitch operational observation time.");
  const projected = (() => {
    if (isTwitchRewardDefinition(descriptor.type))
      return {
        kind: "event" as const,
        ...projectTwitchRewardDefinition(descriptor.type, event),
      };
    if (descriptor.type === "user.whisper.message")
      return {
        kind: "event" as const,
        ...projectTwitchWhisper(event, accountId),
      };
    if (
      descriptor.type === "channel.charity_campaign.start" ||
      descriptor.type === "channel.charity_campaign.progress" ||
      descriptor.type === "channel.charity_campaign.stop"
    )
      return {
        kind: "event" as const,
        ...projectTwitchCharity(descriptor.type, event),
      };
    if (
      descriptor.type === "channel.goal.begin" ||
      descriptor.type === "channel.goal.progress" ||
      descriptor.type === "channel.goal.end"
    )
      return {
        kind: "event" as const,
        ...projectTwitchGoal(descriptor.type, event),
      };
    if (
      descriptor.type === "channel.guest_star_session.begin" ||
      descriptor.type === "channel.guest_star_session.end" ||
      descriptor.type === "channel.guest_star_guest.update" ||
      descriptor.type === "channel.guest_star_settings.update"
    )
      return {
        kind: "event" as const,
        ...projectTwitchGuestStar(descriptor.type, event),
      };
    if (descriptor.type === "channel.moderate")
      return projectTwitchModerate(event, accountId);
    if (
      descriptor.type === "channel.unban_request.create" ||
      descriptor.type === "channel.unban_request.resolve"
    )
      return projectTwitchUnbanRequest(descriptor.type, event, accountId);
    if (
      descriptor.type === "channel.suspicious_user.update" ||
      descriptor.type === "channel.suspicious_user.message"
    )
      return {
        kind: "event" as const,
        ...projectTwitchSuspicious(descriptor.type, event),
      };
    const value =
      descriptor.type === "channel.ad_break.begin"
        ? projectTwitchAdBreak(event)
        : descriptor.type === "automod.message.hold" ||
            descriptor.type === "automod.message.update" ||
            descriptor.type === "automod.terms.update"
          ? projectTwitchAutomod(descriptor.type, event)
          : projectTwitchModeration(descriptor.type, event);
    return { kind: "event" as const, ...value };
  })();
  if (projected.kind === "ignored-known-action") return projected;
  if (projected.fields.broadcaster_user_id !== accountId)
    throw new Error("Twitch operational channel identity mismatch.");
  return {
    kind: "event",
    observation: {
      accountId,
      observedAt,
      input: Schema.decodeUnknownSync(AutomationInputSchema)({
        id: createHash("sha256")
          .update(
            JSON.stringify([
              "twitch-operational",
              accountId,
              envelope.metadata.message_id,
            ]),
          )
          .digest("hex"),
        type: "event",
        source: "twitch",
        event: projected.eventType,
        userId: projected.userId,
        fields: {
          ...projected.fields,
          account_id: accountId,
          ...([
            "user.whisper.message",
            "automod.terms.update",
            "channel.moderate",
            "channel.unban_request.resolve",
            "channel.suspicious_user.update",
            "channel.suspicious_user.message",
          ].includes(descriptor.type)
            ? { observed_at: envelope.metadata.message_timestamp }
            : {}),
        },
      }),
    },
  };
}
