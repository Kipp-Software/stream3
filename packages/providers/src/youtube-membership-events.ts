import * as Schema from "effect/Schema";
import {
  YoutubeModerationIdentitySchema,
  YoutubeMembershipCountSchema,
  YoutubeMembershipMonthsSchema,
  YoutubeNewSponsorFieldsSchema,
  YoutubeMembershipGiftFieldsSchema,
  YoutubeGiftMembershipReceivedFieldsSchema,
  YoutubeMemberMilestoneFieldsSchema,
  youtubeNewSponsorEvent,
  youtubeMembershipGiftEvent,
  youtubeGiftMembershipReceivedEvent,
  youtubeMemberMilestoneEvent,
  isProviderTimestamp,
  type Activity,
  type YoutubeMembershipEvent,
  type YoutubeMembershipFields,
  type YoutubeMembershipClassification,
} from "@stream3/contracts";
import {
  YoutubeEventAuthorSchema,
  youtubeEventSnippetFields,
  youtubeEventAuthorId,
  youtubeEventFields,
  type YoutubeEventContext,
} from "./youtube-event-fields";
const text = Schema.String.check(Schema.isMaxLength(2000));
const id = YoutubeModerationIdentitySchema;
const author = { authorDetails: Schema.optional(YoutubeEventAuthorSchema) };
const sponsor = Schema.Struct({
  id,
  ...author,
  snippet: Schema.Struct({
    ...youtubeEventSnippetFields,
    type: Schema.Literal("newSponsorEvent"),
    newSponsorDetails: Schema.optional(
      Schema.Struct({
        memberLevelName: Schema.optional(text),
        isUpgrade: Schema.optional(Schema.Boolean),
      }),
    ),
  }),
});
const gift = Schema.Struct({
  id,
  ...author,
  snippet: Schema.Struct({
    ...youtubeEventSnippetFields,
    type: Schema.Literal("membershipGiftingEvent"),
    membershipGiftingDetails: Schema.optional(
      Schema.Struct({
        giftMembershipsCount: Schema.optional(YoutubeMembershipCountSchema),
        giftMembershipsLevelName: Schema.optional(text),
      }),
    ),
  }),
});
const received = Schema.Struct({
  id,
  ...author,
  snippet: Schema.Struct({
    ...youtubeEventSnippetFields,
    type: Schema.Literal("giftMembershipReceivedEvent"),
    giftMembershipReceivedDetails: Schema.optional(
      Schema.Struct({
        memberLevelName: Schema.optional(text),
        gifterChannelId: Schema.optional(id),
        associatedMembershipGiftingMessageId: Schema.optional(id),
      }),
    ),
  }),
});
const milestone = Schema.Struct({
  id,
  ...author,
  snippet: Schema.Struct({
    ...youtubeEventSnippetFields,
    type: Schema.Literal("memberMilestoneChatEvent"),
    memberMilestoneChatDetails: Schema.optional(
      Schema.Struct({
        memberLevelName: Schema.optional(text),
        memberMonth: Schema.optional(YoutubeMembershipMonthsSchema),
        userComment: Schema.optional(text),
      }),
    ),
  }),
});
const wireSchema = Schema.Union([sponsor, gift, received, milestone]);
export const youtubeMembershipProviderTypes = [
  "newSponsorEvent",
  "membershipGiftingEvent",
  "giftMembershipReceivedEvent",
  "memberMilestoneChatEvent",
] as const;
export type YoutubeMembershipProviderType =
  (typeof youtubeMembershipProviderTypes)[number];
const events: Record<YoutubeMembershipProviderType, YoutubeMembershipEvent> = {
  newSponsorEvent: youtubeNewSponsorEvent,
  membershipGiftingEvent: youtubeMembershipGiftEvent,
  giftMembershipReceivedEvent: youtubeGiftMembershipReceivedEvent,
  memberMilestoneChatEvent: youtubeMemberMilestoneEvent,
};
export function isYoutubeMembershipType(
  type: string,
): type is YoutubeMembershipProviderType {
  return youtubeMembershipProviderTypes.some((candidate) => candidate === type);
}
export function youtubeMembershipEvent(
  type: YoutubeMembershipProviderType,
): YoutubeMembershipEvent {
  return events[type];
}
export class YoutubeMembershipPayloadError extends Error {
  constructor() {
    super(
      "YouTube membership requires consistent supported public identity, timestamp, classification, level, quantity and message fields.",
    );
  }
}
function decode(type: YoutubeMembershipProviderType, value: unknown) {
  const payload = Schema.decodeUnknownSync(wireSchema)(value);
  if (
    payload.snippet.type !== type ||
    !isProviderTimestamp(payload.snippet.publishedAt)
  )
    throw new YoutubeMembershipPayloadError();
  return { payload, authorId: youtubeEventAuthorId(payload) };
}
export type YoutubeMembershipSelectedPayload = ReturnType<
  typeof decode
>["payload"];
export type YoutubeMembershipActivity = Partial<Activity> & {
  type: "subscription" | "upgrade" | "gift" | "gift_received" | "resub";
};
export type YoutubeMembershipIdentity = {
  readonly accountId: string;
  readonly liveChatId: string;
  readonly messageId: string;
  readonly publishedAt: string;
  readonly authorId?: string;
};
export type YoutubeMembershipProjection = {
  readonly payload: YoutubeMembershipSelectedPayload;
  readonly eventType: YoutubeMembershipEvent;
  readonly fields: YoutubeMembershipFields;
  readonly identity: YoutubeMembershipIdentity;
  readonly classification: YoutubeMembershipClassification;
  readonly activity: YoutubeMembershipActivity | undefined;
};
function activityFrom(
  selected: ReturnType<typeof decode>,
): YoutubeMembershipActivity | undefined {
  const { payload, authorId } = selected,
    snippet = payload.snippet;
  const common = {
    channelId: snippet.liveChatId,
    resourceId: payload.id,
    actor:
      authorId === undefined
        ? null
        : { provider: "youtube" as const, userId: authorId },
    ...(payload.authorDetails?.displayName === undefined
      ? {}
      : { name: payload.authorDetails.displayName }),
  };
  switch (snippet.type) {
    case "newSponsorEvent": {
      const details = snippet.newSponsorDetails;
      if (details?.isUpgrade === undefined) return;
      return {
        ...common,
        type: details.isUpgrade ? "upgrade" : "subscription",
        detail: details.isUpgrade ? "Upgraded membership" : "Became a member",
        quantity: 1,
        unit: "memberships",
        ...(details.memberLevelName === undefined
          ? {}
          : { level: details.memberLevelName }),
      };
    }
    case "membershipGiftingEvent": {
      const details = snippet.membershipGiftingDetails;
      if (details?.giftMembershipsCount === undefined) return;
      return {
        ...common,
        type: "gift",
        detail: `Gifted ${details.giftMembershipsCount} memberships`,
        quantity: details.giftMembershipsCount,
        unit: "memberships",
        ...(details.giftMembershipsLevelName === undefined
          ? {}
          : { level: details.giftMembershipsLevelName }),
      };
    }
    case "giftMembershipReceivedEvent": {
      const details = snippet.giftMembershipReceivedDetails;
      return {
        ...common,
        type: "gift_received",
        detail: "Received a gift membership",
        quantity: 1,
        unit: "memberships",
        ...(details?.memberLevelName === undefined
          ? {}
          : { level: details.memberLevelName }),
        ...(details?.associatedMembershipGiftingMessageId === undefined
          ? {}
          : { relatedEventId: details.associatedMembershipGiftingMessageId }),
      };
    }
    case "memberMilestoneChatEvent": {
      const details = snippet.memberMilestoneChatDetails;
      return {
        ...common,
        type: "resub",
        detail: "Shared a member milestone",
        ...(details?.memberMonth === undefined
          ? {}
          : { months: details.memberMonth }),
        ...(details?.memberLevelName === undefined
          ? {}
          : { level: details.memberLevelName }),
        ...(details?.userComment === undefined
          ? {}
          : { message: details.userComment }),
      };
    }
  }
}
/** The generic canonical owner uses the same strict decoder, without fabricating a captured account. */
export function projectYoutubeMembershipActivity(
  type: YoutubeMembershipProviderType,
  payload: unknown,
): YoutubeMembershipActivity | undefined {
  try {
    return activityFrom(decode(type, payload));
  } catch {
    throw new YoutubeMembershipPayloadError();
  }
}
export function projectYoutubeMembership(
  type: YoutubeMembershipProviderType,
  value: unknown,
  context: YoutubeEventContext,
): YoutubeMembershipProjection {
  try {
    const selected = decode(type, value),
      { payload, authorId } = selected,
      snippet = payload.snippet;
    const common = youtubeEventFields(payload, context);
    let fields: YoutubeMembershipFields;
    switch (snippet.type) {
      case "newSponsorEvent": {
        const details = snippet.newSponsorDetails,
          isUpgrade = details?.isUpgrade;
        fields = Schema.decodeUnknownSync(YoutubeNewSponsorFieldsSchema)({
          ...common,
          providerType: snippet.type,
          classification:
            isUpgrade === undefined ? "unknown" : isUpgrade ? "upgrade" : "new",
          canonical_status:
            isUpgrade === undefined ? "unavailable" : "available",
          ...(isUpgrade === undefined ? {} : { isUpgrade }),
          ...(details?.memberLevelName === undefined
            ? {}
            : { levelName: details.memberLevelName }),
        });
        break;
      }
      case "membershipGiftingEvent": {
        const details = snippet.membershipGiftingDetails;
        fields = Schema.decodeUnknownSync(YoutubeMembershipGiftFieldsSchema)({
          ...common,
          providerType: snippet.type,
          classification: "gift",
          canonical_status:
            details?.giftMembershipsCount === undefined
              ? "unavailable"
              : "available",
          id: payload.id,
          ...(details?.giftMembershipsCount === undefined
            ? {}
            : { count: details.giftMembershipsCount }),
          ...(details?.giftMembershipsLevelName === undefined
            ? {}
            : { tier: details.giftMembershipsLevelName }),
        });
        break;
      }
      case "giftMembershipReceivedEvent": {
        const details = snippet.giftMembershipReceivedDetails;
        fields = Schema.decodeUnknownSync(
          YoutubeGiftMembershipReceivedFieldsSchema,
        )({
          ...common,
          providerType: snippet.type,
          classification: "gift_received",
          canonical_status: "available",
          id: payload.id,
          ...(details?.memberLevelName === undefined
            ? {}
            : { tier: details.memberLevelName }),
          ...(details?.gifterChannelId === undefined
            ? {}
            : {
                gifterUserId: details.gifterChannelId,
                gifterUserType: "youtube",
              }),
          ...(details?.associatedMembershipGiftingMessageId === undefined
            ? {}
            : {
                associatedMembershipGiftingMessageId:
                  details.associatedMembershipGiftingMessageId,
              }),
        });
        break;
      }
      case "memberMilestoneChatEvent": {
        const details = snippet.memberMilestoneChatDetails;
        fields = Schema.decodeUnknownSync(YoutubeMemberMilestoneFieldsSchema)({
          ...common,
          providerType: snippet.type,
          classification: "milestone",
          canonical_status: "available",
          ...(details?.memberMonth === undefined
            ? {}
            : { months: details.memberMonth }),
          ...(details?.memberLevelName === undefined
            ? {}
            : { levelName: details.memberLevelName }),
          ...(details?.userComment === undefined
            ? {}
            : { message: details.userComment }),
        });
        break;
      }
    }
    return {
      payload,
      eventType: youtubeMembershipEvent(type),
      fields,
      classification: fields.classification,
      identity: {
        accountId: context.accountId,
        liveChatId: context.liveChatId,
        messageId: payload.id,
        publishedAt: snippet.publishedAt,
        ...(authorId === undefined ? {} : { authorId }),
      },
      activity: activityFrom(selected),
    };
  } catch {
    throw new YoutubeMembershipPayloadError();
  }
}
