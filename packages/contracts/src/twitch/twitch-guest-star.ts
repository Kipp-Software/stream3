import * as Schema from "effect/Schema";
import type {
  AutomationPlatformOperation,
  AutomationPlatformResult,
} from "../automation/automation-platform";
import { twitchGuestStarScopes } from "./twitch-guest-star-events";
import { normalizeTwitchUserLogin } from "./twitch-login";
import { parseWholeDecimal } from "../infrastructure/whole-decimal";

export const twitchGuestStarReadScopes = twitchGuestStarScopes;
export const twitchGuestStarManageScopes = [
  "channel:manage:guest_star",
  "moderator:manage:guest_star",
] as const;
export const twitchGuestStarGuestLimit = 16;
export const twitchGuestStarInviteLimit = 32;
const text = (maximum: number) =>
  Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(maximum),
    Schema.makeFilter((value) =>
      value
        .split("")
        .every(
          (character) =>
            character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127,
        ),
    ),
  );
export const TwitchGuestStarSessionIdSchema = text(100);
export const TwitchGuestStarUserIdSchema = text(100).check(
  Schema.isPattern(/^[1-9][0-9]*$/),
);
export const TwitchGuestStarReadSlotSchema = text(100).check(
  Schema.isPattern(/^(?:0|[1-9][0-9]*|SCREENSHARE)$/),
);
export const TwitchGuestStarSlotCountSchema = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: 6 }),
);
export const TwitchGuestStarLayoutSchema = text(100);
export const TwitchGuestStarVolumeSchema = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: 100 }),
);
export const TwitchGuestStarMediaSchema = Schema.Struct({
  is_available: Schema.optional(Schema.Boolean),
  is_host_enabled: Schema.optional(Schema.Boolean),
  is_guest_enabled: Schema.optional(Schema.Boolean),
});
export const twitchGuestStarGuestFacts = {
  user_id: Schema.optional(TwitchGuestStarUserIdSchema),
  user_display_name: Schema.optional(text(200)),
  user_login: Schema.optional(
    text(25).check(Schema.isPattern(/^[a-zA-Z0-9_]+$/)),
  ),
  is_live: Schema.optional(Schema.Boolean),
  volume: Schema.optional(TwitchGuestStarVolumeSchema),
  assigned_at: Schema.optional(text(100)),
  audio_settings: Schema.optional(TwitchGuestStarMediaSchema),
  video_settings: Schema.optional(TwitchGuestStarMediaSchema),
};
export const TwitchGuestStarGuestSchema = Schema.Struct({
  slot_id: TwitchGuestStarReadSlotSchema,
  ...twitchGuestStarGuestFacts,
});
export const TwitchGuestStarInviteSchema = Schema.Struct({
  user_id: TwitchGuestStarUserIdSchema,
  status: Schema.Literals(["INVITED", "ACCEPTED", "READY"]),
  invited_at: Schema.optional(text(100)),
  is_video_enabled: Schema.optional(Schema.Boolean),
  is_audio_enabled: Schema.optional(Schema.Boolean),
  is_video_available: Schema.optional(Schema.Boolean),
  is_audio_available: Schema.optional(Schema.Boolean),
});
export const TwitchGuestStarSettingsResultSchema = Schema.Struct({
  slot_count: TwitchGuestStarSlotCountSchema,
  group_layout: Schema.optional(TwitchGuestStarLayoutSchema),
  is_moderator_send_live_enabled: Schema.optional(Schema.Boolean),
  is_browser_source_audio_enabled: Schema.optional(Schema.Boolean),
});
const guests = Schema.mutable(Schema.Array(TwitchGuestStarGuestSchema)).check(
  Schema.isMaxLength(twitchGuestStarGuestLimit),
  Schema.makeFilter(
    (rows) => new Set(rows.map((row) => row.slot_id)).size === rows.length,
  ),
);
const invites = Schema.mutable(Schema.Array(TwitchGuestStarInviteSchema)).check(
  Schema.isMaxLength(twitchGuestStarInviteLimit),
  Schema.makeFilter(
    (rows) => new Set(rows.map((row) => row.user_id)).size === rows.length,
  ),
);
export const TwitchGuestStarSessionResultSchema = Schema.Union([
  Schema.Struct({
    found: Schema.Literal(false),
    guests: Schema.mutable(Schema.Array(TwitchGuestStarGuestSchema)).check(
      Schema.isMaxLength(0),
    ),
  }),
  Schema.Struct({
    found: Schema.Literal(true),
    session_id: TwitchGuestStarSessionIdSchema,
    guests,
  }),
]);
export const TwitchGuestStarInvitesResultSchema = Schema.Union([
  Schema.Struct({
    found: Schema.Literal(false),
    invites: Schema.mutable(Schema.Array(TwitchGuestStarInviteSchema)).check(
      Schema.isMaxLength(0),
    ),
  }),
  Schema.Struct({
    found: Schema.Literal(true),
    session_id: TwitchGuestStarSessionIdSchema,
    invites,
  }),
]);
const assignSlot = Schema.Literals(["1", "2", "3", "4", "5", "6"]);
export const TwitchGuestStarSlotAssignPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-guest-star-slot-assign"),
  account_id: TwitchGuestStarUserIdSchema,
  moderator_id: TwitchGuestStarUserIdSchema,
  session_id: TwitchGuestStarSessionIdSchema,
  guest_id: TwitchGuestStarUserIdSchema,
  guest_login: text(25).check(Schema.isPattern(/^[a-z0-9_]+$/)),
  slot_id: assignSlot,
  slot_count: TwitchGuestStarSlotCountSchema,
}).check(
  Schema.makeFilter(
    (value) =>
      value.account_id === value.moderator_id &&
      value.account_id !== value.guest_id &&
      Number(value.slot_id) <= value.slot_count,
  ),
);
export const TwitchGuestStarSlotAssignResultSchema = Schema.Struct({
  acknowledged: Schema.Literal(true),
  session_id: TwitchGuestStarSessionIdSchema,
  guest_id: TwitchGuestStarUserIdSchema,
  slot_id: assignSlot,
});
export const TwitchGuestStarWriteLayoutSchema = Schema.Literals([
  "TILED_LAYOUT",
  "SCREENSHARE_LAYOUT",
  "HORIZONTAL_LAYOUT",
  "VERTICAL_LAYOUT",
]);
const nonemptyPatch = (value: object) =>
  Object.values(value).some((field) => field !== undefined);
export const TwitchGuestStarSlotSettingsPatchSchema = Schema.Struct({
  is_audio_enabled: Schema.optional(Schema.Boolean),
  is_video_enabled: Schema.optional(Schema.Boolean),
  is_live: Schema.optional(Schema.Boolean),
  volume: Schema.optional(TwitchGuestStarVolumeSchema),
}).check(Schema.makeFilter(nonemptyPatch));
export const TwitchGuestStarSettingsPatchSchema = Schema.Struct({
  is_moderator_send_live_enabled: Schema.optional(Schema.Boolean),
  slot_count: Schema.optional(TwitchGuestStarSlotCountSchema),
  is_browser_source_audio_enabled: Schema.optional(Schema.Boolean),
  group_layout: Schema.optional(TwitchGuestStarWriteLayoutSchema),
  regenerate_browser_sources: Schema.optional(Schema.Boolean),
}).check(Schema.makeFilter(nonemptyPatch));
const account = { account_id: TwitchGuestStarUserIdSchema };
const session = { ...account, session_id: TwitchGuestStarSessionIdSchema };
const moderated = { ...session, moderator_id: TwitchGuestStarUserIdSchema };
const targeted = {
  ...moderated,
  guest_id: TwitchGuestStarUserIdSchema,
  guest_login: text(25).check(Schema.isPattern(/^[a-z0-9_]+$/)),
};
const sameModerator = (value: { account_id: string; moderator_id: string }) =>
  value.account_id === value.moderator_id;
export const TwitchGuestStarSessionCreatePlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-guest-star-session-create"),
  ...account,
});
export const TwitchGuestStarSessionEndPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-guest-star-session-end"),
  ...session,
});
export const TwitchGuestStarInviteSendPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-guest-star-invite-send"),
  ...targeted,
}).check(Schema.makeFilter(sameModerator));
export const TwitchGuestStarInviteDeletePlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-guest-star-invite-delete"),
  ...targeted,
}).check(Schema.makeFilter(sameModerator));
export const TwitchGuestStarSlotDeletePlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-guest-star-slot-delete"),
  ...targeted,
  slot_id: TwitchGuestStarReadSlotSchema,
}).check(Schema.makeFilter(sameModerator));
export const TwitchGuestStarSlotUpdatePlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-guest-star-slot-update"),
  ...moderated,
  source_slot_id: TwitchGuestStarReadSlotSchema,
  destination_slot_id: Schema.optional(TwitchGuestStarReadSlotSchema),
}).check(Schema.makeFilter(sameModerator));
export const TwitchGuestStarSlotSettingsUpdatePlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-guest-star-slot-settings-update"),
  ...moderated,
  slot_id: TwitchGuestStarReadSlotSchema,
  patch: TwitchGuestStarSlotSettingsPatchSchema,
}).check(Schema.makeFilter(sameModerator));
export const TwitchGuestStarSettingsUpdatePlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-guest-star-settings-update"),
  ...account,
  patch: TwitchGuestStarSettingsPatchSchema,
});
export const TwitchGuestStarMutationPlanSchema = Schema.Union([
  TwitchGuestStarSlotAssignPlanSchema,
  TwitchGuestStarSessionCreatePlanSchema,
  TwitchGuestStarSessionEndPlanSchema,
  TwitchGuestStarInviteSendPlanSchema,
  TwitchGuestStarInviteDeletePlanSchema,
  TwitchGuestStarSlotDeletePlanSchema,
  TwitchGuestStarSlotUpdatePlanSchema,
  TwitchGuestStarSlotSettingsUpdatePlanSchema,
  TwitchGuestStarSettingsUpdatePlanSchema,
]);
export type TwitchGuestStarMutationPlan =
  typeof TwitchGuestStarMutationPlanSchema.Type;
export type TwitchGuestStarSessionCreatePlan =
  typeof TwitchGuestStarSessionCreatePlanSchema.Type;
export type TwitchGuestStarSessionEndPlan =
  typeof TwitchGuestStarSessionEndPlanSchema.Type;
export type TwitchGuestStarInviteSendPlan =
  typeof TwitchGuestStarInviteSendPlanSchema.Type;
export type TwitchGuestStarInviteDeletePlan =
  typeof TwitchGuestStarInviteDeletePlanSchema.Type;
export type TwitchGuestStarSlotDeletePlan =
  typeof TwitchGuestStarSlotDeletePlanSchema.Type;
export type TwitchGuestStarSlotUpdatePlan =
  typeof TwitchGuestStarSlotUpdatePlanSchema.Type;
export type TwitchGuestStarSlotSettingsUpdatePlan =
  typeof TwitchGuestStarSlotSettingsUpdatePlanSchema.Type;
export type TwitchGuestStarSettingsUpdatePlan =
  typeof TwitchGuestStarSettingsUpdatePlanSchema.Type;
export type TwitchGuestStarSlotSettingsPatch =
  typeof TwitchGuestStarSlotSettingsPatchSchema.Type;
export type TwitchGuestStarSettingsPatch =
  typeof TwitchGuestStarSettingsPatchSchema.Type;
const acknowledged = { acknowledged: Schema.Literal(true) };
export const TwitchGuestStarSessionDetailsSchema = Schema.Struct({
  session_id: TwitchGuestStarSessionIdSchema,
  guests,
});
export type TwitchGuestStarSessionDetails =
  typeof TwitchGuestStarSessionDetailsSchema.Type;
export const TwitchGuestStarSessionCreateResultSchema = Schema.Union([
  Schema.Struct({ ...acknowledged, details_available: Schema.Literal(false) }),
  Schema.Struct({
    ...acknowledged,
    details_available: Schema.Literal(true),
    ...TwitchGuestStarSessionDetailsSchema.fields,
  }),
]);
export const TwitchGuestStarSessionEndResultSchema = Schema.Union([
  Schema.Struct({
    ...acknowledged,
    session_id: TwitchGuestStarSessionIdSchema,
    details_available: Schema.Literal(false),
  }),
  Schema.Struct({
    ...acknowledged,
    details_available: Schema.Literal(true),
    ...TwitchGuestStarSessionDetailsSchema.fields,
  }),
]);
const inviteAcknowledged = {
  ...acknowledged,
  session_id: TwitchGuestStarSessionIdSchema,
  guest_id: TwitchGuestStarUserIdSchema,
};
export const TwitchGuestStarInviteSendResultSchema =
  Schema.Struct(inviteAcknowledged);
export const TwitchGuestStarInviteDeleteResultSchema =
  Schema.Struct(inviteAcknowledged);
export const TwitchGuestStarSlotDeleteResultSchema = Schema.Struct({
  ...inviteAcknowledged,
  slot_id: TwitchGuestStarReadSlotSchema,
});
export const TwitchGuestStarSlotUpdateResultSchema = Schema.Struct({
  ...acknowledged,
  session_id: TwitchGuestStarSessionIdSchema,
  source_slot_id: TwitchGuestStarReadSlotSchema,
  destination_slot_id: Schema.optional(TwitchGuestStarReadSlotSchema),
});
export const TwitchGuestStarSlotSettingsUpdateResultSchema = Schema.Struct({
  ...acknowledged,
  session_id: TwitchGuestStarSessionIdSchema,
  slot_id: TwitchGuestStarReadSlotSchema,
});
export const TwitchGuestStarSettingsUpdateResultSchema =
  Schema.Struct(acknowledged);
export type TwitchGuestStarSessionCreateResult =
  typeof TwitchGuestStarSessionCreateResultSchema.Type;
export type TwitchGuestStarSessionEndResult =
  typeof TwitchGuestStarSessionEndResultSchema.Type;
export type TwitchGuestStarInviteSendResult =
  typeof TwitchGuestStarInviteSendResultSchema.Type;
export type TwitchGuestStarInviteDeleteResult =
  typeof TwitchGuestStarInviteDeleteResultSchema.Type;
export type TwitchGuestStarSlotDeleteResult =
  typeof TwitchGuestStarSlotDeleteResultSchema.Type;
export type TwitchGuestStarSlotUpdateResult =
  typeof TwitchGuestStarSlotUpdateResultSchema.Type;
export type TwitchGuestStarSlotSettingsUpdateResult =
  typeof TwitchGuestStarSlotSettingsUpdateResultSchema.Type;
export type TwitchGuestStarSettingsUpdateResult =
  typeof TwitchGuestStarSettingsUpdateResultSchema.Type;
export type TwitchGuestStarSettingsResult =
  typeof TwitchGuestStarSettingsResultSchema.Type;
export type TwitchGuestStarSessionResult =
  typeof TwitchGuestStarSessionResultSchema.Type;
export type TwitchGuestStarInvitesResult =
  typeof TwitchGuestStarInvitesResultSchema.Type;
export type TwitchGuestStarSlotAssignResult =
  typeof TwitchGuestStarSlotAssignResultSchema.Type;
export type TwitchGuestStarSlotAssignPlan =
  typeof TwitchGuestStarSlotAssignPlanSchema.Type;
export type TwitchGuestStarOperation = Extract<
  AutomationPlatformOperation,
  {
    type:
      | "guest-star-settings-get"
      | "guest-star-session-get"
      | "guest-star-invites-get"
      | "guest-star-slot-assign"
      | "guest-star-session-create"
      | "guest-star-session-end"
      | "guest-star-invite-send"
      | "guest-star-invite-delete"
      | "guest-star-slot-delete"
      | "guest-star-slot-update"
      | "guest-star-slot-settings-update"
      | "guest-star-settings-update";
  }
>;
export function resolveTwitchGuestStarSlot(value: number | string): number {
  const slot = parseWholeDecimal(value, "Guest Star slot");
  if (slot < 1 || slot > 6) throw new Error("Choose a guest slot from 1 to 6.");
  return slot;
}
export function twitchGuestStarAssignError(
  value: { userLogin: string; slot: number | string },
  resolved = false,
): string | undefined {
  if (
    (resolved || !value.userLogin.includes("{{")) &&
    !normalizeTwitchUserLogin(value.userLogin)
  )
    return "Enter an exact Twitch guest login or a template.";
  if (!resolved && typeof value.slot === "string" && value.slot.includes("{{"))
    return;
  try {
    resolveTwitchGuestStarSlot(value.slot);
    return;
  } catch {
    return "Choose a whole guest slot from 1 to 6, or a template.";
  }
}
export function isTwitchGuestStarOperation(
  operation: AutomationPlatformOperation,
): operation is TwitchGuestStarOperation {
  switch (operation.type) {
    case "guest-star-settings-get":
    case "guest-star-session-get":
    case "guest-star-invites-get":
    case "guest-star-slot-assign":
    case "guest-star-session-create":
    case "guest-star-session-end":
    case "guest-star-invite-send":
    case "guest-star-invite-delete":
    case "guest-star-slot-delete":
    case "guest-star-slot-update":
    case "guest-star-slot-settings-update":
    case "guest-star-settings-update":
      return true;
    default:
      return false;
  }
}
export function twitchGuestStarRequiredScopes(
  operation: TwitchGuestStarOperation,
): readonly [string, ...string[]] {
  switch (operation.type) {
    case "guest-star-settings-get":
    case "guest-star-session-get":
    case "guest-star-invites-get":
      return twitchGuestStarReadScopes;
    case "guest-star-session-create":
    case "guest-star-session-end":
    case "guest-star-settings-update":
      return ["channel:manage:guest_star"];
    default:
      return twitchGuestStarManageScopes;
  }
}
export function resolveTwitchGuestStarMutationSlot(
  value: number | string,
): string {
  if (typeof value === "number" && (!Number.isSafeInteger(value) || value < 0))
    throw new Error("Choose a whole slot ID.");
  const slot = typeof value === "number" ? String(value) : value.trim();
  return Schema.decodeUnknownSync(TwitchGuestStarReadSlotSchema)(slot);
}
function numericPatch(
  value: number | string,
  maximum: number,
  minimum: number,
  label: string,
): number {
  const selected = parseWholeDecimal(value, label);
  if (selected < minimum || selected > maximum)
    throw new Error(`Choose ${label} from ${minimum} to ${maximum}.`);
  return selected;
}
export function twitchGuestStarSlotSettingsPatch(
  operation: Extract<
    TwitchGuestStarOperation,
    { type: "guest-star-slot-settings-update" }
  >,
): TwitchGuestStarSlotSettingsPatch {
  return Schema.decodeUnknownSync(TwitchGuestStarSlotSettingsPatchSchema)({
    ...(operation.isAudioEnabled !== undefined
      ? { is_audio_enabled: operation.isAudioEnabled }
      : {}),
    ...(operation.isVideoEnabled !== undefined
      ? { is_video_enabled: operation.isVideoEnabled }
      : {}),
    ...(operation.isLive !== undefined ? { is_live: operation.isLive } : {}),
    ...(operation.volume !== undefined
      ? { volume: numericPatch(operation.volume, 100, 0, "volume") }
      : {}),
  });
}
export function twitchGuestStarSettingsPatch(
  operation: Extract<
    TwitchGuestStarOperation,
    { type: "guest-star-settings-update" }
  >,
): TwitchGuestStarSettingsPatch {
  return Schema.decodeUnknownSync(TwitchGuestStarSettingsPatchSchema)({
    ...(operation.isModeratorSendLiveEnabled !== undefined
      ? { is_moderator_send_live_enabled: operation.isModeratorSendLiveEnabled }
      : {}),
    ...(operation.slotCount !== undefined
      ? { slot_count: numericPatch(operation.slotCount, 6, 1, "slot count") }
      : {}),
    ...(operation.isBrowserSourceAudioEnabled !== undefined
      ? {
          is_browser_source_audio_enabled:
            operation.isBrowserSourceAudioEnabled,
        }
      : {}),
    ...(operation.groupLayout !== undefined
      ? { group_layout: operation.groupLayout }
      : {}),
    ...(operation.regenerateBrowserSources !== undefined
      ? { regenerate_browser_sources: operation.regenerateBrowserSources }
      : {}),
  });
}
export function twitchGuestStarActionError(
  operation: TwitchGuestStarOperation,
  resolved = false,
): string | undefined {
  if (operation.type === "guest-star-slot-assign")
    return twitchGuestStarAssignError(operation, resolved);
  if (
    "userLogin" in operation &&
    (resolved || !operation.userLogin.includes("{{")) &&
    !normalizeTwitchUserLogin(operation.userLogin)
  )
    return "Enter an exact Twitch guest login or a template.";
  try {
    const slots = [
      ...("slot" in operation ? [operation.slot] : []),
      ...("sourceSlot" in operation ? [operation.sourceSlot] : []),
      ...("destinationSlot" in operation ? [operation.destinationSlot] : []),
    ];
    for (const value of slots) {
      if (
        value !== undefined &&
        (resolved || typeof value !== "string" || !value.includes("{{"))
      )
        resolveTwitchGuestStarMutationSlot(value);
    }
  } catch {
    return "Choose a slot ID (0, a positive whole number, or SCREENSHARE), or a template.";
  }
  try {
    if (operation.type === "guest-star-slot-settings-update")
      twitchGuestStarSlotSettingsPatch({
        ...operation,
        ...(!resolved &&
        typeof operation.volume === "string" &&
        operation.volume.includes("{{")
          ? { volume: 0 }
          : {}),
      });
    if (operation.type === "guest-star-settings-update")
      twitchGuestStarSettingsPatch({
        ...operation,
        ...(!resolved &&
        typeof operation.slotCount === "string" &&
        operation.slotCount.includes("{{")
          ? { slotCount: 1 }
          : {}),
      });
  } catch {
    return operation.type === "guest-star-slot-settings-update"
      ? "Choose at least one media setting with a valid value; volume must be a whole number from 0 to 100."
      : "Choose at least one channel setting with a valid value; slot count must be 1–6 and layout must be a listed option.";
  }
  return;
}
export function twitchGuestStarPlanMatches(
  operation: TwitchGuestStarOperation,
  plan: TwitchGuestStarMutationPlan,
): boolean {
  if (plan.kind !== `twitch-${operation.type}`) return false;
  try {
    switch (operation.type) {
      case "guest-star-slot-assign":
        return (
          plan.kind === "twitch-guest-star-slot-assign" &&
          normalizeTwitchUserLogin(operation.userLogin) === plan.guest_login &&
          String(resolveTwitchGuestStarSlot(operation.slot)) === plan.slot_id
        );
      case "guest-star-session-create":
      case "guest-star-session-end":
        return true;
      case "guest-star-invite-send":
      case "guest-star-invite-delete":
        return (
          "guest_login" in plan &&
          normalizeTwitchUserLogin(operation.userLogin) === plan.guest_login
        );
      case "guest-star-slot-delete":
        return (
          plan.kind === "twitch-guest-star-slot-delete" &&
          normalizeTwitchUserLogin(operation.userLogin) === plan.guest_login &&
          resolveTwitchGuestStarMutationSlot(operation.slot) === plan.slot_id
        );
      case "guest-star-slot-update":
        return (
          plan.kind === "twitch-guest-star-slot-update" &&
          resolveTwitchGuestStarMutationSlot(operation.sourceSlot) ===
            plan.source_slot_id &&
          (operation.destinationSlot === undefined
            ? plan.destination_slot_id === undefined
            : resolveTwitchGuestStarMutationSlot(operation.destinationSlot) ===
              plan.destination_slot_id)
        );
      case "guest-star-slot-settings-update":
        return (
          plan.kind === "twitch-guest-star-slot-settings-update" &&
          resolveTwitchGuestStarMutationSlot(operation.slot) === plan.slot_id &&
          samePatch(twitchGuestStarSlotSettingsPatch(operation), plan.patch)
        );
      case "guest-star-settings-update":
        return (
          plan.kind === "twitch-guest-star-settings-update" &&
          samePatch(twitchGuestStarSettingsPatch(operation), plan.patch)
        );
      default:
        return false;
    }
  } catch {
    return false;
  }
}
function samePatch(left: object, right: object): boolean {
  const entries = Object.entries(left);
  return (
    entries.length === Object.keys(right).length &&
    entries.every(([key, value]) => Reflect.get(right, key) === value)
  );
}
export function normalizeTwitchGuestStarOperation(
  operation: TwitchGuestStarOperation,
): TwitchGuestStarOperation {
  const template = (value: unknown) =>
    typeof value === "string" && value.includes("{{");
  const login = (value: string) =>
    template(value) ? value : (normalizeTwitchUserLogin(value) ?? value);
  const slot = (value: number | string) =>
    template(value) ? value : resolveTwitchGuestStarMutationSlot(value);
  switch (operation.type) {
    case "guest-star-slot-assign":
      return {
        ...operation,
        userLogin: login(operation.userLogin),
        slot: template(operation.slot)
          ? operation.slot
          : resolveTwitchGuestStarSlot(operation.slot),
      };
    case "guest-star-invite-send":
    case "guest-star-invite-delete":
      return { ...operation, userLogin: login(operation.userLogin) };
    case "guest-star-slot-delete":
      return {
        ...operation,
        userLogin: login(operation.userLogin),
        slot: slot(operation.slot),
      };
    case "guest-star-slot-update":
      return {
        ...operation,
        sourceSlot: slot(operation.sourceSlot),
        ...(operation.destinationSlot !== undefined
          ? { destinationSlot: slot(operation.destinationSlot) }
          : {}),
      };
    case "guest-star-slot-settings-update":
      return {
        ...operation,
        slot: slot(operation.slot),
        ...(operation.volume !== undefined && !template(operation.volume)
          ? { volume: numericPatch(operation.volume, 100, 0, "volume") }
          : {}),
      };
    case "guest-star-settings-update":
      return {
        ...operation,
        ...(operation.slotCount !== undefined && !template(operation.slotCount)
          ? { slotCount: numericPatch(operation.slotCount, 6, 1, "slot count") }
          : {}),
      };
    default:
      return operation;
  }
}
export function twitchGuestStarMutationResult(
  plan: TwitchGuestStarMutationPlan,
  details?: TwitchGuestStarSessionDetails,
): AutomationPlatformResult {
  switch (plan.kind) {
    case "twitch-guest-star-session-create":
      return details
        ? { acknowledged: true, details_available: true, ...details }
        : { acknowledged: true, details_available: false };
    case "twitch-guest-star-session-end":
      return details && details.session_id === plan.session_id
        ? { acknowledged: true, details_available: true, ...details }
        : {
            acknowledged: true,
            details_available: false,
            session_id: plan.session_id,
          };
    case "twitch-guest-star-slot-assign":
    case "twitch-guest-star-slot-delete":
      return {
        acknowledged: true,
        session_id: plan.session_id,
        guest_id: plan.guest_id,
        slot_id: plan.slot_id,
      };
    case "twitch-guest-star-invite-send":
    case "twitch-guest-star-invite-delete":
      return {
        acknowledged: true,
        session_id: plan.session_id,
        guest_id: plan.guest_id,
      };
    case "twitch-guest-star-slot-update":
      return {
        acknowledged: true,
        session_id: plan.session_id,
        source_slot_id: plan.source_slot_id,
        ...(plan.destination_slot_id !== undefined
          ? { destination_slot_id: plan.destination_slot_id }
          : {}),
      };
    case "twitch-guest-star-slot-settings-update":
      return {
        acknowledged: true,
        session_id: plan.session_id,
        slot_id: plan.slot_id,
      };
    case "twitch-guest-star-settings-update":
      return { acknowledged: true };
  }
}
const sampleGuest = {
  slot_id: "1",
  user_id: "456",
  user_display_name: "Guest",
  user_login: "guest",
  is_live: false,
  volume: 0,
  assigned_at: "2026-01-01T00:00:00Z",
  audio_settings: {
    is_available: true,
    is_host_enabled: false,
    is_guest_enabled: true,
  },
  video_settings: {
    is_available: true,
    is_host_enabled: true,
    is_guest_enabled: false,
  },
};
const sampleInvite = {
  user_id: "456",
  status: "READY",
  invited_at: "2026-01-01T00:00:00Z",
  is_video_enabled: false,
  is_audio_enabled: true,
  is_video_available: true,
  is_audio_available: true,
};
export function twitchGuestStarActionExample(
  operation: TwitchGuestStarOperation,
): AutomationPlatformResult {
  switch (operation.type) {
    case "guest-star-session-create":
    case "guest-star-session-end":
      return {
        acknowledged: true,
        details_available: true,
        session_id: "session-example",
        guests: [sampleGuest],
      };
    case "guest-star-invite-send":
    case "guest-star-invite-delete":
      return {
        acknowledged: true,
        session_id: "session-example",
        guest_id: "456",
      };
    case "guest-star-slot-delete":
      return {
        acknowledged: true,
        session_id: "session-example",
        guest_id: "456",
        slot_id: "SCREENSHARE",
      };
    case "guest-star-slot-update":
      return {
        acknowledged: true,
        session_id: "session-example",
        source_slot_id: "SCREENSHARE",
        ...(operation.destinationSlot !== undefined
          ? { destination_slot_id: "SCREENSHARE" }
          : {}),
      };
    case "guest-star-slot-settings-update":
      return {
        acknowledged: true,
        session_id: "session-example",
        slot_id: "SCREENSHARE",
      };
    case "guest-star-settings-update":
      return { acknowledged: true };
    case "guest-star-settings-get":
      return {
        slot_count: 4,
        group_layout: "TILED_LAYOUT",
        is_moderator_send_live_enabled: true,
        is_browser_source_audio_enabled: false,
      };
    case "guest-star-session-get":
      return {
        found: true,
        session_id: "session-example",
        guests: [sampleGuest],
      };
    case "guest-star-invites-get":
      return {
        found: true,
        session_id: "session-example",
        invites: [sampleInvite],
      };
    case "guest-star-slot-assign":
      return {
        acknowledged: true,
        session_id: "session-example",
        guest_id: "456",
        slot_id: "1",
      };
  }
}
export function twitchGuestStarResultCapacity(
  operation: TwitchGuestStarOperation,
): AutomationPlatformResult {
  const max = (length: number) => "\u0000".repeat(length);
  switch (operation.type) {
    case "guest-star-session-create":
    case "guest-star-session-end":
      return {
        acknowledged: true,
        details_available: true,
        session_id: max(100),
        guests: twitchGuestStarResultCapacity({
          type: "guest-star-session-get",
          provider: "twitch",
        }).guests!,
      };
    case "guest-star-invite-send":
    case "guest-star-invite-delete":
      return { acknowledged: true, session_id: max(100), guest_id: max(100) };
    case "guest-star-slot-delete":
      return {
        acknowledged: true,
        session_id: max(100),
        guest_id: max(100),
        slot_id: max(100),
      };
    case "guest-star-slot-update":
      return {
        acknowledged: true,
        session_id: max(100),
        source_slot_id: max(100),
        destination_slot_id: max(100),
      };
    case "guest-star-slot-settings-update":
      return { acknowledged: true, session_id: max(100), slot_id: max(100) };
    case "guest-star-settings-update":
      return { acknowledged: true };
    case "guest-star-settings-get":
      return {
        slot_count: 6,
        group_layout: max(100),
        is_moderator_send_live_enabled: false,
        is_browser_source_audio_enabled: false,
      };
    case "guest-star-session-get":
      return {
        found: false,
        session_id: max(100),
        guests: Array.from({ length: twitchGuestStarGuestLimit }, () => ({
          ...sampleGuest,
          slot_id: max(100),
          user_id: max(100),
          user_display_name: max(200),
          user_login: max(25),
          assigned_at: max(100),
          volume: 100,
          is_live: false,
          audio_settings: {
            is_available: false,
            is_host_enabled: false,
            is_guest_enabled: false,
          },
          video_settings: {
            is_available: false,
            is_host_enabled: false,
            is_guest_enabled: false,
          },
        })),
      };
    case "guest-star-invites-get":
      return {
        found: false,
        session_id: max(100),
        invites: Array.from({ length: twitchGuestStarInviteLimit }, () => ({
          ...sampleInvite,
          user_id: max(100),
          invited_at: max(100),
          status: "ACCEPTED",
          is_video_enabled: false,
          is_audio_enabled: false,
          is_video_available: false,
          is_audio_available: false,
        })),
      };
    case "guest-star-slot-assign":
      return {
        acknowledged: false,
        session_id: max(100),
        guest_id: max(100),
        slot_id: "6",
      };
  }
}
