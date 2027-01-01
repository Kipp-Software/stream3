import { isTwitchSubscriptionActivity } from "@stream3/providers/twitch-latest-subscriber";
import { isTwitchCheerRaidType } from "@stream3/providers/twitch-cheer-raid-events";
import { isTwitchChannelLifecycleType } from "@stream3/providers/twitch-channel-lifecycle-events";
import { isTwitchHypeTrainType } from "@stream3/providers/twitch-hype-train-events";
import { isTwitchCharityDonationType } from "@stream3/providers/twitch-charity-donation";
import { isTwitchBitsUseType } from "@stream3/providers/twitch-powerup-events";
import { isTwitchCustomRewardType } from "@stream3/providers/twitch-reward-events";
import { isTwitchPollType } from "@stream3/providers/twitch-polls";
import { isTwitchPredictionType } from "@stream3/providers/twitch-predictions";
import {
  isTwitchAutomaticRewardType,
  isTwitchCustomPowerUpType,
} from "@stream3/providers/twitch-automatic-powerup-events";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { external } from "@stream3/workflows";
import type { PlatformEvent, Activity } from "@stream3/contracts";
import type { AccountEventAuthority } from "@stream3/live/accounts/event-authority";
import { AutomationInputAdmissionError } from "@stream3/live/activity-journal";
import {
  normalizeEvent,
  normalizeTwitchBitsUseEvent,
} from "@stream3/live/metrics/events";
import type { MetricEventAdmission } from "@stream3/live/metrics/repository";
import type { Metrics } from "@stream3/live/metrics/service";
import { metricAdmissionError } from "./provider-intake.ts";

type Authority = Exclude<
  Extract<AccountEventAuthority, { provider: "twitch" }>,
  { kind: "chatSettings" | "chatNotification" | "channelCoordination" }
>;
const families = {
  subscription: {
    matches: (type) => type === "channel.subscribe",
    label: "Subscription",
  },
  subscriptionActivity: {
    matches: isTwitchSubscriptionActivity,
    label: "Resub or gift",
  },
  cheerRaid: {
    matches: isTwitchCheerRaidType,
    label: "Cheer or incoming Raid",
  },
  poll: { matches: isTwitchPollType, label: "Poll" },
  prediction: { matches: isTwitchPredictionType, label: "Prediction" },
  reward: { matches: isTwitchCustomRewardType, label: "Reward" },
  automaticReward: {
    matches: isTwitchAutomaticRewardType,
    label: "Automatic reward",
  },
  customPowerUp: {
    matches: isTwitchCustomPowerUpType,
    label: "Custom power-up",
  },
  bitsUse: { matches: isTwitchBitsUseType, label: "Bits Use" },
  charityDonation: {
    matches: isTwitchCharityDonationType,
    label: "Charity donation",
  },
  channelLifecycle: {
    matches: isTwitchChannelLifecycleType,
    label: "Twitch lifecycle",
  },
  hypeTrain: { matches: isTwitchHypeTrainType, label: "Hype Train" },
} satisfies Record<
  Authority["kind"],
  { matches: (type: string) => boolean; label: string }
>;
export const isTwitchActivity = (
  authority: AccountEventAuthority,
): authority is Authority => Object.hasOwn(families, authority.kind);
const invalid = (message: string) =>
  new AutomationInputAdmissionError("invalid", message);

function project(event: PlatformEvent, authority: Authority) {
  const { matches, label } = families[authority.kind];
  if (
    event.sourceId !== "twitch" ||
    !matches(event.type) ||
    authority.channelId !== authority.accountId ||
    (authority.kind === "subscription" &&
      (event.id !== authority.messageId ||
        event.observedAt !== Date.parse(authority.messageTimestamp))) ||
    (authority.kind === "channelLifecycle" &&
      (!authority.epoch || !authority.isCurrent())) ||
    (authority.kind === "hypeTrain" && !authority.isCurrent())
  )
    throw invalid(`${label} authority does not match the incoming event.`);
  let activity;
  if (authority.kind === "bitsUse") {
    const result = normalizeTwitchBitsUseEvent(event);
    if (result.kind === "ignored") {
      if (result.channelId !== authority.accountId || !authority.isCurrent())
        throw invalid("Stale or mismatched Bits Use authority.");
      return;
    }
    activity = result.activity;
  } else
    activity = normalizeEvent(
      authority.kind === "subscription"
        ? { ...event, payload: authority.projection.payload }
        : event,
      "twitch",
    );
  if (!activity || activity.channelId !== authority.accountId)
    throw invalid(`${label} identity does not match the captured account.`);
  return activity;
}

const enrichReward = Effect.fn(function* (
  activity: Activity,
  authority: Extract<Authority, { kind: "reward" }>,
) {
  const { enrich } = authority;
  const id = activity.rewardId;
  const actor = activity.actor;
  const facts =
    enrich && id && actor
      ? yield* external((signal) => enrich(id, actor.userId, signal))
      : undefined;
  return {
    ...activity,
    fields: {
      ...activity.fields,
      settings_status: "unavailable",
      subscription_status: facts?.subscription_status ?? "unavailable",
      ...(facts?.subscription_status === "available" &&
      facts.isSubscribed !== undefined
        ? { isSubscribed: facts.isSubscribed }
        : {}),
      ...(facts?.settings && facts.settingsObservedAt !== undefined
        ? {
            ...facts.settings,
            settings_status: "available",
            settingsObservedAt: facts.settingsObservedAt,
          }
        : {}),
    },
  };
});
const sharedChat = Schema.decodeUnknownSync(
  Schema.Struct({
    isInSharedChat: Schema.Boolean,
    isSharedChatHost: Schema.Boolean,
  }),
);

/** Resolve exact replays against the journal before requesting provider enrichment. */
export function twitchActivityIntake({
  guardedEvent,
  hypeTrainStatus,
  maintenance,
}: Pick<typeof Metrics.Service, "guardedEvent" | "hypeTrainStatus"> & {
  maintenance: () => boolean;
}) {
  return Effect.fn(function* (event: PlatformEvent, authority: Authority) {
    const activity = yield* Effect.try({
      try: () => project(event, authority),
      catch: (error) =>
        error instanceof AutomationInputAdmissionError
          ? error
          : invalid(`Twitch returned an invalid ${authority.kind} event.`),
    });
    if (!activity) return;
    const { accountId } = authority;
    const isCurrent = () => !maintenance() && authority.isCurrent();
    const base = { accountId, isCurrent, activity };
    const admit = (admission: MetricEventAdmission) =>
      guardedEvent(event, admission).pipe(
        Effect.mapError(metricAdmissionError),
      );
    if (
      authority.kind === "reward" ||
      authority.kind === "hypeTrain" ||
      authority.kind === "channelLifecycle"
    ) {
      const accepted = yield* admit({
        ...base,
        kind: authority.kind === "reward" ? "nativeReward" : "activity",
        reconcileOnly: true,
      });
      if (accepted) return authority.kind === "reward" ? true : undefined;
    }
    switch (authority.kind) {
      case "subscription": {
        const { projection, profile, messageId, messageTimestamp } = authority;
        return yield* admit({
          ...base,
          kind: "twitchLatestSubscriber",
          data: { projection, profile, messageId, messageTimestamp },
        });
      }
      case "customPowerUp":
        return yield* admit({ ...base, kind: "nativePowerUp" });
      case "reward": {
        const enriched = yield* enrichReward(activity, authority);
        return yield* admit({
          ...base,
          kind: "nativeReward",
          activity: enriched,
        });
      }
      case "channelLifecycle": {
        const extra = structuredClone(
          yield* external((signal) =>
            authority.enrich(structuredClone(activity), signal),
          ),
        );
        const enriched = {
          ...activity,
          fields: { ...activity.fields, ...extra.fields },
          structuredFields: {
            ...activity.structuredFields,
            ...extra.structuredFields,
          },
        };
        return yield* admit({
          ...base,
          activity: enriched,
          ...(event.type === "channel.update"
            ? {
                kind: "channelMetadata" as const,
                data: { epoch: authority.epoch },
              }
            : { kind: "activity" as const }),
        });
      }
      case "hypeTrain": {
        const { generation } = yield* hypeTrainStatus(accountId).pipe(
          Effect.mapError(metricAdmissionError),
        );
        if (!isCurrent())
          return yield* Effect.fail(
            new AutomationInputAdmissionError(
              "superseded",
              "Hype Train account changed before enrichment.",
            ),
          );
        const extra = yield* external(async (signal) =>
          sharedChat(structuredClone(await authority.enrich(signal))),
        );
        return yield* admit({
          ...base,
          kind: "hypeTrain",
          data: { generation },
          activity: { ...activity, fields: { ...activity.fields, ...extra } },
        });
      }
      default:
        return yield* admit({ ...base, kind: "activity" });
    }
  });
}
