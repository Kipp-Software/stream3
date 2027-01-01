import * as Schema from "effect/Schema";
export const twitchGuestStarTypes = [
  "channel.guest_star_session.begin",
  "channel.guest_star_session.end",
  "channel.guest_star_guest.update",
  "channel.guest_star_settings.update",
] as const;
export type TwitchGuestStarEventType = (typeof twitchGuestStarTypes)[number];
export const isTwitchGuestStarEvent = (
  type: string,
): type is TwitchGuestStarEventType =>
  twitchGuestStarTypes.some((value) => value === type);
export const twitchGuestStarScopes = [
  "channel:read:guest_star",
  "channel:manage:guest_star",
  "moderator:read:guest_star",
  "moderator:manage:guest_star",
] as const;
export const twitchGuestStarStates = [
  "invited",
  "accepted",
  "ready",
  "backstage",
  "live",
  "removed",
] as const;
export const TwitchGuestStarStateSchema = Schema.Literals(
  twitchGuestStarStates,
);
export const TwitchGuestStarTriggerFilterSchema = Schema.Struct({
  state: TwitchGuestStarStateSchema,
});
export type TwitchGuestStarTriggerFilter =
  typeof TwitchGuestStarTriggerFilterSchema.Type;
export const matchesTwitchGuestStar = (
  filter: TwitchGuestStarTriggerFilter,
  fields: Record<string, unknown>,
) => fields.state === filter.state;
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const id = text(512),
  login = text(100),
  name = text(200),
  time = text(100);
const broadcaster = {
  broadcaster_user_id: id,
  broadcaster_user_login: login,
  broadcaster_user_name: name,
};
const host = {
  host_user_id: Schema.optional(id),
  host_user_login: Schema.optional(login),
  host_user_name: Schema.optional(name),
};
const coherentHost = Schema.makeFilter(
  (value: {
    host_user_id?: string;
    host_user_login?: string;
    host_user_name?: string;
  }) =>
    [value.host_user_id, value.host_user_login, value.host_user_name].every(
      (v) => v === undefined,
    ) ||
    [value.host_user_id, value.host_user_login, value.host_user_name].every(
      (v) => v !== undefined,
    ),
  { message: "Supply the complete host identity or omit it." },
);
export const TwitchGuestStarSessionBeginWireSchema = Schema.Struct({
  ...broadcaster,
  session_id: id,
  started_at: time,
});
export const TwitchGuestStarSessionEndWireSchema = Schema.Struct({
  ...broadcaster,
  ...host,
  session_id: id,
  started_at: time,
  ended_at: time,
}).check(coherentHost);
export const TwitchGuestStarGuestUpdateWireSchema = Schema.Struct({
  ...broadcaster,
  ...host,
  session_id: id,
  moderator_user_id: Schema.NullOr(id),
  moderator_user_login: Schema.NullOr(login),
  moderator_user_name: Schema.NullOr(name),
  guest_user_id: Schema.NullOr(id),
  guest_user_login: Schema.NullOr(login),
  guest_user_name: Schema.NullOr(name),
  slot_id: Schema.NullOr(id),
  state: Schema.NullOr(TwitchGuestStarStateSchema),
  host_video_enabled: Schema.NullOr(Schema.Boolean),
  host_audio_enabled: Schema.NullOr(Schema.Boolean),
  host_volume: Schema.NullOr(
    Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 0, maximum: 100 }),
    ),
  ),
}).check(
  coherentHost,
  Schema.makeFilter(
    (v) =>
      [v.guest_user_id, v.guest_user_login, v.guest_user_name].every(
        (x) => x === null,
      ) ||
      [v.guest_user_id, v.guest_user_login, v.guest_user_name].every(
        (x) => x !== null,
      ),
    { message: "Guest identity must be complete or null." },
  ),
  Schema.makeFilter(
    (v) =>
      [
        v.moderator_user_id,
        v.moderator_user_login,
        v.moderator_user_name,
      ].every((x) => x === null) ||
      [
        v.moderator_user_id,
        v.moderator_user_login,
        v.moderator_user_name,
      ].every((x) => x !== null),
    { message: "Moderator identity must be complete or null." },
  ),
);
export const TwitchGuestStarSettingsUpdateWireSchema = Schema.Struct({
  ...broadcaster,
  is_moderator_send_live_enabled: Schema.Boolean,
  is_browser_source_audio_enabled: Schema.Boolean,
  slot_count: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  group_layout: Schema.Literals([
    "tiled",
    "screenshare",
    "horizontal_top",
    "horizontal_bottom",
    "vertical_left",
    "vertical_right",
  ]),
});
const identity = {
  broadcaster_user_id: "12345",
  broadcaster_user_login: "channel",
  broadcaster_user_name: "Channel",
};
export function twitchGuestStarWireExample(
  type: TwitchGuestStarEventType,
): Record<string, string | number | boolean | null> {
  switch (type) {
    case "channel.guest_star_session.begin":
      return {
        ...identity,
        session_id: "session-example",
        started_at: "2026-10-23T12:00:00.123456789Z",
      };
    case "channel.guest_star_session.end":
      return {
        ...identity,
        session_id: "session-example",
        started_at: "2026-10-23T12:00:00.123456789Z",
        ended_at: "2026-10-23T13:00:00.123456789Z",
      };
    case "channel.guest_star_guest.update":
      return {
        ...identity,
        session_id: "session-example",
        moderator_user_id: null,
        moderator_user_login: null,
        moderator_user_name: null,
        guest_user_id: "45678",
        guest_user_login: "guest",
        guest_user_name: "Guest",
        slot_id: null,
        state: "accepted",
        host_video_enabled: null,
        host_audio_enabled: null,
        host_volume: null,
      };
    case "channel.guest_star_settings.update":
      return {
        ...identity,
        is_moderator_send_live_enabled: true,
        is_browser_source_audio_enabled: false,
        slot_count: 4,
        group_layout: "horizontal_top",
      };
  }
}
export function twitchGuestStarExample(
  type: TwitchGuestStarEventType,
): Record<string, string | number | boolean | null> {
  const wire = twitchGuestStarWireExample(type);
  switch (type) {
    case "channel.guest_star_session.begin":
      return {
        ...wire,
        account_id: "12345",
        sessionId: wire.session_id!,
        startedAt: wire.started_at!,
      };
    case "channel.guest_star_session.end":
      return {
        ...wire,
        account_id: "12345",
        sessionId: wire.session_id!,
        startedAt: wire.started_at!,
        endedAt: wire.ended_at!,
      };
    case "channel.guest_star_guest.update":
      return {
        ...wire,
        account_id: "12345",
        sessionId: wire.session_id!,
        guestUserId: "45678",
        guestUserLogin: "guest",
        guestUserName: "Guest",
        moderatorUserId: null,
        moderatorUserLogin: null,
        moderatorUserName: null,
        slotId: null,
        hostAudioEnabled: null,
        hostVideoEnabled: null,
        hostVolume: null,
      };
    case "channel.guest_star_settings.update":
      return {
        ...wire,
        account_id: "12345",
        isModeratorSendLiveEnabled: true,
        isBrowserSourceAudioEnabled: false,
        slotCount: 4,
        groupLayout: "horizontal_top",
      };
  }
}
export const twitchGuestStarLabels: Record<TwitchGuestStarEventType, string> = {
  "channel.guest_star_session.begin": "Twitch · Guest Star Session Begin",
  "channel.guest_star_session.end": "Twitch · Guest Star Session End",
  "channel.guest_star_guest.update": "Twitch · Guest Star Guest Update",
  "channel.guest_star_settings.update": "Twitch · Guest Star Settings Update",
};
export const twitchGuestStarFieldLabels: Record<string, string> = {
  session_id: "Session ID (raw)",
  sessionId: "Session ID",
  startedAt: "Started at (RFC3339)",
  endedAt: "Ended at (RFC3339)",
  slot_id: "Slot ID (raw)",
  slotId: "Slot ID",
  state: "Guest state",
  guest_user_id: "Guest ID (raw)",
  guest_user_login: "Guest login (raw)",
  guest_user_name: "Guest name (raw)",
  guestUserId: "Guest ID",
  guestUserLogin: "Guest login",
  guestUserName: "Guest name",
  moderatorUserId: "Moderator ID",
  moderatorUserLogin: "Moderator login",
  moderatorUserName: "Moderator name",
  host_audio_enabled: "Host audio (raw)",
  host_video_enabled: "Host video (raw)",
  host_volume: "Host volume (raw)",
  hostAudioEnabled: "Host audio",
  hostVideoEnabled: "Host video",
  hostVolume: "Host volume",
  group_layout: "Layout (raw)",
  groupLayout: "Layout",
  slot_count: "Slot count (raw)",
  slotCount: "Slot count",
  is_moderator_send_live_enabled: "Moderator live control (raw)",
  isModeratorSendLiveEnabled: "Moderator live control",
  is_browser_source_audio_enabled: "Browser audio (raw)",
  isBrowserSourceAudioEnabled: "Browser audio",
};
