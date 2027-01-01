import {
  AudiencePageSchema,
  AudienceViewerSchema,
  OwnerWalletSchema,
  AudienceDashboardSchema,
  AudienceViewerDetailSchema,
  OwnerBalanceSchema,
  AudienceCommandSchema,
} from "../automation/audience-admin";
import {
  WidgetValueSchema,
  WidgetControlSchema,
  WidgetCommandSchema,
} from "../editor/widgets";
import { TwitchSubscriptionInventorySchema } from "../twitch/twitch-subscription-diagnostics";
import {
  HueAddressSchema,
  HueConnectSchema,
  HueResourcesSchema,
  HueSelectionSchema,
  HueCertificateSchema,
} from "../community/hue";
import {
  CommunityRequestsSchema,
  communityRequestItemLimit,
} from "../community/requests";
import { AutomationPointsOperationSchemas } from "../automation/automation-points";
import { CommunityAssetPayloadSchema } from "../plugins/assets";
import {
  OwnerControlTargetSchema,
  OwnerControlSubmissionSchema,
  OwnerControlOptionsSchema,
} from "../automation/automation-fields";

import { ImageUploadApprovalSchema } from "../community/media";
import { CommunityResourcesSchema } from "../community/resources";
import {
  CommunityExtensionsSchema,
  CommunityExtensionStateSchema,
} from "../community/extensions";
import {
  CommunityPollAuthorizationsSchema,
  CommunityConfigurationSchema,
  CommunitySettingsVersionSchema,
  CommunitySettingsMigrationsSchema,
  CommunitySettingsSchema,
  CommunitySettingValuesSchema,
} from "../community/settings";
import {
  CompiledCommunityAppSchema,
  CommunityReleaseSchema,
  CommunityFeedSchema,
} from "../community/apps";
import {
  CommunityAppInstallationSchema,
  CommunityAppUpdateSchema,
  CommunityUpgradePlanInputSchema,
  CommunityUpgradePlanSchema,
  CommunityAppRequestIdSchema,
  CommunityAppRevisionSchema,
  CommunityAppPluginRevisionsSchema,
  CommunitySummarySchema,
  CommunityPermissionsSchema,
} from "../community/install";
import {
  ManagedCompanionStatusSchema,
  ManagedCompanionCommandSchema,
} from "../community/managed";
import { DeveloperDiagnosticsSchema } from "../developer/developer-diagnostics";
import {
  DeveloperConfigurationSchema,
  DeveloperGrantInputSchema,
  DeveloperGrantSchema,
} from "../developer/developer";
import {
  ElgatoIntegrationsSchema,
  ElgatoSetupSchema,
} from "../elgato/elgato-integrations";
import { AutomationPlacementSchema } from "../automation/automation-placement";
import {
  StreamDeckPollInputSchema,
  StreamDeckPollOutputSchema,
  StreamDeckDeviceSchema,
  StreamDeckProfileSchema,
  StreamDeckCloseInputSchema,
} from "../automation/automation-elgato-stream-deck";
import {
  CoreDesktopInputsSchema,
  CoreDesktopNativeOperationSchema,
} from "../automation/automation-core-desktop";
import {
  TwitchPyramidStatusSchema,
  TwitchPyramidConfigureSchema,
  TwitchPyramidStateSchema,
} from "../twitch/twitch-pyramids";
import {
  TwitchKnownUsersStatusSchema,
  TwitchKnownUsersForgetSchema,
} from "../twitch/twitch-users";
import {
  KickKnownUsersStatusSchema,
  KickKnownUsersForgetSchema,
} from "../kick/kick-users";
import {
  YoutubeKnownUsersStatusSchema,
  YoutubeKnownUsersForgetSchema,
} from "../youtube/youtube-presence";
import { YoutubeSubscriberObserverStatusSchema } from "../youtube/youtube-subscribers";
import { TwitchBotWhisperEventsSchema } from "../twitch/twitch-bot-whisper-events";
import { AccountAuthTargetSchema } from "../twitch/twitch-bot-events";
import { YoutubeModerationIdentitySchema } from "../youtube/youtube-moderation";
import {
  YoutubeBroadcastMonitoringStatusSchema,
  YoutubeBroadcastMonitoringChangeSchema,
} from "../youtube/youtube-broadcast-monitoring";
import { TwitchEmoteObservationsSchema } from "../twitch/twitch-emote-events";
import { TwitchIrcMetadataStatusSchema } from "../twitch/twitch-irc-metadata";
import {
  TwitchSubCounterStatusSchema,
  TwitchSubCounterConfigureSchema,
  TwitchSubCounterStateSchema,
} from "../twitch/twitch-sub-counter";
import { TwitchNotificationFilterSchema } from "../twitch/twitch-notification-events";
import { TwitchStreamUpdateTriggerFilterSchema } from "../twitch/twitch-channel-lifecycle-events";
import {
  TwitchHypeTrainTriggerFilterSchema,
  TwitchHypeTrainObservationStatusSchema,
  TwitchHypeTrainObservationResetSchema,
} from "../twitch/twitch-hype-train-events";
import {
  LocalUserGroupSchema,
  LocalUserGroupListSchema,
  LocalUserGroupSaveSchema,
  LocalUserGroupDeleteSchema,
} from "../automation/user-groups";
import { TwitchCharityTriggerFilterSchema } from "../twitch/twitch-charity-donation";
import { YoutubeTimeoutFilterSchema } from "../youtube/youtube-moderation-events";
import { TwitchPowerUpTriggerFilterSchema } from "../twitch/twitch-powerup-events";
import {
  RewardCounterSchema,
  RewardCounterProviderSchema,
  RewardCounterListSchema,
  RewardCounterSaveSchema,
  RewardCounterForgetSchema,
} from "../twitch/reward-counters";
import { TwitchPowerUpChoicesSchema } from "../twitch/twitch-custom-power-ups";
import { TwitchRewardTriggerFilterSchema } from "../twitch/twitch-reward-events";
import {
  RewardGroupListSchema,
  RewardGroupGetSchema,
  RewardGroupSchema,
  RewardGroupSaveSchema,
  RewardGroupForgetSchema,
} from "../twitch/reward-groups";
import {
  TwitchRewardBaselineListSchema,
  TwitchRewardBaselineSchema,
  TwitchRewardBaselineGetSchema,
  TwitchRewardBaselineCaptureSchema,
  TwitchRewardBaselineForgetSchema,
} from "../twitch/twitch-reward-baselines";
import {
  TwitchRewardCooldownReadSchema,
  TwitchRewardCooldownRequestSchema,
} from "../twitch/twitch-reward-cooldown";
import {
  TwitchModeratorRestorationHistorySchema,
  TwitchModeratorRestorationRecoverySchema,
  TwitchModeratorRestorationReceiptSchema,
} from "../twitch/twitch-moderator-restoration";
import {
  ObsManagedImagesSchema,
  ObsManagedImageDeleteSchema,
  ObsManagedImageAbortSchema,
} from "../obs/obs-image-store";
import {
  FirstWordsStatusSchema,
  FirstWordsIdentitySchema,
  FirstWordsForgetSchema,
  FirstWordsRuleSchema,
  FirstWordsRuleReceiptSchema,
} from "../automation/automation-first-words";
import {
  KickModerationInboxSchema,
  KickModerationIdentitySchema,
} from "../kick/kick-moderation";
import { TwitchUpcomingAdsStatusSchema } from "../twitch/twitch-upcoming-ads";
import { TwitchOperationalIntakeSchema } from "../twitch/twitch-operational-intake";
import {
  ObsConnectionsSchema,
  ObsConnectionDefinitionSchema,
  ObsConnectionAddressSchema,
  ObsConnectionIdSchema,
} from "../obs/obs-connections";
import { ObsAutomationIntakeSchema } from "../obs/obs-automation-intake";
import { ObsRequestSecretNameSchema } from "../obs/obs-custom-request";
import { ObsProtocolEventNameSchema } from "../obs/obs-protocol-events";
import {
  AutomationValueSchema,
  AutomationRuntimeFieldsSchema,
} from "../automation/automation-value";
import { StructuredEventFieldsSchema } from "../media/custom-alerts";
import {
  StreamlabsWheelStatusSchema,
  StreamlabsWheelBeginSchema,
} from "../streamlabs/streamlabs-wheel";
import {
  AutomationShowModesSchema,
  AutomationShowModeChangeSchema,
} from "../automation/automation-show-modes";
import {
  AutomationScenarioListInputSchema,
  AutomationScenarioListSchema,
  AutomationScenarioSaveSchema,
  AutomationScenarioSchema,
  AutomationScenarioSelectionSchema,
  AutomationScenarioResultSchema,
} from "../automation/automation-scenarios";
import {
  AutomationDebugRequestSchema,
  AutomationDebugResultSchema,
} from "../automation/automation-preview";
import {
  SourceLibrarySchema,
  SourceGeometrySchema,
  SourceFiltersSchema,
  FilterCommandSchema,
  AudioOutputSchema,
  AudioPatchSchema,
  AudioValuesSchema,
  SegmentStateSchema,
  SegmentSaveSchema,
  SegmentRunSchema,
} from "../obs/obs-production";
import {
  CaptureDeviceSchema,
  CaptureAccessSchema,
  ObsSourceCatalogSchema,
  ObsSourceCreateSchema,
  ObsSourceCreatedSchema,
  ObsSourceIdentitySchema,
  ObsSourceConfigurationSchema,
  ObsInputSettingsSchema,
} from "../obs/obs-source-creation";
import {
  AudienceCatalogSchema,
  AudienceQuerySchema,
} from "../automation/audience";
import { AutomationPlatformOperationSchema } from "../automation/automation-platform";
import {
  MidiOutputJobSchema,
  MidiConfigurationSchema,
  MidiStatusSchema,
  MidiLearningLeaseSchema,
} from "../automation/midi";
import { automationImportBytes } from "../automation/automation-import";
import {
  publicationLimits,
  PublicationDeploymentSchema,
} from "../studio/publication";
import { RendererHealthSchema } from "../broadcast/renderer-health";
import { PlayerControlSchema, PlayerRosterSchema } from "../plugins/player";
import {
  IntegrationConfigurationSchema,
  IntegrationRemovalSchema,
  IntegrationConnectionSchema,
} from "../integrations/integrations";
import {
  automationHostCatalogLimits,
  CommunityActionDefinitionSchema,
  AutomationObsOperationSchemas,
  AutomationSavedSchema,
  AutomationDraftSchema,
  AutomationActivationSchema,
  AutomationActivationReceiptSchema,
  AutomationDeploymentStatusSchema,
  AutomationDraftDeploymentSchema,
  AutomationRunSchema,
  AutomationRunSummarySchema,
  AutomationQueueViewSchema,
  AutomationHistoryCursorSchema,
  AutomationQueueSchema,
  AutomationFieldsSchema,
  AutomationBundleSchema,
  AutomationInputSchema,
  AutomationAdmissionSchema,
  AutomationQuoteSchema,
  AutomationQuoteMetadataSchema,
  automationDeploymentBytes,
} from "../automation/automation";
import { StreamSettingsSchema } from "../broadcast/stream-settings";
import {
  AudioAssetSchema,
  AudioJobSchema,
  AudioOutcomeSchema,
  SpeechVoiceSchema,
} from "../automation/automation-media";
import {
  AutomationControlSchema,
  ControlOutputs,
  AutomationHotkeySchema,
} from "../automation/automation-controls";
import {
  InstalledPluginSchema,
  PluginPreviewSchema,
  PluginDataSchema,
  PluginWebhookSchema,
  PluginRelayQueueSchema,
} from "../plugins/plugins";
import {
  ProviderSchema,
  LiveCommandSchema,
  LiveResultSchema,
  StreamCategorySchema,
} from "../broadcast/live";
import {
  DestinationInputSchema,
  DestinationId,
  MultistreamStateSchema,
  MultistreamCommandSchema,
  VerticalLayoutSchema,
  BroadcastSetupSchema,
  OutputSettingsSchema,
  OutputSettingsInputSchema,
  YoutubeStudioCatalogSchema,
} from "../broadcast/multistream";
import {
  RemoteCommandSchema,
  identifiedUnion,
  PhoneBroadcastReview,
} from "../automation/commands";
import {
  ComponentAssetsSchema,
  AssetSchema,
  DesignBundleSchema,
} from "../editor/assets";
import * as Schema from "effect/Schema";
import { OverlaySchema, LayerSchema } from "../editor/overlay";
import {
  AlertSchema,
  AlertProjectionSchema,
  alertEvents,
} from "../media/alerts";
import { SourceConfigSchema, VariableSchema } from "../integrations/metrics";

const list = <S extends Schema.Top>(schema: S) =>
  Schema.mutable(Schema.Array(schema));
const optional = Schema.optional;
const text = Schema.String;
const number = Schema.Number;
const boolean = Schema.Boolean;
const nullableText = Schema.NullOr(text);
const settlement = AutomationPointsOperationSchemas.settle.fields;
const retainedCollection = Schema.Struct({
  appId: text,
  collection: text,
  generation: Schema.Int,
  revision: Schema.Int,
  entries: Schema.Int,
  bytes: Schema.Int,
  batches: Schema.Int,
});
const reservation = Schema.Struct({
  definition: settlement.definition,
  appId: settlement.appId,
  transactionId: settlement.transactionId,
  platform: settlement.platform,
  userId: settlement.userId,
  amount: number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  ),
});
export const AppVersion = "0.0.1-beta1";
export const ProtocolVersion = 1;
export const CompatibilityMessage =
  "The editor and host use different stream3 versions. Restart stream3 to load matching versions. During development, restart pnpm dev. Your edits are preserved.";
export const DocumentFormatVersion = 1;
const SourceKind = Schema.Literals(["twitch", "youtube", "kick", "custom"]);
export const MetricValueSchema = Schema.Union([
  number,
  text,
  boolean,
  Schema.Null,
]);
const Freshness = Schema.Literals(["fresh", "stale", "unavailable"]);
export const MetricsSnapshotSchema = Schema.Struct({
  sources: list(
    Schema.Struct({
      ...SourceConfigSchema.fields,
      status: Schema.Literals([
        "disabled",
        "disconnected",
        "connecting",
        "connected",
        "degraded",
        "auth-required",
      ]),
      error: nullableText,
      updatedAt: number,
    }),
  ),
  metrics: Schema.Record(
    text,
    Schema.Struct({
      key: text,
      label: text,
      type: Schema.Literals(["number", "string", "boolean"]),
      semantics: Schema.Literals(["gauge", "counter", "field"]),
      unit: text,
      sourceId: text,
      value: MetricValueSchema,
      observedAt: number,
      receivedAt: number,
      staleAfterMs: number,
      status: Freshness,
      origin: Schema.Literals(["api", "event", "manual"]),
    }),
  ),
  definitions: list(VariableSchema),
  variables: Schema.Record(
    text,
    Schema.Struct({
      value: MetricValueSchema,
      status: Freshness,
      error: nullableText,
    }),
  ),
});
export const ActivitySchema = Schema.Struct({
  id: text,
  type: Schema.Literals([
    ...(Object.keys(alertEvents) as (keyof typeof alertEvents)[]).filter(
      (key) => key !== "all",
    ),
    "system",
  ] as const),
  name: text,
  detail: text,
  createdAt: text,
  test: boolean,
  sourceId: optional(text),
  platform: optional(SourceKind),
  providerType: optional(text),
  arrivalSequence: optional(Schema.Int),
  tier: optional(Schema.Literals([1, 2, 3])),
  level: optional(text),
  quantity: optional(number),
  unit: optional(text),
  amount: optional(number),
  currency: optional(text),
  months: optional(number),
  streakMonths: optional(number),
  cumulativeGifts: optional(number),
  message: optional(text),
  anonymous: optional(boolean),
  relatedEventId: optional(text),
  origin: optional(Schema.Literals(["live", "test", "replay", "threshold"])),
  originalEventId: optional(text),
  fields: optional(Schema.Record(text, MetricValueSchema)),
  structuredFields: optional(StructuredEventFieldsSchema),
  alertProjection: optional(AlertProjectionSchema),
  actor: optional(
    Schema.Union([
      Schema.Null,
      Schema.Struct({
        provider: Schema.Literals(["twitch", "youtube", "kick"]),
        userId: text,
      }),
    ]),
  ),
  channelId: optional(text),
  resourceId: optional(text),
  redemptionId: optional(text),
  rewardId: optional(text),
  status: optional(text),
  targetLayerId: optional(text),
  targetOverlayId: optional(text),
  thresholdKey: optional(text),
});
export const RevisionSummarySchema = Schema.Struct({
  revision: number,
  version: number,
  label: text,
  createdAt: text,
});
export const RevisionSchema = Schema.Struct({
  ...RevisionSummarySchema.fields,
  overlay: OverlaySchema,
});
export const ObsPlacementSchema = Schema.Struct({
  sceneName: text,
  containerName: text,
  sceneItemId: number,
  path: list(text),
  removable: boolean,
});
/** OBS bridge clock: wall duration measured by a monotonic clock, never frame counts. */
export const ObsStreamClockSchema = Schema.Struct({
  sessionId: optional(
    Schema.String.check(Schema.isPattern(/^[0-9]{1,19}-[0-9]{1,16}$/)),
  ),
  active: boolean,
  durationMs: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(0),
  ),
});
const SourcePlacement = Schema.Struct({
  sceneUuid: text,
  inputUuid: text,
  sceneItemId: Schema.Int,
});
const ProductionName = text.check(
  Schema.isMaxLength(200),
  Schema.isPattern(/\S/u),
);
const ObsConnectionToken = text.check(Schema.isUUID());
export const ObsStateSchema = Schema.Struct({
  sceneSaveFailed: optional(boolean),
  sourceCount: optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  sources: optional(list(Schema.Struct({ inputUuid: text, inputName: text }))),
  connected: boolean,
  connectionToken: Schema.NullOr(ObsConnectionToken),
  version: text,
  error: nullableText,
  scenes: list(text),
  currentScene: text,
  inputs: list(Schema.Struct({ name: text, muted: boolean, volume: number })),
  streaming: boolean,
  recording: boolean,
  recordingPaused: boolean,
  replayActive: boolean,
  fps: number,
  cpu: number,
  availableRequests: list(text),
  streamDurationMs: optional(number),
  streamSessionId: optional(text),
  streamObservationId: optional(text),
  droppedFrames: optional(number),
  totalFrames: optional(number),
  overlaySources: optional(
    list(
      Schema.Struct({
        inputName: text,
        overlayId: nullableText,
        hostId: nullableText,
        scenes: list(text),
        placements: optional(list(ObsPlacementSchema)),
      }),
    ),
  ),
});
export const AccountSchema = Schema.Struct({
  provider: ProviderSchema,
  configured: boolean,
  setupHint: nullableText,
  status: Schema.Literals([
    "disconnected",
    "authorizing",
    "connected",
    "reconnecting",
    "auth-required",
    "error",
  ]),
  accountId: nullableText,
  displayName: nullableText,
  connectedAt: Schema.NullOr(number),
  scopes: list(text),
  error: nullableText,
  events: Schema.Literals([
    "offline",
    "connecting",
    "listening",
    "waiting",
    "degraded",
  ]),
  eventError: nullableText,
  chatSourceError: Schema.optional(nullableText),
  emoteEvents: Schema.optional(TwitchEmoteObservationsSchema),
});
export const TwitchBotStatusSchema = Schema.Struct({
  ...AccountSchema.fields,
  whisperEvents: TwitchBotWhisperEventsSchema,
  provider: Schema.Literal("twitch"),
});
export const KickBotStatusSchema = Schema.Struct({
  ...AccountSchema.fields,
  provider: Schema.Literal("kick"),
  events: Schema.Literal("offline"),
  eventError: Schema.Null,
});
export const YoutubeBotStatusSchema = Schema.Struct({
  ...AccountSchema.fields,
  provider: Schema.Literal("youtube"),
  events: Schema.Literal("offline"),
  eventError: Schema.Null,
});
export const AlertPresentationSchema = Schema.Struct({
  id: text,
  overlayId: text,
  layer: LayerSchema,
  event: ActivitySchema,
  startedAt: number,
  entranceMs: number,
  holdMs: number,
  exitMs: number,
});
export type AlertPresentation = Schema.Schema.Type<
  typeof AlertPresentationSchema
>;
export const AlertPlaybackSchema = Schema.Struct({
  rendererHealth: optional(RendererHealthSchema),
  error: nullableText,
  paused: boolean,
  clearedThrough: number,
  pending: number,
  interrupted: number,
  active: list(AlertPresentationSchema),
});
export const OverlaySummarySchema = Schema.Struct({
  id: text,
  revision: number,
  name: text,
  pinned: boolean,
  publishedVersion: number,
  archived: optional(boolean),
  template: optional(boolean),
  trashed: optional(boolean),
  publishedAlerts: list(
    Schema.Struct({
      event: AlertSchema.fields.event,
      playback: AlertSchema.fields.playback,
      platform: AlertSchema.fields.platform,
      tier: AlertSchema.fields.tier,
      sourceId: AlertSchema.fields.sourceId,
      eventType: AlertSchema.fields.eventType,
      conditions: AlertSchema.fields.conditions,
      threshold: AlertSchema.fields.threshold,
      layerId: optional(text),
      layerName: optional(text),
    }),
  ),
  versions: list(RevisionSummarySchema),
});
export const SnapshotSchema = Schema.Struct({
  widgetControls: optional(list(WidgetControlSchema)),
  pluginData: optional(Schema.Record(text, PluginDataSchema)),
  hostId: text,
  hostName: text,
  revision: number,
  overlay: OverlaySchema,
  output: Schema.Struct({
    published: Schema.NullOr(OverlaySchema),
    revision: number,
    version: number,
    deployment: PublicationDeploymentSchema,
  }),
  history: list(RevisionSummarySchema),
  historyNextCursor: optional(Schema.NullOr(number)),
  overlays: list(OverlaySummarySchema),
  assets: optional(list(AssetSchema)),
  activity: list(ActivitySchema),
  metrics: optional(MetricsSnapshotSchema),
  accounts: optional(list(AccountSchema)),
  twitchBot: optional(TwitchBotStatusSchema),
  kickBot: optional(KickBotStatusSchema),
  youtubeBot: optional(YoutubeBotStatusSchema),
  alertPlayback: optional(AlertPlaybackSchema),
  obs: ObsStateSchema,
  multistream: optional(MultistreamStateSchema),
  devices: list(Schema.Struct({ id: text, name: text, createdAt: text })),
  remote: Schema.Struct({
    enabled: boolean,
    entitled: boolean,
    mode: Schema.Literals(["test", "licensed", "disabled"]),
    connected: boolean,
    url: text,
  }),
});
/** Paired devices observe the show, never editor documents or administration. */
export const RemoteStateSchema = Schema.Struct({
  broadcast: Schema.Struct({
    state: Schema.Literals([
      "unconfigured",
      "idle",
      "starting",
      "active",
      "sending",
      "stopping",
      "review",
    ]),
    review: Schema.NullOr(PhoneBroadcastReview),
  }),
  hostId: text,
  hostName: text,
  obs: ObsStateSchema,
  activity: list(ActivitySchema),
  remote: SnapshotSchema.fields.remote,
});
export type RemoteState = Schema.Schema.Type<typeof RemoteStateSchema>;
export const browserTestDurationMs = 5000;
export const BroadcastSchema = Schema.Struct({
  browserTest: optional(
    Schema.NullOr(Schema.Struct({ id: text, startedAt: number })),
  ),
  widgets: optional(Schema.Record(text, WidgetValueSchema)),
  pluginData: optional(Schema.Record(text, PluginDataSchema)),
  overlay: Schema.NullOr(OverlaySchema),
  activity: list(ActivitySchema),
  metrics: optional(MetricsSnapshotSchema),
  alertPlayback: optional(AlertPlaybackSchema),
  revision: number,
  version: number,
});
/** Live-owned state for Studio composition. No editable documents, credentials,
 * publication capabilities, or Studio database references cross this boundary. */
export const LiveStateSchema = Schema.Struct({
  widgetControls: optional(list(WidgetControlSchema)),
  pluginRevision: number,
  hostId: text,
  hostName: text,
  publication: Schema.NullOr(
    Schema.Struct({
      overlay: OverlaySchema,
      revision: number,
      version: number,
      generation: number,
    }),
  ),
  outputs: list(
    Schema.Struct({
      id: text,
      name: text,
      revision: number,
      version: number,
      generation: number,
      publishedAlerts: OverlaySummarySchema.fields.publishedAlerts,
    }),
  ),
  activity: Schema.Array(ActivitySchema),
  metrics: MetricsSnapshotSchema,
  accounts: list(AccountSchema),
  twitchBot: optional(TwitchBotStatusSchema),
  kickBot: optional(KickBotStatusSchema),
  youtubeBot: optional(YoutubeBotStatusSchema),
  alertPlayback: AlertPlaybackSchema,
  obs: ObsStateSchema,
  multistream: MultistreamStateSchema,
  broadcastRecovery: boolean,
  broadcastProcessLost: boolean,
  devices: SnapshotSchema.fields.devices,
  remote: SnapshotSchema.fields.remote,
});
export type LiveState = Schema.Schema.Type<typeof LiveStateSchema>;
const optionalFields = <F extends Schema.Struct.Fields>(fields: F) =>
  Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, Schema.optional(value)]),
  ) as { [K in keyof F]: Schema.optional<F[K]> };
export const SyncCursorSchema = Schema.Struct({
  epoch: text,
  sequence: number,
});
export const SyncInputSchema = Schema.Struct({
  cursor: optional(SyncCursorSchema),
  waitMs: optional(number),
});
export const SyncPacketSchema = Schema.Struct({
  ...SyncCursorSchema.fields,
  reset: boolean,
  patch: Schema.Struct(optionalFields(SnapshotSchema.fields)),
});
export const RemoteStatePacketSchema = Schema.Struct({
  ...SyncCursorSchema.fields,
  reset: boolean,
  patch: Schema.Struct(optionalFields(RemoteStateSchema.fields)),
});
export const BroadcastPacketSchema = Schema.Struct({
  ...SyncCursorSchema.fields,
  reset: boolean,
  patch: Schema.Struct(optionalFields(BroadcastSchema.fields)),
});
export const LiveStatePacketSchema = Schema.Struct({
  ...SyncCursorSchema.fields,
  reset: boolean,
  patch: Schema.Struct(optionalFields(LiveStateSchema.fields)),
});
export type SyncCursor = Schema.Schema.Type<typeof SyncCursorSchema>;
export type SyncPacket = Schema.Schema.Type<typeof SyncPacketSchema>;
export type Broadcast = Schema.Schema.Type<typeof BroadcastSchema>;
export type BroadcastPacket = Schema.Schema.Type<typeof BroadcastPacketSchema>;
export const HostDescriptorSchema = Schema.Struct({
  protocolVersion: number,
  documentVersion: number,
  appVersion: text,
  hostId: text,
  capabilities: list(text),
});
const MetricBatch = Schema.Struct({
  id: text,
  sourceId: text,
  observedAt: number,
  origin: Schema.Literals(["api", "event", "manual"]),
  updates: list(
    Schema.Struct({
      key: text,
      value: MetricValueSchema,
      operation: optional(Schema.Literals(["set", "increment"])),
      unit: optional(text),
    }),
  ),
});
const Empty = Schema.Struct({});
// Empty Struct accepts any object. Engine control never accepts endpoint or credential overrides.
const EngineControl = Schema.Record(Schema.String, Schema.Never);
const Ok = Schema.Struct({ ok: Schema.Literal(true) });
const Id = Schema.Struct({ id: text });
const Revision = Schema.Struct({ baseRevision: number });
const BuiltInOverlayTemplateSchema = Schema.Literals(["blank", "starter"]);
export type BuiltInOverlayTemplate = Schema.Schema.Type<
  typeof BuiltInOverlayTemplateSchema
>;
const Provider = Schema.Struct({ provider: ProviderSchema });

const route =
  <const Owner extends string>(owner: Owner) =>
  <I extends Schema.Top, O extends Schema.Top>(
    input: I,
    output: O,
    limits?: { studio?: number; live?: number },
  ) => ({
    owner,
    input,
    output,
    studioBytes: limits?.studio ?? 256000,
    liveBytes: limits?.live ?? 256000,
  });
const accounts = route("accounts");
const audioArchive = route("audioArchive");
const control = route("control");
const device = route("device");
const execution = route("execution");
const groups = route("groups");
const audience = route("audience");
const host = route("host");
const integrations = route("integrations");
const liveRead = route("liveRead");
const oauth = route("oauth");
const output = route("output");
const plugins = route("plugins");
const streamlabs = route("streamlabs");
const studioCommand = route("studioCommand");
const studioQuery = route("studioQuery");
// Studio retains installed app settings. Live only receives resolved actions.
const StudioActionDraft = Schema.Struct({
  ...AutomationDraftSchema.fields,
  definition: CommunityActionDefinitionSchema,
});

// One source for runtime validation and inferred client/service signatures.
export const api = {
  "/api/automation-scenarios/list": studioQuery(
    AutomationScenarioListInputSchema,
    AutomationScenarioListSchema,
  ),
  "/api/automation-scenarios/save": studioCommand(
    AutomationScenarioSaveSchema,
    AutomationScenarioSchema,
  ),
  "/api/automation-scenarios/delete": studioCommand(
    AutomationScenarioSelectionSchema,
    Empty,
  ),
  "/api/automation-scenarios/run": studioCommand(
    AutomationScenarioSelectionSchema,
    AutomationScenarioResultSchema,
  ),
  "/api/automation-drafts/debug": studioQuery(
    AutomationDebugRequestSchema,
    AutomationDebugResultSchema,
  ),
  "/api/automation-drafts/deploy": studioCommand(
    AutomationDraftDeploymentSchema,
    AutomationDeploymentStatusSchema,
  ),
  "/api/automation-drafts/deployment": studioQuery(
    Empty,
    AutomationDeploymentStatusSchema,
  ),
  "/api/automation-drafts/retry": studioCommand(
    Schema.Struct({ operationId: text }),
    AutomationDeploymentStatusSchema,
  ),
  "/api/automation-drafts/list": studioQuery(
    Empty,
    Schema.Struct({ drafts: list(StudioActionDraft) }),
  ),
  "/api/automation-drafts/preview": studioCommand(
    Schema.Struct({
      id: text,
      expectedRevision: number,
      requestId: text,
      fields: AutomationRuntimeFieldsSchema,
      arguments: optional(AutomationRuntimeFieldsSchema),
    }),
    Schema.Struct({ runId: nullableText }),
  ),
  "/api/automation-drafts/simulate": studioQuery(
    Schema.Struct({
      id: text,
      expectedRevision: number,
      input: AutomationInputSchema,
    }),
    Schema.Struct({
      matches: boolean,
      reason: text,
      fields: AutomationRuntimeFieldsSchema,
      triggerIndex: Schema.NullOr(number),
    }),
  ),
  "/api/automation-drafts/save": studioCommand(
    Schema.Struct({
      enabled: optional(boolean),
      definition: CommunityActionDefinitionSchema,
      expectedRevision: number,
    }),
    StudioActionDraft,
  ),
  "/api/automation-drafts/import": studioCommand(
    Schema.Struct({
      ...AutomationBundleSchema.fields,
      selection: optional(list(text)),
      duplicates: optional(Schema.Literals(["copy", "skip", "replace"])),
      expectedRevisions: optional(Schema.Record(text, number)),
    }),
    Schema.Struct({ drafts: list(AutomationDraftSchema) }),
    { studio: automationImportBytes },
  ),
  "/api/integrations/streamlabs-wheel/status": streamlabs(
    Empty,
    StreamlabsWheelStatusSchema,
  ),
  "/api/integrations/streamlabs-wheel/begin": streamlabs(
    StreamlabsWheelBeginSchema,
    Schema.Struct({ url: text }),
  ),
  "/api/integrations/streamlabs-wheel/retry-credentials": streamlabs(
    Schema.Struct({ expectedRevision: number }),
    StreamlabsWheelStatusSchema,
  ),
  "/api/integrations/streamlabs-wheel/cancel": streamlabs(Empty, Ok),
  "/api/integrations/streamlabs-wheel/disconnect": streamlabs(
    Schema.Struct({ expectedRevision: number }),
    Ok,
  ),
  "/api/integrations/oauth/configuration": oauth(
    Empty,
    Schema.Struct({
      providers: list(
        Schema.Struct({
          provider: Schema.Literals(["patreon", "fourthwall"]),
          available: boolean,
          redirectUri: text,
          status: Schema.Literals([
            "idle",
            "authorizing",
            "connected",
            "error",
          ]),
          error: Schema.NullOr(text),
        }),
      ),
    }),
  ),
  "/api/integrations/oauth/begin": oauth(
    Schema.Struct({
      provider: Schema.Literals(["patreon", "fourthwall"]),
      expectedRevision: number,
      app: optional(
        Schema.Struct({
          clientId: text.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
          clientSecret: text.check(
            Schema.isMinLength(1),
            Schema.isMaxLength(4096),
          ),
        }),
      ),
    }),
    Schema.Struct({ url: text }),
  ),
  "/api/integrations/oauth/cancel": oauth(
    Schema.Struct({ provider: Schema.Literals(["patreon", "fourthwall"]) }),
    Ok,
  ),
  "/api/integrations/elgato": execution(Empty, ElgatoIntegrationsSchema),
  "/api/integrations/elgato/configure": execution(
    ElgatoSetupSchema,
    ElgatoIntegrationsSchema,
  ),
  "/api/integrations/list": integrations(
    Schema.Struct({}),
    Schema.Struct({ connections: Schema.Array(IntegrationConnectionSchema) }),
  ),
  "/api/integrations/remove": integrations(IntegrationRemovalSchema, Ok),
  "/api/integrations/configure": integrations(
    IntegrationConfigurationSchema,
    IntegrationConnectionSchema,
  ),
  "/api/plugins/webhooks/inbox": plugins(
    Schema.Struct({
      id: Schema.String.check(Schema.isMaxLength(40)),
      expectedRevision: number,
    }),
    PluginRelayQueueSchema,
  ),
  "/api/plugins/webhooks/discard": plugins(
    Schema.Struct({
      id: Schema.String.check(Schema.isMaxLength(40)),
      expectedRevision: number,
      ids: Schema.Array(Schema.String.check(Schema.isMaxLength(200))).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(20),
      ),
    }),
    Schema.Struct({ discarded: number, pending: number }),
  ),
  "/api/plugins/webhooks": plugins(
    Empty,
    Schema.Struct({ webhooks: list(PluginWebhookSchema) }),
  ),
  "/api/plugins/webhooks/configure": plugins(
    Schema.Struct({
      pluginId: Schema.String.check(Schema.isMaxLength(80)),
      sourceId: Schema.String.check(Schema.isMaxLength(80)),
      provider: Schema.Literals(["kofi", "generic", "patreon", "fourthwall"]),
      expectedRevision: Schema.Number.check(
        Schema.isInt(),
        Schema.isGreaterThanOrEqualTo(0),
      ),
      enabled: boolean,
      token: optional(Schema.String.check(Schema.isMaxLength(4096))),
      restoreMissingEventDefinitions: optional(boolean),
      restoreMissingEventFields: optional(boolean),
    }),
    PluginWebhookSchema,
  ),
  "/api/automations/show-modes": execution(
    Empty,
    Schema.Struct({
      state: AutomationShowModesSchema,
      actions: list(Schema.Struct({ id: text, name: text, group: text })),
    }),
  ),
  "/api/automations/show-modes/change": execution(
    AutomationShowModeChangeSchema,
    AutomationShowModesSchema,
  ),
  "/api/automations/quotes/list": execution(
    Schema.Struct({
      cursor: optional(number),
      search: optional(text.check(Schema.isMaxLength(200))),
    }),
    Schema.Struct({
      quotes: list(AutomationQuoteSchema),
      nextCursor: Schema.NullOr(number),
    }),
  ),
  "/api/automations/quotes/save": execution(
    Schema.Struct({
      id: optional(number),
      text: text.check(Schema.isMaxLength(2000)),
      author: text.check(Schema.isMaxLength(200)),
      metadata: optional(AutomationQuoteMetadataSchema),
      expectedRevision: number,
    }),
    AutomationQuoteSchema,
  ),
  "/api/automations/quotes/remove": execution(
    Schema.Struct({ id: number, expectedRevision: number }),
    Schema.Struct({ removed: boolean }),
  ),
  "/api/automations/values/scopes": execution(
    Empty,
    Schema.Struct({
      scopes: Schema.Array(Schema.Struct({ scope: text, count: number })),
    }),
  ),
  "/api/automations/values/list": execution(
    Schema.Struct({ scope: text.check(Schema.isMaxLength(6500)) }),
    Schema.Struct({ values: AutomationRuntimeFieldsSchema }),
  ),
  "/api/automations/values/set": execution(
    Schema.Struct({
      scope: text.check(Schema.isMaxLength(6500)),
      key: text.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,59}$/)),
      value: AutomationValueSchema,
      expectedExists: boolean,
      expectedValue: AutomationValueSchema,
    }),
    Schema.Struct({ values: AutomationRuntimeFieldsSchema }),
  ),
  "/api/automations/values/remove": execution(
    Schema.Struct({
      scope: text.check(Schema.isMaxLength(6500)),
      key: text.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,59}$/)),
      expectedValue: AutomationValueSchema,
    }),
    Schema.Struct({ values: AutomationRuntimeFieldsSchema }),
  ),
  "/api/automations/simulate": execution(
    Schema.Struct({ id: text, input: AutomationInputSchema }),
    Schema.Struct({
      matches: boolean,
      reason: text,
      fields: AutomationRuntimeFieldsSchema,
      triggerIndex: Schema.NullOr(number),
    }),
  ),
  "/api/automations/diagnostics": execution(
    Empty,
    Schema.Struct({ entries: list(AutomationAdmissionSchema) }),
  ),
  "/api/automations/catalog": execution(
    Schema.Struct({
      scene: optional(text),
      source: optional(text),
      connectionId: optional(ObsConnectionIdSchema),
    }),
    Schema.Struct({
      events: list(
        Schema.Struct({
          key: text,
          label: text,
          placement: AutomationPlacementSchema,
          event: text,
          source: text,
          platform: optional(SourceConfigSchema.fields.kind),
          obsEventName: optional(ObsProtocolEventNameSchema),
          twitchNotification: optional(TwitchNotificationFilterSchema),
          twitchHypeTrain: optional(TwitchHypeTrainTriggerFilterSchema),
          twitchStreamUpdate: optional(TwitchStreamUpdateTriggerFilterSchema),
          twitchCharity: optional(TwitchCharityTriggerFilterSchema),
          youtubeTimeout: optional(YoutubeTimeoutFilterSchema),
          twitchPowerUp: optional(TwitchPowerUpTriggerFilterSchema),
          twitchReward: optional(TwitchRewardTriggerFilterSchema),
          fields: list(
            Schema.Struct({
              name: text,
              label: text,
              type: Schema.Literals([
                "number",
                "string",
                "boolean",
                "array",
                "object",
              ]),
              optional: boolean,
              example: optional(AutomationValueSchema),
            }),
          ),
        }),
      ),
      alerts: list(
        Schema.Struct({
          overlayId: text,
          overlayName: text,
          layerId: text,
          layerName: text,
          settings: optional(AlertSchema),
        }),
      ),
      obs: Schema.Struct({
        connected: boolean,
        error: nullableText,
        scenes: list(text),
        groups: optional(list(text)),
        inputs: list(text),
        sources: list(
          Schema.Struct({
            scene: text,
            name: text,
            isGroup: optional(boolean),
          }),
        ),
        filters: list(Schema.Struct({ source: text, name: text })),
      }),
    }),
  ),
  "/api/automations/live": execution(
    Schema.Struct({}),
    Schema.Struct({
      showModes: AutomationShowModesSchema,
      actions: list(
        Schema.Struct({
          id: text,
          name: text,
          revision: number,
          enabled: boolean,
        }),
      ),
      queues: list(AutomationQueueViewSchema),
      failureCount: number,
      intake: Schema.Struct({
        pending: number,
        oldestAcceptedAt: Schema.NullOr(number),
        error: nullableText,
      }),
      error: nullableText,
    }),
  ),
  "/api/automations/deploy": execution(
    AutomationActivationSchema,
    AutomationActivationReceiptSchema,
    { live: automationDeploymentBytes },
  ),
  "/api/automations/deployment": execution(
    Empty,
    Schema.NullOr(
      Schema.Struct({
        request: AutomationActivationSchema,
        receipt: AutomationActivationReceiptSchema,
      }),
    ),
  ),
  "/api/automations/list": execution(
    Schema.Struct({}),
    Schema.Struct({
      showModes: AutomationShowModesSchema,
      definitions: list(AutomationSavedSchema),
      queues: list(AutomationQueueViewSchema),
      runs: list(AutomationRunSummarySchema),
      historyCursor: Schema.NullOr(AutomationHistoryCursorSchema),
      valueReferences: list(text),
      values: list(
        Schema.Struct({
          scope: text,
          key: text,
          value: AutomationValueSchema,
        }),
      ),
      intake: Schema.Struct({
        pending: number,
        oldestAcceptedAt: Schema.NullOr(number),
        error: nullableText,
      }),
      error: nullableText,
    }),
  ),
  "/api/automations/inspect": execution(
    Schema.Struct({ id: text }),
    AutomationRunSchema,
  ),
  "/api/automations/history": execution(
    Schema.Struct({ before: AutomationHistoryCursorSchema }),
    Schema.Struct({
      runs: list(AutomationRunSummarySchema),
      next: Schema.NullOr(AutomationHistoryCursorSchema),
    }),
  ),
  "/api/automations/queue-control": execution(
    Schema.Union([
      Schema.Struct({
        type: Schema.Literal("pause-all"),
        queues: list(AutomationQueueSchema),
      }),
      Schema.Struct({
        type: Schema.Literal("cancel-pending"),
        queue: AutomationQueueSchema,
      }),
    ]),
    Schema.Struct({ affected: number }),
  ),
  "/api/automations/run-receipt": execution(
    Schema.Struct({ id: text, requestId: text, dryRun: boolean }),
    Schema.Union([
      Schema.Struct({ status: Schema.Literal("missing") }),
      Schema.Struct({
        status: Schema.Literal("accepted"),
        runId: nullableText,
      }),
    ]),
  ),
  // Owner-only recovery. No automation or SDK operation can access these routes.
  "/api/automations/retained": execution(
    Schema.Struct({
      offset: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 4096 })),
    }),
    Schema.Struct({
      items: Schema.Array(retainedCollection),
      hasMore: boolean,
    }),
  ),
  "/api/automations/retained/export": execution(
    Schema.Struct({
      ...retainedCollection.fields,
      after: text.check(Schema.isMaxLength(100)),
    }),
    Schema.Struct({
      rows: Schema.Array(
        Schema.Struct({
          key: text,
          revision: number,
          value: AutomationValueSchema,
        }),
      ),
      more: boolean,
    }),
  ),
  "/api/automations/retained/purge": execution(
    retainedCollection,
    Schema.Struct({ removed: Schema.Int }),
  ),
  "/api/automations/reservations": execution(
    Schema.Struct({
      offset: number.check(
        Schema.isInt(),
        Schema.isBetween({ minimum: 0, maximum: 100000 }),
      ),
    }),
    Schema.Struct({
      pending: Schema.Array(reservation).check(Schema.isMaxLength(20)),
      hasMore: boolean,
    }),
  ),
  "/api/automations/reservations/settle": execution(
    Schema.Struct({ ...reservation.fields, decision: settlement.decision }),
    Schema.Struct({ replayed: boolean }),
  ),
  "/api/automations/youtube-chapters/review": execution(
    Schema.Struct({ runId: text.check(Schema.isMaxLength(100)) }),
    Schema.Struct({
      reviewId: text,
      expiresAt: number,
      videoId: text,
      channelId: text,
      title: text,
      endedAt: text,
      original: text,
      proposed: text,
    }),
  ),
  "/api/automations/youtube-chapters/publish": execution(
    Schema.Struct({
      reviewId: text.check(Schema.isMaxLength(100)),
      confirmVideo: text.check(Schema.isPattern(/^[a-zA-Z0-9_-]{11}$/u)),
    }),
    Schema.Struct({ videoId: text, confirmed: Schema.Literal(true) }),
  ),
  "/api/automations/control-options": execution(
    Schema.Struct({
      ...OwnerControlTargetSchema.fields,
      id: text,
      expectedRevision: number,
    }),
    Schema.Struct({ options: OwnerControlOptionsSchema }),
  ),
  "/api/automations/run": execution(
    Schema.Struct({
      id: text,
      requestId: text,
      expectedRevision: number,
      dryRun: boolean,
      fields: AutomationFieldsSchema,
      arguments: optional(AutomationRuntimeFieldsSchema),
      ownerControl: optional(OwnerControlSubmissionSchema),
    }),
    Schema.Struct({ runId: nullableText }),
  ),
  "/api/automations/preview": execution(
    Schema.Struct({
      id: text,
      requestId: text,
      definitions: Schema.Array(AutomationDraftSchema).check(
        Schema.isMaxLength(automationHostCatalogLimits.definitions),
      ),
      fields: AutomationRuntimeFieldsSchema,
      arguments: optional(AutomationRuntimeFieldsSchema),
    }),
    Schema.Struct({ runId: nullableText }),
    { live: automationDeploymentBytes },
  ),
  "/api/audio/outputs": execution(
    Empty,
    Schema.Struct({
      devices: list(Schema.Struct({ id: text, name: text })),
      lastGoodDevices: list(Schema.Struct({ id: text, name: text })),
      voices: Schema.optional(
        Schema.Array(SpeechVoiceSchema).check(Schema.isMaxLength(256)),
      ),
      state: Schema.Literals(["unknown", "ready", "failed", "stale"]),
      observedAt: Schema.NullOr(Schema.Number),
      error: nullableText,
    }),
  ),
  "/api/audio/report-outputs": execution(
    Schema.Struct({
      voices: Schema.optional(
        Schema.Array(SpeechVoiceSchema).check(Schema.isMaxLength(256)),
      ),
      voicesTruncated: Schema.optional(Schema.Boolean),
      error: Schema.optional(
        Schema.NullOr(text.check(Schema.isMaxLength(500))),
      ),
      devices: Schema.Array(
        Schema.Struct({
          id: text.check(Schema.isMaxLength(200)),
          name: text.check(Schema.isMaxLength(200)),
        }),
      ).check(Schema.isMaxLength(64)),
    }),
    Ok,
  ),
  "/api/audio/outcomes": execution(
    Empty,
    Schema.Struct({
      outcomes: Schema.Array(AudioOutcomeSchema).check(Schema.isMaxLength(128)),
    }),
  ),
  "/api/audio/list": execution(
    Empty,
    Schema.Struct({
      assets: list(AudioAssetSchema),
      archived: Schema.optional(list(AudioAssetSchema)),
      connected: boolean,
    }),
  ),
  "/api/audio/upload": execution(
    Schema.Struct({
      name: text.check(Schema.isMaxLength(200)),
      data: text.check(Schema.isMaxLength(14000000)),
    }),
    AudioAssetSchema,
    { studio: 28 * 1024 * 1024, live: 14 * 1024 * 1024 },
  ),
  "/api/audio/rename": execution(
    Schema.Struct({
      id: text,
      name: text.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
    }),
    Ok,
  ),
  "/api/audio/archive": audioArchive(Id, Ok),
  "/api/audio/restore": execution(Id, Ok),
  "/api/audio/preview": execution(
    Schema.Struct({
      id: text,
      assetId: text,
      deviceId: text.check(Schema.isMaxLength(200)),
      volume: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
    }),
    Schema.Struct({ completed: boolean }),
  ),
  "/api/audio/stop-preview": execution(Id, Ok),
  "/api/audio/next": execution(Empty, Schema.NullOr(AudioJobSchema)),
  "/api/audio/active": execution(Id, Schema.Struct({ active: boolean })),
  "/api/audio/complete": execution(
    Schema.Struct({ id: text, error: nullableText }),
    Ok,
  ),
  "/api/controls/list": execution(
    Empty,
    Schema.Struct({
      controls: list(AutomationControlSchema),
      hotkeys: list(AutomationHotkeySchema),
      devices: list(
        Schema.Struct({ id: text, name: text, actionIds: list(text) }),
      ),
    }),
  ),
  "/api/controls/stream-deck/keys": execution(
    Empty,
    Schema.Struct({
      decks: list(
        Schema.Struct({
          controlId: text,
          devices: list(StreamDeckDeviceSchema).check(Schema.isMaxLength(32)),
          profiles: list(StreamDeckProfileSchema).check(Schema.isMaxLength(32)),
        }),
      ).check(Schema.isMaxLength(32)),
      keys: list(
        Schema.Struct({
          controlId: text,
          name: text,
          buttonId: text,
          actionId: text,
        }),
      ).check(Schema.isMaxLength(4096)),
    }),
  ),
  "/api/controls/core/configuration": execution(Empty, CoreDesktopInputsSchema),
  "/api/controls/core/voice": execution(
    Schema.Struct({
      id: Schema.String.check(Schema.isMaxLength(100)),
      audio: Schema.String.check(Schema.isMaxLength(214000)),
    }),
    Ok,
  ),
  "/api/controls/core/next": execution(
    Empty,
    Schema.NullOr(
      Schema.Struct({
        id: Schema.String,
        operation: CoreDesktopNativeOperationSchema,
      }),
    ),
  ),
  "/api/controls/core/active": execution(
    Id,
    Schema.Struct({ active: Schema.Boolean }),
  ),
  "/api/controls/core/complete": execution(
    Schema.Struct({
      id: Schema.String,
      error: Schema.NullOr(Schema.String),
      result: AutomationRuntimeFieldsSchema,
    }),
    Ok,
  ),
  "/api/controls/core/events": execution(
    Schema.Struct({
      inputs: Schema.Array(AutomationInputSchema).check(Schema.isMaxLength(64)),
    }),
    Ok,
  ),
  "/api/controls/midi/output/next": execution(
    Empty,
    Schema.NullOr(MidiOutputJobSchema),
  ),
  "/api/controls/midi/output/complete": execution(
    Schema.Struct({
      id: Schema.String,
      error: Schema.NullOr(Schema.String.check(Schema.isMaxLength(200))),
    }),
    Ok,
  ),
  "/api/controls/midi": execution(
    Empty,
    Schema.Struct({
      ...MidiConfigurationSchema.fields,
      revision: number,
      status: MidiStatusSchema,
      learning: Schema.NullOr(MidiLearningLeaseSchema),
    }),
  ),
  "/api/controls/midi/learn/session": execution(Empty, MidiLearningLeaseSchema),
  "/api/controls/midi/fader": execution(
    Schema.Struct({
      requestId: Schema.String.check(Schema.isUUID()),
      expectedRevision: Schema.Int,
      index: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 255 })),
      value: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 127 })),
    }),
    ControlOutputs["/api/controls/invoke"],
  ),
  "/api/controls/midi/learn": execution(
    Schema.Struct({
      active: boolean,
      sessionId: MidiLearningLeaseSchema.fields.sessionId,
    }),
    Ok,
  ),
  "/api/controls/midi/save": execution(
    Schema.Struct({
      ...MidiConfigurationSchema.fields,
      expectedRevision: number,
    }),
    Ok,
  ),
  "/api/controls/device-grant": execution(
    Schema.Struct({
      deviceId: text,
      actionIds: list(text).check(Schema.isMaxLength(100)),
    }),
    Ok,
  ),
  "/api/controls/native-status": execution(
    Empty,
    Schema.Struct({ connected: boolean, errors: list(text) }),
  ),
  "/api/developer/status": execution(
    Empty,
    Schema.Struct({
      configuration: DeveloperConfigurationSchema,
      url: Schema.NullOr(text),
      udpPort: Schema.NullOr(Schema.Number),
      error: Schema.NullOr(text),
      ...DeveloperDiagnosticsSchema.fields,
    }),
  ),
  "/api/automations/script/check": execution(
    Schema.Struct({ source: Schema.String.check(Schema.isMaxLength(64000)) }),
    Schema.Struct({ ok: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
  ),
  "/api/developer/configure": execution(DeveloperConfigurationSchema, Ok),
  "/api/developer/grants": execution(
    Empty,
    Schema.Struct({ grants: list(DeveloperGrantSchema) }),
  ),
  "/api/developer/create-grant": execution(
    DeveloperGrantInputSchema,
    Schema.Struct({ grant: DeveloperGrantSchema, token: text }),
  ),
  "/api/developer/revoke-grant": execution(
    Schema.Struct({
      id: text,
      requireDrained: Schema.optional(Schema.Boolean),
    }),
    Ok,
  ),
  "/api/developer/test-companion": execution(Id, Ok),
  "/api/controls/create": execution(
    Schema.Struct({
      name: AutomationControlSchema.fields.name,
      actionIds: AutomationControlSchema.fields.actionIds,
    }),
    Schema.Struct({ control: AutomationControlSchema, token: text }),
  ),
  "/api/controls/revoke": execution(Id, Ok),
  "/api/controls/hotkeys": execution(
    Schema.Struct({
      hotkeys: list(AutomationHotkeySchema).check(Schema.isMaxLength(32)),
    }),
    Ok,
  ),
  "/api/controls/actions": device(
    Empty,
    ControlOutputs["/api/controls/actions"],
  ),
  "/api/controls/invoke": device(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
      requestId: text.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
      fields: AutomationFieldsSchema,
    }),
    ControlOutputs["/api/controls/invoke"],
  ),
  "/api/controls/eligible-actions": execution(
    Empty,
    ControlOutputs["/api/controls/actions"],
  ),
  "/api/controls/stream-deck/poll": device(
    StreamDeckPollInputSchema,
    StreamDeckPollOutputSchema,
  ),
  "/api/controls/stream-deck/close": device(StreamDeckCloseInputSchema, Ok),
  "/api/controls/status": device(Id, ControlOutputs["/api/controls/status"]),
  "/api/automations/cancel": execution(
    Schema.Struct({ id: text }),
    Schema.Struct({ ok: Schema.Literal(true) }),
  ),
  "/api/automations/queue": execution(
    AutomationQueueSchema,
    AutomationQueueSchema,
  ),
  "/api/plugins/list": plugins(
    Empty,
    Schema.Struct({ plugins: list(InstalledPluginSchema) }),
  ),
  "/api/plugins/players": plugins(PlayerControlSchema, PlayerRosterSchema),
  "/api/plugins/data": plugins(
    Schema.Struct({ overlay: OverlaySchema }),
    Schema.Record(text, PluginDataSchema),
    {
      studio: publicationLimits.manifestBytes,
      live: publicationLimits.manifestBytes,
    },
  ),
  "/api/community-runtime/configure": execution(
    Schema.Struct({
      appId: CommunityConfigurationSchema.fields.appId,
      preflight: optional(boolean),
      actionMap: Schema.Record(text, text).check(
        Schema.isMaxProperties(100),
        Schema.makeFilter(
          (actions) =>
            new Set(Object.values(actions)).size ===
              Object.keys(actions).length ||
            "Choose distinct deployed action IDs",
        ),
      ),
      pluginIds: Schema.Array(text).check(Schema.isMaxLength(8)),
      requiresIdle: boolean,
      fields: CommunitySettingsSchema,
      pollAuthorizations: Schema.optional(CommunityPollAuthorizationsSchema),
      requests: Schema.optional(CommunityRequestsSchema),
      schemaVersion: Schema.optional(CommunitySettingsVersionSchema),
      migrations: Schema.optional(CommunitySettingsMigrationsSchema),
      resources: CommunityResourcesSchema,
    }),
    Ok,
  ),
  "/api/community-settings/read": execution(
    Schema.Struct({ appId: CommunityConfigurationSchema.fields.appId }),
    CommunityConfigurationSchema,
  ),
  "/api/community-settings/hue": execution(
    Schema.Struct({
      appId: CommunityConfigurationSchema.fields.appId,
      expectedRevision: number,
      address: HueAddressSchema,
    }),
    HueCertificateSchema,
  ),
  "/api/community-settings/hue-discover": execution(
    Schema.Struct({
      appId: CommunityConfigurationSchema.fields.appId,
      expectedRevision: number,
    }),
    Schema.Struct({
      addresses: Schema.Array(HueAddressSchema).check(Schema.isMaxLength(32)),
    }),
  ),
  "/api/community-settings/hue-connect": execution(
    Schema.Struct({
      appId: CommunityConfigurationSchema.fields.appId,
      expectedRevision: number,
      connection: HueConnectSchema,
    }),
    Schema.Struct({
      ticket: HueSelectionSchema.fields.ticket,
      catalog: HueResourcesSchema,
    }),
  ),
  "/api/community-settings/probe": execution(
    Schema.Struct({
      appId: CommunityConfigurationSchema.fields.appId,
      expectedRevision: number,
      requestId: CommunityConfigurationSchema.fields.appId,
      secret: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))),
      approvedOrigin: Schema.optional(
        Schema.String.check(Schema.isMaxLength(260)),
      ),
    }),
    Schema.Struct({
      status: number,
      choices: Schema.Array(
        Schema.Struct({
          label: Schema.String.check(Schema.isMaxLength(200)),
          values: CommunitySettingValuesSchema,
        }),
      ).check(Schema.isMaxLength(communityRequestItemLimit)),
    }),
  ),
  "/api/community-settings/images": execution(
    Schema.Struct({ appId: CommunityConfigurationSchema.fields.appId }),
    Schema.Struct({
      images: Schema.Array(
        Schema.Struct({
          media: text,
          preview: text,
          width: number,
          height: number,
          bytes: number,
          expiresAt: number,
        }),
      ).check(Schema.isMaxLength(16)),
    }),
  ),
  "/api/community-settings/save": execution(
    Schema.Struct({
      hue: Schema.optional(Schema.NullOr(HueSelectionSchema)),
      appId: CommunityConfigurationSchema.fields.appId,
      expectedRevision: number,
      values: CommunitySettingValuesSchema,
      uploads: Schema.optional(
        Schema.Record(text, Schema.NullOr(ImageUploadApprovalSchema)),
      ),
      approvedOrigins: Schema.optional(
        Schema.Record(text, Schema.String.check(Schema.isMaxLength(260))),
      ),
      directories: Schema.optional(
        Schema.Record(
          text,
          Schema.NullOr(
            Schema.Struct({
              path: Schema.String.check(
                Schema.isMinLength(1),
                Schema.isMaxLength(1024),
              ),
              approved: Schema.Literal(true),
            }),
          ),
        ),
      ),
      secrets: Schema.Record(
        text,
        Schema.NullOr(Schema.String.check(Schema.isMaxLength(2000))),
      ),
    }),
    CommunityConfigurationSchema,
  ),
  "/api/community-settings/remove": execution(
    Schema.Struct({ appId: CommunityConfigurationSchema.fields.appId }),
    Ok,
  ),
  "/api/community-assets/configure": execution(
    Schema.Struct({
      appId: text,
      componentHashes: Schema.Array(
        CommunityAssetPayloadSchema.fields.hash,
      ).check(Schema.isMaxLength(64)),
      assets: Schema.Array(CommunityAssetPayloadSchema).check(
        Schema.isMaxLength(64),
      ),
    }),
    Ok,
    { live: 48 * 1024 * 1024 },
  ),
  "/api/community-assets/remove": execution(Schema.Struct({ appId: text }), Ok),
  "/api/community-assets/read": execution(
    Schema.Struct({ hash: CommunityAssetPayloadSchema.fields.hash }),
    CommunityAssetPayloadSchema,
  ),
  "/api/community-assets/restore": execution(
    Schema.Struct({ assets: ComponentAssetsSchema }),
    Ok,
    { live: 65 * 1024 * 1024 },
  ),
  "/api/community-extensions/configure": execution(
    Schema.Struct({
      appId: CommunityConfigurationSchema.fields.appId,
      extensions: CommunityExtensionsSchema,
    }),
    Ok,
  ),
  "/api/community-extensions/list": execution(
    Empty,
    Schema.Struct({ extensions: Schema.Array(CommunityExtensionStateSchema) }),
  ),
  "/api/community-extensions/control": execution(
    Schema.Struct({
      appId: CommunityConfigurationSchema.fields.appId,
      id: text,
      expectedRevision: number,
      command: Schema.Literals(["start", "stop"]),
    }),
    CommunityExtensionStateSchema,
  ),
  "/api/community-extensions/remove": execution(
    Schema.Struct({ appId: CommunityConfigurationSchema.fields.appId }),
    Ok,
  ),
  "/api/community-apps/list": studioQuery(
    Empty,
    Schema.Struct({
      installations: Schema.Array(CommunityAppInstallationSchema).check(
        Schema.isMaxLength(64),
      ),
    }),
  ),
  "/api/community-apps/summary": studioQuery(
    Schema.Struct({ requestId: CommunityAppRequestIdSchema }),
    CommunitySummarySchema,
  ),
  "/api/community-apps/releases": studioCommand(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      expectedRevision: CommunityAppRevisionSchema,
    }),
    CommunityFeedSchema,
  ),
  "/api/community-apps/download": studioCommand(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      expectedRevision: CommunityAppRevisionSchema,
      release: CommunityReleaseSchema,
    }),
    CompiledCommunityAppSchema,
  ),
  "/api/community-apps/review": studioQuery(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
    }),
    Schema.Struct({
      app: CompiledCommunityAppSchema,
      installation: CommunityAppInstallationSchema,
    }),
  ),
  "/api/community-apps/previous": studioQuery(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      expectedRevision: CommunityAppRevisionSchema,
    }),
    CompiledCommunityAppSchema,
  ),
  "/api/community-apps/helper": studioCommand(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      expectedRevision: CommunityAppRevisionSchema,
      command: ManagedCompanionCommandSchema,
    }),
    ManagedCompanionStatusSchema,
    { studio: 12 * 1024 * 1024 },
  ),
  "/api/community-apps/helper-status": studioQuery(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      expectedRevision: CommunityAppRevisionSchema,
    }),
    ManagedCompanionStatusSchema,
  ),
  "/api/community-apps/pair": studioCommand(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      expectedRevision: CommunityAppRevisionSchema,
      days: Schema.Literals([1, 7, 30]),
    }),
    Schema.Struct({ grant: DeveloperGrantSchema, token: text }),
  ),
  "/api/community-apps/template": studioCommand(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      expectedRevision: CommunityAppRevisionSchema,
      templateId: text,
    }),
    Schema.Struct({ id: text }),
  ),
  "/api/community-apps/asset": studioCommand(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      expectedRevision: CommunityAppRevisionSchema,
      overlayId: text,
      path: text,
    }),
    AssetSchema,
  ),
  "/api/community-apps/resume": studioCommand(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      review: Schema.optional(
        Schema.Struct({
          expectedRevision: CommunityAppRevisionSchema,
          expectedPluginRevisions: CommunityAppPluginRevisionsSchema,
        }),
      ),
    }),
    CommunityAppInstallationSchema,
  ),
  "/api/community-apps/activate": studioCommand(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      expectedRevision: CommunityAppRevisionSchema,
      drafts: AutomationDraftDeploymentSchema.fields.drafts,
      commandApproval: AutomationDraftDeploymentSchema.fields.commandApproval,
    }),
    AutomationDeploymentStatusSchema,
  ),
  "/api/community-apps/copy": studioCommand(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      expectedRevision: CommunityAppRevisionSchema,
      drafts: Schema.Array(
        Schema.Struct({
          id: text,
          expectedRevision: CommunityAppRevisionSchema,
        }),
      ).check(Schema.isMaxLength(100)),
    }),
    Schema.Struct({ drafts: list(AutomationDraftSchema) }),
  ),
  "/api/community-apps/cancel": studioCommand(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      expectedRevision: CommunityAppRevisionSchema,
    }),
    CommunityAppInstallationSchema,
  ),
  "/api/community-apps/deactivate": studioCommand(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      expectedRevision: CommunityAppRevisionSchema,
    }),
    AutomationDeploymentStatusSchema,
  ),
  "/api/community-apps/upgrade-plan": studioCommand(
    CommunityUpgradePlanInputSchema,
    CommunityUpgradePlanSchema,
    { studio: 48 * 1024 * 1024 },
  ),
  "/api/community-apps/upgrade-plans": studioQuery(
    Empty,
    Schema.Struct({
      plans: Schema.Array(CommunityUpgradePlanSchema).check(
        Schema.isMaxLength(32),
      ),
    }),
  ),
  "/api/community-apps/resume-upgrade-plan": studioCommand(
    Schema.Struct({ planId: CommunityAppRequestIdSchema }),
    CommunityUpgradePlanSchema,
  ),
  "/api/community-apps/update": studioCommand(
    CommunityAppUpdateSchema,
    CommunityAppInstallationSchema,
    { studio: 48 * 1024 * 1024 + 4096 },
  ),
  "/api/community-apps/remove": studioCommand(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      expectedRevision: CommunityAppRevisionSchema,
    }),
    CommunityAppInstallationSchema,
  ),
  "/api/community-apps/install": studioCommand(
    Schema.Struct({
      requestId: CommunityAppRequestIdSchema,
      app: CompiledCommunityAppSchema,
      expectedPluginRevisions: CommunityAppPluginRevisionsSchema,
      approvedPermissions: Schema.optional(CommunityPermissionsSchema),
    }),
    CommunityAppInstallationSchema,
    { studio: 48 * 1024 * 1024 + 4096 },
  ),
  "/api/plugins/install": plugins(
    Schema.Struct({ preview: PluginPreviewSchema, expectedRevision: number }),
    InstalledPluginSchema,
  ),
  "/api/plugins/remove": plugins(
    Schema.Struct({ id: text, expectedRevision: number }),
    Ok,
  ),

  "/api/host/health": host(
    Empty,
    Schema.Struct({
      pid: number,
      hostId: text,
      protocolVersion: number,
      appVersion: text,
      uptime: number,
      restartBlockedReason: nullableText,
    }),
  ),
  "/api/host/descriptor": host(Empty, HostDescriptorSchema),
  "/api/sync": host(
    Schema.Struct({ ...SyncInputSchema.fields, overlayId: optional(text) }),
    SyncPacketSchema,
  ),
  "/api/overlay/sync": output(
    Schema.Struct({
      ...SyncInputSchema.fields,
      overlayId: text,
      browser: optional(Schema.Literal(true)),
    }),
    BroadcastPacketSchema,
  ),
  "/api/state": studioQuery(
    Schema.Struct({ overlayId: optional(text) }),
    SnapshotSchema,
  ),
  "/api/remote/state": control(Empty, RemoteStateSchema),
  "/api/remote/sync": control(SyncInputSchema, RemoteStatePacketSchema),
  "/api/live/state": liveRead(
    Schema.Struct({ overlayId: optional(text) }),
    LiveStateSchema,
  ),
  "/api/live/sync": liveRead(
    Schema.Struct({ ...SyncInputSchema.fields, overlayId: optional(text) }),
    LiveStatePacketSchema,
  ),
  "/api/automations/first-words/history": execution(
    Empty,
    FirstWordsStatusSchema,
  ),
  "/api/automations/first-words/rule": execution(
    FirstWordsRuleSchema,
    FirstWordsRuleReceiptSchema,
  ),
  "/api/automations/first-words/reset": execution(
    FirstWordsIdentitySchema,
    Schema.Struct({ reset: Schema.Literal(true) }),
  ),
  "/api/automations/first-words/forget": execution(
    FirstWordsForgetSchema,
    Schema.Struct({ forgotten: Schema.Literal(true) }),
  ),
  "/api/accounts/kick/moderation-inbox": execution(
    Empty,
    KickModerationInboxSchema,
  ),
  "/api/accounts/kick/moderation-inbox/retry": execution(
    KickModerationIdentitySchema,
    Schema.Struct({
      outcome: Schema.Literal("accepted"),
      status: KickModerationInboxSchema,
    }),
  ),
  "/api/accounts/kick/moderation-inbox/discard": execution(
    KickModerationIdentitySchema,
    Schema.Struct({
      outcome: Schema.Literals(["discarded", "no-longer-pending", "accepted"]),
      status: KickModerationInboxSchema,
    }),
  ),
  "/api/accounts/twitch/upcoming-ads": execution(
    Empty,
    TwitchUpcomingAdsStatusSchema,
  ),
  "/api/accounts/twitch/operational-intake": execution(
    Empty,
    TwitchOperationalIntakeSchema,
  ),
  "/api/accounts/twitch/operational-intake/resume": execution(
    Schema.Struct({ gapId: text }),
    TwitchOperationalIntakeSchema,
  ),
  "/api/obs/images": execution(Empty, ObsManagedImagesSchema),
  "/api/obs/images/delete": execution(
    ObsManagedImageDeleteSchema,
    Schema.Struct({ deleted: Schema.Boolean }),
  ),
  "/api/obs/images/abort": execution(
    ObsManagedImageAbortSchema,
    Schema.Struct({ aborted: Schema.Boolean }),
  ),
  "/api/obs/connections": execution(Empty, ObsConnectionsSchema),
  "/api/obs/connections/show": execution(
    Schema.Struct({
      id: Schema.NullOr(ObsConnectionDefinitionSchema.fields.id),
      expected: Schema.NullOr(ObsConnectionDefinitionSchema.fields.id),
    }),
    ObsConnectionsSchema,
  ),
  "/api/obs/connections/add": execution(
    Schema.Struct({
      name: ObsConnectionDefinitionSchema.fields.name,
      address: ObsConnectionAddressSchema,
      password: optional(text),
    }),
    ObsConnectionsSchema,
  ),
  "/api/obs/connections/connect": execution(
    Schema.Struct({
      id: ObsConnectionDefinitionSchema.fields.id,
      password: optional(text),
    }),
    ObsConnectionsSchema,
  ),
  "/api/obs/connections/remove": execution(
    Schema.Struct({ id: ObsConnectionDefinitionSchema.fields.id }),
    ObsConnectionsSchema,
  ),
  "/api/obs/automation-intake": execution(Empty, ObsAutomationIntakeSchema),
  "/api/obs/automation-intake/resume": execution(
    Schema.Struct({ gapId: text }),
    ObsAutomationIntakeSchema,
  ),
  "/api/obs/reconnect": execution(EngineControl, Ok),
  "/api/multistream/setup": execution(Empty, BroadcastSetupSchema),
  "/api/multistream/output": execution(Empty, OutputSettingsSchema),
  "/api/multistream/configure-output": execution(
    OutputSettingsInputSchema,
    OutputSettingsSchema,
  ),
  "/api/accounts/youtube/refresh": accounts(Empty, Ok),
  "/api/accounts/youtube/studio": accounts(Empty, YoutubeStudioCatalogSchema),
  "/api/accounts/youtube/broadcasts/status": accounts(
    Empty,
    YoutubeBroadcastMonitoringStatusSchema,
  ),
  "/api/accounts/youtube/broadcasts/refresh": accounts(
    Schema.Struct({ accountId: YoutubeModerationIdentitySchema }),
    YoutubeBroadcastMonitoringStatusSchema,
  ),
  "/api/accounts/youtube/broadcasts/change": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      accountId: YoutubeModerationIdentitySchema,
      change: YoutubeBroadcastMonitoringChangeSchema,
    }),
    YoutubeBroadcastMonitoringStatusSchema,
  ),
  "/api/multistream/save": execution(
    Schema.Struct({ revision: number, destination: DestinationInputSchema }),
    Ok,
  ),
  "/api/multistream/layout": execution(
    Schema.Struct({ revision: number, layout: VerticalLayoutSchema }),
    Ok,
  ),
  "/api/multistream/remove": execution(
    Schema.Struct({ revision: number, id: DestinationId }),
    Ok,
  ),
  "/api/multistream/command": execution(MultistreamCommandSchema, Ok),
  "/api/command": control(
    RemoteCommandSchema,
    Schema.Struct({ ok: Schema.Literal(true), duplicate: optional(boolean) }),
  ),
  "/api/pair": control(
    Schema.Struct({ code: text, name: text }),
    Schema.Struct({ token: text, hostName: text }),
  ),
  "/api/overlay/save": studioCommand(
    Schema.Struct({ ...Revision.fields, overlay: OverlaySchema }),
    Schema.Struct({ id: text, revision: Schema.Int }),
    { studio: publicationLimits.manifestBytes },
  ),
  "/api/overlay/create": studioCommand(
    Schema.Struct({
      name: text,
      template: optional(
        Schema.Union([
          BuiltInOverlayTemplateSchema,
          Schema.Struct({ ...Id.fields, ...Revision.fields }),
        ]),
      ),
    }),
    Id,
  ),
  "/api/overlay/rename": studioCommand(
    Schema.Struct({ ...Revision.fields, id: text, name: text }),
    Ok,
  ),
  "/api/overlay/duplicate": studioCommand(
    Schema.Struct({ ...Revision.fields, id: text, name: text }),
    Schema.Struct({ id: text }),
  ),
  "/api/overlay/archive": studioCommand(
    Schema.Struct({ ...Revision.fields, id: text, archived: boolean }),
    Ok,
  ),
  "/api/overlay/template": studioCommand(
    Schema.Struct({ id: text, template: boolean }),
    Ok,
  ),
  "/api/overlay/trash": studioCommand(
    Schema.Struct({ ...Revision.fields, id: text }),
    Ok,
  ),
  "/api/overlay/recover": studioCommand(
    Schema.Struct({ ...Revision.fields, id: text }),
    Ok,
  ),
  "/api/overlay/reorder": studioCommand(
    Schema.Struct({ ids: Schema.Array(text), baseIds: Schema.Array(text) }),
    Ok,
  ),
  "/api/overlay/pin": studioCommand(
    Schema.Struct({ id: text, pinned: boolean }),
    Ok,
  ),
  "/api/overlay/publish": studioCommand(
    Schema.Struct({
      id: text,
      ...Revision.fields,
      // Never discard a second publication candidate while decoding the chosen source.
      version: optional(Schema.Never),
      overlay: optional(Schema.Never),
      source: Schema.Union([
        Schema.Struct({
          type: Schema.Literal("saved"),
          overlay: optional(Schema.Never),
          version: optional(Schema.Never),
        }),
        Schema.Struct({
          type: Schema.Literal("draft"),
          overlay: OverlaySchema,
          version: optional(Schema.Never),
        }),
        Schema.Struct({
          type: Schema.Literal("version"),
          version: Schema.Int.check(Schema.isGreaterThan(0)),
          overlay: optional(Schema.Never),
        }),
      ]),
      confirmedOperationId: optional(text),
    }),
    Schema.Union([
      Schema.Struct({
        type: Schema.Literal("queued"),
        operationId: text,
        version: Schema.Int,
        revision: Schema.Int,
      }),
      Schema.Struct({
        type: Schema.Literal("unchanged"),
        version: Schema.Int,
        revision: Schema.Int,
      }),
    ]),
    { studio: publicationLimits.manifestBytes },
  ),
  "/api/overlay/url": execution(
    Schema.Struct({ id: text }),
    Schema.Struct({ url: text }),
  ),
  "/api/overlay/browser-status": execution(
    Schema.Struct({ overlayId: text }),
    Schema.Struct({ version: Schema.Int, observers: Schema.Int }),
  ),
  "/api/overlay/browser-test": execution(
    Schema.Struct({
      overlayId: text,
      version: Schema.Int.check(Schema.isGreaterThan(0)),
    }),
    Ok,
  ),
  "/api/overlay/versions": studioQuery(
    Schema.Struct({
      id: text,
      before: optional(number),
      limit: optional(number),
    }),
    Schema.Struct({
      items: list(RevisionSummarySchema),
      nextCursor: Schema.NullOr(number),
    }),
  ),
  "/api/overlay/version": studioQuery(
    Schema.Struct({ id: text, version: number }),
    RevisionSchema,
  ),
  "/api/assets/upload": studioCommand(
    Schema.Struct({ overlayId: text, name: text, data: text }),
    AssetSchema,
    { studio: 28 * 1024 * 1024 },
  ),
  "/api/assets/remove": studioCommand(Id, Ok),
  "/api/assets/component": studioCommand(
    Schema.Struct({ overlayId: text, asset: CommunityAssetPayloadSchema }),
    Ok,
    { studio: 28 * 1024 * 1024 },
  ),
  "/api/design/export": studioQuery(
    Schema.Struct({ overlay: OverlaySchema }),
    DesignBundleSchema,
    { studio: publicationLimits.manifestBytes },
  ),
  "/api/design/import": studioCommand(
    Schema.Struct({
      id: text,
      ...Revision.fields,
      bundle: DesignBundleSchema,
    }),
    Ok,
    { studio: 65 * 1024 * 1024 },
  ),
  "/api/obs/source-scene": execution(
    Schema.Struct({ inputUuid: text, sceneUuid: text, enabled: boolean }),
    Ok,
  ),
  "/api/obs/source-placement": execution(
    Schema.Struct({
      inputUuid: text,
      sceneUuid: text,
      sceneItemId: Schema.Int,
      group: boolean,
      enabled: boolean,
    }),
    Ok,
  ),
  "/api/obs/source-claim": execution(
    Schema.Struct({ inputUuid: text, overlayId: text, layerId: text }),
    Schema.Struct({
      ...ObsSourceIdentitySchema.fields,
      createdPlacement: Schema.optional(
        ObsSourceCreatedSchema.fields.createdPlacement,
      ),
    }),
  ),
  "/api/obs/library": execution(Empty, SourceLibrarySchema),
  "/api/obs/library-create": execution(
    Schema.Struct({
      inputKind: text,
      inputName: text,
      sceneUuids: Schema.Array(text).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(128),
      ),
    }),
    ObsSourceIdentitySchema,
  ),
  "/api/obs/scene-create": execution(
    Schema.Struct({ name: ProductionName }),
    Ok,
  ),
  "/api/obs/scene-rename": execution(
    Schema.Struct({
      sceneUuid: text,
      expectedName: text,
      name: ProductionName,
    }),
    Ok,
  ),
  "/api/obs/scene-remove": execution(
    Schema.Struct({ sceneUuid: text, expectedName: text }),
    Ok,
  ),
  "/api/obs/source-remove": execution(
    Schema.Struct({ inputUuid: text, expectedName: text }),
    Ok,
  ),
  "/api/obs/source-geometry": execution(SourcePlacement, SourceGeometrySchema),
  "/api/obs/source-resize": execution(
    Schema.Struct({
      ...SourcePlacement.fields,
      rect: SourceGeometrySchema.fields.rect,
      revision: SourceGeometrySchema.fields.revision,
    }),
    SourceGeometrySchema,
  ),
  "/api/obs/source-frame": execution(
    Schema.Struct({
      ...SourcePlacement.fields,
      mode: Schema.Literals([
        "fit",
        "fill",
        "reset",
        "front",
        "back",
        "top-left",
        "top-right",
        "bottom-left",
        "bottom-right",
      ]),
    }),
    Ok,
  ),
  "/api/obs/source-unplace": execution(SourcePlacement, Ok),
  "/api/obs/source-rename": execution(
    Schema.Struct({
      inputUuid: text,
      name: ProductionName,
      expectedName: text,
    }),
    Ok,
  ),
  "/api/obs/source-filters": execution(
    Schema.Struct({ inputUuid: text }),
    SourceFiltersSchema,
  ),
  "/api/obs/filter-command": execution(FilterCommandSchema, Ok),
  "/api/obs/audio-update": execution(
    Schema.Struct({
      inputUuid: text,
      expected: AudioValuesSchema,
      patch: AudioPatchSchema,
    }),
    Ok,
  ),
  "/api/obs/audio-output": execution(Empty, AudioOutputSchema),
  "/api/obs/audio-output-save": execution(
    Schema.Struct({
      expected: AudioOutputSchema,
      vodEnabled: boolean,
    }),
    Ok,
  ),
  "/api/obs/audio-levels": execution(
    Empty,
    Schema.Array(Schema.Struct({ inputUuid: text, peak: number })),
  ),
  "/api/obs/segments": execution(Empty, SegmentStateSchema),
  "/api/obs/segments-save": execution(SegmentSaveSchema, SegmentStateSchema),
  "/api/obs/segment-preview": execution(
    SegmentRunSchema,
    Schema.Struct({ changes: list(text) }),
  ),
  "/api/obs/segment-run": execution(SegmentRunSchema, SegmentStateSchema),
  "/api/obs/segment-return": execution(
    Schema.Struct({ id: text, collection: text }),
    SegmentStateSchema,
  ),
  "/api/obs/source-press": execution(
    Schema.Struct({ inputUuid: text, propertyName: text }),
    Ok,
  ),
  "/api/obs/source-access": execution(
    Schema.Struct({ kind: optional(CaptureDeviceSchema) }),
    CaptureAccessSchema,
  ),
  "/api/obs/source-catalog": execution(Empty, ObsSourceCatalogSchema),
  "/api/obs/source-create": execution(
    ObsSourceCreateSchema,
    ObsSourceCreatedSchema,
  ),
  "/api/obs/source-configuration": execution(
    Schema.Struct({ inputUuid: text }),
    ObsSourceConfigurationSchema,
  ),
  "/api/obs/source-configure": execution(
    Schema.Struct({ inputUuid: text, settings: ObsInputSettingsSchema }),
    ObsSourceIdentitySchema,
  ),
  "/api/obs/source-preview": execution(
    Schema.Struct({ inputUuid: text }),
    Schema.Struct({ image: text, width: number, height: number }),
  ),
  "/api/obs/refresh": execution(EngineControl, Ok),
  "/api/obs/media": execution(
    identifiedUnion([
      AutomationObsOperationSchemas["record-pause"],
      AutomationObsOperationSchemas.replay,
    ]),
    Ok,
  ),
  "/api/obs/overlay-references": execution(
    Schema.Struct({ overlayId: text }),
    Schema.Struct({ sources: list(text) }),
  ),
  "/api/obs/remove-placement": execution(
    Schema.Struct({
      connectionToken: ObsConnectionToken,
      overlayId: text,
      inputName: text,
      sceneName: text,
      containerName: text,
      sceneItemId: number,
      expectedCurrent: boolean,
    }),
    Ok,
  ),
  "/api/obs/detach": execution(
    Schema.Struct({
      connectionToken: ObsConnectionToken,
      overlayId: text,
      inputName: text,
      unusedOnly: optional(boolean),
    }),
    Ok,
  ),
  "/api/obs/request-secret/save": execution(
    Schema.Struct({
      name: ObsRequestSecretNameSchema,
      value: Schema.String.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(1024),
      ),
    }),
    Ok,
  ),
  "/api/obs/request-secret/remove": execution(
    Schema.Struct({ name: ObsRequestSecretNameSchema }),
    Ok,
  ),
  "/api/obs/install": execution(
    Schema.Struct({
      overlayId: text,
      sceneName: optional(text),
      createScene: optional(boolean),
    }),
    Schema.Struct({ inputName: text, sceneName: text, reused: boolean }),
  ),
  "/api/remote/config": execution(
    Schema.Struct({
      enabled: optional(boolean),
      testEntitlement: optional(boolean),
    }),
    Ok,
  ),
  "/api/remote/pair": execution(
    Empty,
    Schema.Struct({ code: text, expires: number, url: text }),
  ),
  "/api/remote/revoke": execution(Id, Ok),
  "/api/settings": execution(Schema.Struct({ hostName: text }), Ok),
  "/api/accounts/twitch-bot/status": accounts(Empty, TwitchBotStatusSchema),
  "/api/accounts/youtube-bot/status": accounts(Empty, YoutubeBotStatusSchema),
  "/api/accounts/kick-bot/status": accounts(Empty, KickBotStatusSchema),
  "/api/accounts/connect": accounts(
    AccountAuthTargetSchema,
    Schema.Struct({ url: text, userCode: optional(text), expiresAt: number }),
  ),
  "/api/accounts/cancel": accounts(AccountAuthTargetSchema, Ok),
  "/api/accounts/disconnect": accounts(
    Schema.Struct({
      ...AccountAuthTargetSchema.fields,
      accountId: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
    }),
    Ok,
  ),
  "/api/accounts/twitch/moderator-restorations": accounts(
    Schema.Struct({}),
    TwitchModeratorRestorationHistorySchema,
  ),
  "/api/accounts/twitch/moderator-restorations/recover": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      recovery: TwitchModeratorRestorationRecoverySchema,
    }),
    TwitchModeratorRestorationReceiptSchema,
  ),
  "/api/accounts/twitch/users/status": accounts(
    Empty,
    TwitchKnownUsersStatusSchema,
  ),
  "/api/accounts/twitch/pyramids/status": accounts(
    Empty,
    TwitchPyramidStatusSchema,
  ),
  "/api/accounts/twitch/pyramids/configure": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      configure: TwitchPyramidConfigureSchema,
    }),
    TwitchPyramidStateSchema,
  ),
  "/api/accounts/twitch/sub-counter/status": accounts(
    Empty,
    TwitchSubCounterStatusSchema,
  ),
  "/api/accounts/twitch/subscriptions/diagnostics": accounts(
    Empty,
    TwitchSubscriptionInventorySchema,
  ),
  "/api/accounts/twitch/notification-metadata/status": accounts(
    Empty,
    TwitchIrcMetadataStatusSchema,
  ),
  "/api/accounts/twitch/sub-counter/configure": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      configure: TwitchSubCounterConfigureSchema,
    }),
    TwitchSubCounterStateSchema,
  ),
  "/api/accounts/twitch/users/forget": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      forget: TwitchKnownUsersForgetSchema,
    }),
    Schema.Struct({ forgotten: Schema.Literal(true) }),
  ),
  "/api/accounts/kick/users/status": accounts(
    Empty,
    KickKnownUsersStatusSchema,
  ),
  "/api/accounts/kick/users/forget": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      forget: KickKnownUsersForgetSchema,
    }),
    Schema.Struct({ forgotten: Schema.Literal(true) }),
  ),
  "/api/accounts/youtube/users/status": accounts(
    Empty,
    YoutubeKnownUsersStatusSchema,
  ),
  "/api/accounts/youtube/subscribers/status": accounts(
    Empty,
    YoutubeSubscriberObserverStatusSchema,
  ),
  "/api/accounts/youtube/users/forget": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      forget: YoutubeKnownUsersForgetSchema,
    }),
    Schema.Struct({ forgotten: Schema.Literal(true) }),
  ),
  "/api/audience/dashboard": audience(
    AudiencePageSchema,
    AudienceDashboardSchema,
  ),
  "/api/audience/viewer": audience(
    AudienceViewerSchema,
    AudienceViewerDetailSchema,
  ),
  "/api/audience/wallet": audience(OwnerWalletSchema, OwnerBalanceSchema),
  "/api/audience/manage": audience(AudienceCommandSchema, Empty),
  "/api/user-groups/list": groups(Empty, LocalUserGroupListSchema),
  "/api/user-groups/save": groups(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      save: LocalUserGroupSaveSchema,
    }),
    Schema.Struct({ group: LocalUserGroupSchema }),
  ),
  "/api/user-groups/delete": groups(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      delete: LocalUserGroupDeleteSchema,
    }),
    Schema.Struct({ deleted: Schema.Literal(true) }),
  ),
  "/api/accounts/twitch/hype-train-observations/status": accounts(
    Empty,
    TwitchHypeTrainObservationStatusSchema,
  ),
  "/api/accounts/twitch/hype-train-observations/reset": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      reset: TwitchHypeTrainObservationResetSchema,
    }),
    Schema.Struct({
      reset: Schema.Literal(true),
      generation: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
    }),
  ),
  "/api/accounts/twitch/power-ups": accounts(
    Schema.Struct({
      accountId: text.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
      manageableOnly: Schema.Boolean,
    }),
    TwitchPowerUpChoicesSchema,
  ),
  "/api/accounts/reward-counters/list": accounts(
    Schema.Struct({ provider: RewardCounterProviderSchema }),
    RewardCounterListSchema,
  ),
  "/api/accounts/reward-counters/save": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      save: RewardCounterSaveSchema,
    }),
    Schema.Struct({ counter: RewardCounterSchema }),
  ),
  "/api/accounts/reward-counters/forget": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      forget: RewardCounterForgetSchema,
    }),
    Schema.Struct({ forgotten: Schema.Literal(true) }),
  ),
  "/api/accounts/reward-groups/list": accounts(
    Schema.Struct({ provider: RewardCounterProviderSchema }),
    RewardGroupListSchema,
  ),
  "/api/accounts/reward-groups/get": accounts(
    RewardGroupGetSchema,
    RewardGroupSchema,
  ),
  "/api/accounts/reward-groups/save": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      save: RewardGroupSaveSchema,
    }),
    RewardGroupSchema,
  ),
  "/api/accounts/reward-groups/forget": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      ...RewardGroupForgetSchema.fields,
    }),
    Schema.Struct({ forgotten: Schema.Literal(true) }),
  ),
  "/api/accounts/twitch/reward-baselines/list": accounts(
    Schema.Struct({}),
    TwitchRewardBaselineListSchema,
  ),
  "/api/accounts/twitch/reward-baselines/get": accounts(
    TwitchRewardBaselineGetSchema,
    TwitchRewardBaselineSchema,
  ),
  "/api/accounts/twitch/reward-baselines/capture": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      capture: TwitchRewardBaselineCaptureSchema,
    }),
    TwitchRewardBaselineSchema,
  ),
  "/api/accounts/twitch/reward-baselines/forget": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      ...TwitchRewardBaselineForgetSchema.fields,
    }),
    Schema.Struct({ forgotten: Schema.Literal(true) }),
  ),
  "/api/accounts/twitch/reward-cooldown": accounts(
    TwitchRewardCooldownRequestSchema,
    TwitchRewardCooldownReadSchema,
  ),
  "/api/accounts/audience": accounts(
    AudienceQuerySchema,
    AudienceCatalogSchema,
  ),
  "/api/accounts/audience/control": accounts(
    Schema.Struct({
      id: text.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
      issuedAt: number,
      operation: AutomationPlatformOperationSchema,
    }),
    AutomationRuntimeFieldsSchema,
  ),
  "/api/accounts/live": accounts(LiveCommandSchema, LiveResultSchema),
  "/api/accounts/live/categories": accounts(
    Schema.Struct({
      provider: ProviderSchema,
      query: text.check(Schema.isMaxLength(100)),
      region: text.check(Schema.isPattern(/^[A-Z]{2}$/)),
    }),
    Schema.Struct({ categories: list(StreamCategorySchema) }),
  ),
  "/api/accounts/live/settings": accounts(Provider, StreamSettingsSchema),
  "/api/accounts/live/status": accounts(
    Provider,
    Schema.Struct({
      modes: Schema.NullOr(
        Schema.Struct({
          slow: boolean,
          followers: boolean,
          subscribers: boolean,
          emotes: boolean,
        }),
      ),
    }),
  ),
  "/api/live/preview": execution(
    EngineControl,
    Schema.Struct({ image: text, scene: text }),
  ),
  "/api/live/widget": execution(WidgetCommandSchema, Ok),
  "/api/live/alerts": execution(
    Schema.Union([
      Schema.Struct({ action: Schema.Literal("pause"), paused: boolean }),
      Schema.Struct({ action: Schema.Literal("clear") }),
      Schema.Struct({ action: Schema.Literal("replay"), id: text }),
      Schema.Struct({
        action: Schema.Literal("test"),
        platform: optional(SourceKind),
        type: optional(AlertSchema.fields.event),
        tier: optional(Schema.Literals([1, 2, 3])),
        overlayId: optional(text),
        layerId: optional(text),
        sourceId: optional(text),
        eventType: optional(text),
        fields: optional(Schema.Record(text, MetricValueSchema)),
      }),
    ]),
    Ok,
  ),
  "/api/metrics/source": execution(
    Schema.Struct({
      source: SourceConfigSchema,
      credentials: optional(
        Schema.Struct({ accessToken: text, clientId: optional(text) }),
      ),
    }),
    SourceConfigSchema,
  ),
  "/api/metrics/source/remove": execution(Id, Ok),
  "/api/metrics/ingest": execution(
    MetricBatch,
    Schema.Struct({ duplicate: boolean }),
  ),
  "/api/metrics/event": execution(
    Schema.Struct({
      id: text,
      sourceId: text,
      type: text,
      observedAt: number,
      payload: Schema.Unknown,
      test: optional(boolean),
    }),
    Schema.Struct({ duplicate: boolean, test: optional(boolean) }),
  ),
  "/api/variables/save": execution(
    Schema.Struct({ variables: list(VariableSchema) }),
    Ok,
  ),
} as const;
export type ApiPath = keyof typeof api;
export type ApiOwner = (typeof api)[ApiPath]["owner"];
export type ApiPathsFor<Owner extends ApiOwner> = {
  [P in ApiPath]: (typeof api)[P]["owner"] extends Owner ? P : never;
}[ApiPath];
export type ApiInput<P extends ApiPath> = Schema.Schema.Type<
  (typeof api)[P]["input"]
>;
export type ApiOutput<P extends ApiPath> = Schema.Schema.Type<
  (typeof api)[P]["output"]
>;
export type ApiRequest = <P extends ApiPath>(
  path: P,
  body: ApiInput<P>,
  options?: { signal?: AbortSignal },
) => Promise<ApiOutput<P>>;
export type ApiAction = <P extends ApiPath>(
  label: string,
  path: P,
  body: ApiInput<P>,
) => Promise<ApiOutput<P> | undefined>;
export const isApiPath = (path: string): path is ApiPath =>
  Object.hasOwn(api, path);
export function decodeInput<P extends ApiPath>(
  path: P,
  input: unknown,
): ApiInput<P> {
  try {
    return Schema.decodeUnknownSync(
      api[path].input as Schema.ConstraintDecoder<unknown, never>,
      path === "/api/multistream/command" ||
        path.startsWith("/api/obs/connections") ||
        path === "/api/obs/source-access" ||
        path === "/api/obs/audio-output-save" ||
        path === "/api/obs/media" ||
        path === "/api/automations/catalog" ||
        path === "/api/automation-drafts/save" ||
        path === "/api/automation-drafts/import" ||
        path === "/api/automation-drafts/deploy" ||
        path === "/api/automations/deploy"
        ? { onExcessProperty: "error" }
        : undefined,
    )(input) as ApiInput<P>;
  } catch (error) {
    // Schema diagnostics may contain rejected values. Never echo credentials.
    if (path.startsWith("/api/obs/connections"))
      throw new Error("Check the OBS Studio connection details.");
    if (
      path === "/api/obs/request-secret/save" ||
      path === "/api/obs/request-secret/remove"
    )
      throw new Error("Enter valid production request secret details.");
    if (path === "/api/obs/source-configure")
      throw new Error("Check the selected source and its settings.");
    if (path === "/api/obs/reconnect" || path === "/api/obs/refresh")
      throw new Error("Engine control does not accept connection settings.");
    if (path === "/api/multistream/save")
      throw new Error(
        "Choose a connected account, or enter a valid name, RTMP/RTMPS server URL, and key for a custom destination.",
      );
    if (path === "/api/multistream/configure-output")
      throw new Error(
        "Check the video size, bitrate, replay duration and recording folder.",
      );
    throw error;
  }
}
export function decodeOutput<P extends ApiPath>(
  path: P,
  output: unknown,
): ApiOutput<P> {
  return Schema.decodeUnknownSync(
    api[path].output as Schema.ConstraintDecoder<unknown, never>,
  )(output) as ApiOutput<P>;
}

/** Normalized provider intake uses the same external event contract as HTTP. */
export type PlatformEvent = ApiInput<"/api/metrics/event">;

export const PluginRelayDeliveryFrameSchema = Schema.Struct({
  type: Schema.Literal("plugin-event"),
  endpointId: text.check(Schema.isMinLength(1), Schema.isMaxLength(40)),
  revision: Schema.Int.check(Schema.isGreaterThan(0)),
  event: api["/api/metrics/event"].input,
});
export type PluginRelayDeliveryFrame =
  typeof PluginRelayDeliveryFrameSchema.Type;
