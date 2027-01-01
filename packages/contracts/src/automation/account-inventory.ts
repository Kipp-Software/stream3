import * as Schema from "effect/Schema";
import { TwitchKnownUserSchema } from "../twitch/twitch-users";
import {
  YoutubeBroadcastMonitoringRowSchema,
  YoutubeBroadcastMonitoringStatusSchema,
} from "../youtube/youtube-broadcast-monitoring";
import { AudienceResourcesSchema } from "./audience";

export const rosterPageSize = 40;
export const rewardPageSize = 8;
export const broadcastPageSize = 10;
const page = {
  accountId: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(512),
  ),
  nextCursor: Schema.NullOr(Schema.String.check(Schema.isUUID())),
};
const total = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const user = TwitchKnownUserSchema.fields;
export const TwitchRosterPageSchema = Schema.Struct({
  ...page,
  role: Schema.Literals(["moderator", "vip"]),
  users: Schema.Array(
    Schema.Struct({ id: user.id, login: user.login, name: user.name }),
  ).check(Schema.isMaxLength(rosterPageSize)),
});
export const RewardInventoryPageSchema = Schema.Struct({
  ...page,
  provider: Schema.Literals(["twitch", "kick"]),
  canManage: Schema.Boolean,
  total,
  rewards: AudienceResourcesSchema.fields.rewards.check(
    Schema.isMaxLength(rewardPageSize),
  ),
});
const monitoring = YoutubeBroadcastMonitoringStatusSchema.fields;
export const YoutubeBroadcastPageSchema = Schema.Struct({
  ...page,
  revision: monitoring.revision,
  updatedAt: monitoring.updatedAt,
  health: monitoring.health,
  autoMonitorLive: Schema.Boolean,
  total,
  latestMonitoredId: Schema.NullOr(
    YoutubeBroadcastMonitoringRowSchema.fields.id,
  ),
  latestPublishedId: Schema.NullOr(
    YoutubeBroadcastMonitoringRowSchema.fields.id,
  ),
  broadcasts: Schema.Array(YoutubeBroadcastMonitoringRowSchema).check(
    Schema.isMaxLength(broadcastPageSize),
  ),
});
export const inventoryExamples = {
  roster: {
    accountId: "123",
    role: "moderator",
    users: [{ id: "456", name: "Viewer", login: "viewer" }],
    nextCursor: null,
  },
  rewards: {
    accountId: "123",
    provider: "twitch",
    canManage: true,
    total: 1,
    rewards: [
      {
        id: "example",
        title: "Hydrate",
        cost: 100,
        prompt: "",
        enabled: true,
        paused: false,
        manageable: true,
      },
    ],
    nextCursor: null,
  },
  broadcasts: {
    accountId: "channel",
    revision: 1,
    autoMonitorLive: true,
    health: "ready",
    updatedAt: 1000,
    total: 1,
    latestMonitoredId: "broadcast",
    latestPublishedId: "broadcast",
    broadcasts: [{ id: "broadcast", title: "Stream", monitoring: true }],
    nextCursor: null,
  },
};
