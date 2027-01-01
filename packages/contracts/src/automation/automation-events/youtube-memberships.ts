import { defineCatalog } from "../automation-catalog-core";
import { defineSchemaEvent } from "../automation-event-fields";
import { youtubeCommonLabels } from "./youtube";
import {
  YoutubeNewSponsorFieldsSchema,
  YoutubeMembershipGiftFieldsSchema,
  YoutubeGiftMembershipReceivedFieldsSchema,
  YoutubeMemberMilestoneFieldsSchema,
  youtubeNewSponsorEvent,
  youtubeMembershipGiftEvent,
  youtubeGiftMembershipReceivedEvent,
  youtubeMemberMilestoneEvent,
  youtubeNewSponsorExample,
  youtubeMembershipGiftExample,
  youtubeGiftMembershipReceivedExample,
  youtubeMemberMilestoneExample,
} from "../../youtube/youtube-membership-events";

const labels = {
  ...youtubeCommonLabels,
  classification: "Announcement classification",
  canonical_status: "Canonical activity availability",
  id: "Message ID (source alias)",
  isUpgrade: "Observed upgrade",
  levelName: "Membership level name",
  count: "Reported gifted memberships",
  tier: "Membership level name (source alias)",
  months: "Announced membership months",
  message: "Member comment",
  gifterUserId: "Gifter channel ID",
  gifterUserType: "Gifter platform",
  associatedMembershipGiftingMessageId: "Associated purchase message ID",
};
export const youtubeMembershipAutomationEvents = defineCatalog({
  "youtube:stream3.youtube.new_sponsor": defineSchemaEvent({
    source: "youtube",
    event: youtubeNewSponsorEvent,
    visibility: "public",
    delivery: "durable",
    payload: YoutubeNewSponsorFieldsSchema,
    example: youtubeNewSponsorExample,
    labels,
    presets: [
      {
        placement: { root: "youtube", group: "audience" },
        key: "youtube:stream3.youtube.new_sponsor",
        event: youtubeNewSponsorEvent,
        label: "YouTube New Sponsor / announcements",
        source: "youtube",
        platform: "youtube",
      },
    ],
  }),
  "youtube:stream3.youtube.membership_gift": defineSchemaEvent({
    source: "youtube",
    event: youtubeMembershipGiftEvent,
    visibility: "public",
    delivery: "durable",
    payload: YoutubeMembershipGiftFieldsSchema,
    example: youtubeMembershipGiftExample,
    labels,
    presets: [
      {
        placement: { root: "youtube", group: "audience" },
        key: "youtube:stream3.youtube.membership_gift",
        event: youtubeMembershipGiftEvent,
        label: "YouTube Membership Gift / source fields",
        source: "youtube",
        platform: "youtube",
      },
    ],
  }),
  "youtube:stream3.youtube.gift_membership_received": defineSchemaEvent({
    source: "youtube",
    event: youtubeGiftMembershipReceivedEvent,
    visibility: "public",
    delivery: "durable",
    payload: YoutubeGiftMembershipReceivedFieldsSchema,
    example: youtubeGiftMembershipReceivedExample,
    labels,
    presets: [
      {
        placement: { root: "youtube", group: "audience" },
        key: "youtube:stream3.youtube.gift_membership_received",
        event: youtubeGiftMembershipReceivedEvent,
        label: "YouTube Gift Membership Received / source fields",
        source: "youtube",
        platform: "youtube",
      },
    ],
  }),
  "youtube:stream3.youtube.member_milestone": defineSchemaEvent({
    source: "youtube",
    event: youtubeMemberMilestoneEvent,
    visibility: "public",
    delivery: "durable",
    payload: YoutubeMemberMilestoneFieldsSchema,
    example: youtubeMemberMilestoneExample,
    labels,
    presets: [
      {
        placement: { root: "youtube", group: "audience" },
        key: "youtube:stream3.youtube.member_milestone",
        event: youtubeMemberMilestoneEvent,
        label: "YouTube Member Milestone / source fields",
        source: "youtube",
        platform: "youtube",
      },
    ],
  }),
});
