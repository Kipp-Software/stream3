import type { TwitchPyramidCapture } from "./twitch-pyramids.ts";
import type { YoutubePollProjection } from "@stream3/providers/youtube-poll-events";
import type { TwitchLatestSubscriberProjection } from "@stream3/providers/twitch-latest-subscriber";
import {
  twitchCustomPowerUpReadScopes,
  type Activity,
  type PlatformEvent,
  type TwitchConnectionProfile,
  type TwitchIrcMetadataCapture,
  type TwitchChatMessageOriginFields,
  type TwitchChatContextFacts,
  type TwitchRewardRedemptionFacts,
} from "@stream3/contracts";
import type { TwitchChannelCoordinationProjection } from "@stream3/providers/twitch-channel-coordination";
import type { ChatAuthority, EventChatBinding } from "../chat/authority.ts";
type AudienceBinding = {
  accountId: string;
  channelId: string;
  isCurrent: () => boolean;
};
type AudienceAuthority = AudienceBinding & { provider: "twitch" };
export type YoutubePollDelivery = {
  readonly id: string;
  readonly observedAt: number;
  readonly continuity: "continuous" | "partial";
  readonly provenance:
    | "message"
    | "active-snapshot"
    | "message-and-snapshot"
    | "conflicting-snapshot";
  readonly projection: YoutubePollProjection;
};
export type YoutubeChatContext = {
  readonly videoId: string;
  readonly incarnation: string;
  readonly workerStartedAt: number;
  readonly sourceStartedAt?: number;
  readonly historyStartedAt?: number;
  /** Additional monitored chats admit automation but never change selected chat display. */
  readonly display?: boolean;
};
export type YoutubeSupportBinding = {
  accountId: string;
  videoId: string;
  liveChatId: string;
  incarnation: string;
  workerStartedAt: number;
  poll?: YoutubePollDelivery;
  display?: boolean;
  isCurrent: () => boolean;
};
export type YoutubeAuthority = Omit<YoutubeSupportBinding, "poll"> & {
  provider: "youtube";
} & (
    | { kind: "youtubePoll"; poll: YoutubePollDelivery }
    | { kind: "youtubeSupport" }
  );

/** Establish immutable packet identity here. The journal rechecks mutable ownership at commit. */
export function captureYoutubeAuthority(
  event: PlatformEvent,
  selected: YoutubeSupportBinding,
  display: boolean,
  isCurrent: () => boolean,
): YoutubeAuthority {
  const poll = selected.poll;
  if (
    event.type === "pollEvent"
      ? !poll ||
        !poll.id.startsWith(`youtube-poll:${selected.incarnation}:`) ||
        !/^\d+:\d+$/.test(
          poll.id.slice(`youtube-poll:${selected.incarnation}:`.length),
        ) ||
        !Number.isSafeInteger(poll.observedAt) ||
        poll.observedAt < 0 ||
        !["continuous", "partial"].includes(poll.continuity) ||
        ![
          "message",
          "active-snapshot",
          "message-and-snapshot",
          "conflicting-snapshot",
        ].includes(poll.provenance) ||
        poll.projection.identity.accountId !== selected.accountId ||
        poll.projection.identity.liveChatId !== selected.liveChatId ||
        poll.projection.baseFields.broadcastId !== selected.videoId ||
        poll.projection.identity.messageId !== event.id ||
        Date.parse(poll.projection.identity.publishedAt) !== event.observedAt ||
        JSON.stringify(poll.projection.payload) !==
          JSON.stringify(event.payload)
      : poll !== undefined
  )
    throw new Error(
      "YouTube poll delivery requires matching captured packet authority.",
    );

  const binding = {
    provider: "youtube" as const,
    accountId: selected.accountId,
    videoId: selected.videoId,
    liveChatId: selected.liveChatId,
    incarnation: selected.incarnation,
    workerStartedAt: selected.workerStartedAt,
    display,
    isCurrent,
  };
  return poll
    ? { ...binding, kind: "youtubePoll", poll }
    : { ...binding, kind: "youtubeSupport" };
}

/** Captured internal callback authority; never accepted from event fields or HTTP input. */
export type AccountEventAuthority =
  | YoutubeAuthority
  | {
      kind: "chat";
      authority: ChatAuthority;
      youtube?: YoutubeChatContext & {
        readonly isCurrent: () => boolean;
        readonly isSourceCurrent: () => boolean;
        readonly isHistoryCurrent: () => boolean;
      };
      twitch?: {
        profile: TwitchConnectionProfile;
        capture?: TwitchIrcMetadataCapture;
        context?: (
          origin: TwitchChatMessageOriginFields,
        ) => Promise<TwitchChatContextFacts>;
        pyramid?: TwitchPyramidCapture;
        report: (error: string | null) => void;
      };
    }
  | ({
      kind: "channelLifecycle";
      epoch: string;
      enrich: (
        activity: Activity,
        signal?: AbortSignal,
      ) => Promise<Pick<Activity, "fields" | "structuredFields">>;
    } & AudienceAuthority)
  | ({
      kind: "hypeTrain";
      enrich: (signal?: AbortSignal) => Promise<{
        isInSharedChat: boolean;
        isSharedChatHost: boolean;
      }>;
    } & AudienceAuthority)
  | ({ kind: "cheerRaid" } & AudienceAuthority)
  | ({ kind: "subscriptionActivity" } & AudienceAuthority)
  | ({ kind: "poll" } & AudienceAuthority)
  | ({ kind: "prediction" } & AudienceAuthority)
  | ({
      kind: "reward";
      enrich?: (
        rewardId: string,
        userId: string,
        signal?: AbortSignal,
      ) => Promise<{
        settings?: TwitchRewardRedemptionFacts;
        settingsObservedAt?: number;
        subscription_status: "available" | "missing-permission" | "unavailable";
        isSubscribed?: boolean;
      }>;
    } & AudienceAuthority)
  | ({ kind: "automaticReward" } & AudienceAuthority)
  | ({ kind: "customPowerUp" } & AudienceAuthority)
  | ({ kind: "bitsUse" } & AudienceAuthority)
  | ({ kind: "charityDonation" } & AudienceAuthority)
  | ({ kind: "chatSettings"; epoch: string } & AudienceAuthority)
  | ({
      kind: "chatNotification";
      capture?: TwitchIrcMetadataCapture;
    } & AudienceAuthority)
  | ({
      kind: "subscription";
      profile: TwitchConnectionProfile;
      projection: TwitchLatestSubscriberProjection;
      messageId: string;
      messageTimestamp: string;
    } & AudienceAuthority)
  | ({
      kind: "channelCoordination";
      projection: TwitchChannelCoordinationProjection;
      enrich: (
        signal?: AbortSignal,
      ) => Promise<TwitchChannelCoordinationProjection>;
    } & AudienceAuthority);
export type EventBinding =
  | ({ kind: "youtubeSupport" } & YoutubeSupportBinding)
  | ({
      kind: "chat";
      epoch?: string;
      receivedAt?: number;
      capture?: TwitchIrcMetadataCapture;
      pyramid?: TwitchPyramidCapture;
      youtube?: YoutubeChatContext & {
        readonly isSourceCurrent?: () => boolean;
        readonly isHistoryCurrent?: () => boolean;
      };
    } & EventChatBinding)
  | ({ kind: "channelLifecycle"; epoch: string } & AudienceBinding)
  | ({ kind: "hypeTrain" } & AudienceBinding)
  | ({ kind: "cheerRaid" } & AudienceBinding)
  | ({ kind: "subscriptionActivity" } & AudienceBinding)
  | ({ kind: "poll" } & AudienceBinding)
  | ({ kind: "prediction" } & AudienceBinding)
  | ({ kind: "reward" } & AudienceBinding)
  | ({ kind: "automaticReward" } & AudienceBinding)
  | ({ kind: "customPowerUp" } & AudienceBinding)
  | ({ kind: "bitsUse" } & AudienceBinding)
  | ({ kind: "charityDonation" } & AudienceBinding)
  | ({ kind: "chatSettings"; epoch: string } & AudienceBinding)
  | ({
      kind: "chatNotification";
      receivedAt?: number;
      capture?: TwitchIrcMetadataCapture;
    } & AudienceBinding)
  | ({
      kind: "subscription";
      projection: TwitchLatestSubscriberProjection;
      messageId: string;
      messageTimestamp: string;
    } & AudienceBinding)
  | ({ kind: "channelCoordination" } & AudienceBinding);

export const twitchCapturedEventScopes: Record<
  Exclude<EventBinding["kind"], "chat" | "youtubeSupport">,
  readonly string[]
> = {
  cheerRaid: [],
  subscriptionActivity: ["channel:read:subscriptions"],
  channelLifecycle: [],
  hypeTrain: ["channel:read:hype_train"],
  chatSettings: ["user:read:chat"],
  channelCoordination: [],
  chatNotification: ["user:read:chat"],
  subscription: ["channel:read:subscriptions"],
  poll: ["channel:read:polls", "channel:manage:polls"],
  prediction: ["channel:read:predictions", "channel:manage:predictions"],
  reward: ["channel:read:redemptions", "channel:manage:redemptions"],
  automaticReward: ["channel:read:redemptions", "channel:manage:redemptions"],
  customPowerUp: twitchCustomPowerUpReadScopes,
  bitsUse: ["bits:read"],
  charityDonation: ["channel:read:charity"],
};
