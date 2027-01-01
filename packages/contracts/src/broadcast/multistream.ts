import * as Schema from "effect/Schema";
import { CommandIdentity } from "../automation/commands";
import type { AccountConnection, AccountProvider, ObsState } from "../index";

const boundedText = (maximum: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maximum));
export const YoutubeBroadcastTargetSchema = Schema.Struct({
  accountId: boundedText(2048),
  broadcastId: boundedText(2048),
});
export type YoutubeBroadcastTarget = Schema.Schema.Type<
  typeof YoutubeBroadcastTargetSchema
>;
export const DestinationId = boundedText(80).check(
  Schema.isPattern(/^[a-zA-Z0-9_-]+$/),
);
export const BroadcastFeedSchema = Schema.Literals([
  "program",
  "vertical",
  "portrait",
]);
export const DestinationFormatSchema = Schema.Literals([
  "program",
  "vertical",
  "portrait",
  "dual",
]);
export const formatLabels = {
  program: "Landscape",
  vertical: "Portrait crop",
  portrait: "Portrait · Canvas",
  dual: "Landscape + portrait",
} as const;
const positive = Schema.Number.check(Schema.isGreaterThanOrEqualTo(0));
export const ObsFeedSchema = Schema.Literals(["program", "portrait"]);
export type ObsFeed = Schema.Schema.Type<typeof ObsFeedSchema>;
export const FeedProfileSchema = Schema.Struct({
  feed: ObsFeedSchema,
  maxWidth: positive,
  maxHeight: positive,
  maxFps: positive,
  bitrate: positive,
});
export type FeedProfile = Schema.Schema.Type<typeof FeedProfileSchema>;
const configRevision = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const outputBitrateLimits = { min: 1000, max: 6000 } as const;
export const replaySecondsLimits = { min: 5, max: 300 } as const;
const boundedInt = ({ min, max }: { min: number; max: number }) =>
  Schema.Int.check(Schema.isBetween({ minimum: min, maximum: max }));
const outputSize = Schema.Literals(["720p", "1080p"]);
const outputFps = Schema.Literals([30, 60]);
const outputBitrate = boundedInt(outputBitrateLimits);
const deviceId = boundedText(4096);
export const OutputSettingsInputSchema = Schema.Struct({
  revision: configRevision,
  size: outputSize,
  fps: outputFps,
  bitrate: outputBitrate,
  recordingPath: boundedText(4096).check(
    Schema.makeFilter((path) => !path.includes("\0") && !/[\r\n]/.test(path)),
  ),
  recordingFormat: Schema.Literals(["hybrid_mp4", "mkv"]),
  enhanced: Schema.Boolean,
  replaySeconds: boundedInt(replaySecondsLimits),
  monitoringDeviceId: deviceId,
});
export const OutputSettingsSchema = Schema.Struct({
  ...OutputSettingsInputSchema.fields,
  monitoringDevices: Schema.Array(
    Schema.Struct({ id: deviceId, name: boundedText(4096) }),
  ).check(Schema.isMaxLength(256)),
});
export type OutputSettings = Schema.Schema.Type<typeof OutputSettingsSchema>;
export type OutputSettingsInput = Schema.Schema.Type<
  typeof OutputSettingsInputSchema
>;
export const BroadcastSetupSchema = Schema.Struct({
  available: Schema.Boolean,
  profileKnown: Schema.Boolean,
  enhanced: Schema.Boolean,
  mainLandscape: Schema.Boolean,
  audio: Schema.Struct({ channels: positive, sampleRate: positive }),
  portrait: Schema.Boolean,
  size: Schema.NullOr(outputSize),
  fps: Schema.NullOr(outputFps),
  bitrate: Schema.NullOr(outputBitrate),
  primary: Schema.Struct({
    state: Schema.Literals(["idle", "connecting", "sending", "reconnecting"]),
    bytes: positive,
  }),
  tracks: Schema.Array(
    Schema.Struct({ width: positive, height: positive, codec: Schema.String }),
  ),
  outputs: Schema.Array(
    Schema.Struct({
      ...FeedProfileSchema.fields,
      width: positive,
      height: positive,
      fps: positive,
      bytes: positive,
      active: Schema.Boolean,
      encoder: Schema.Literals(["hardware", "software"]),
    }),
  ),
  message: Schema.String,
});
export type BroadcastSetup = Schema.Schema.Type<typeof BroadcastSetupSchema>;
export function portraitSetupProblem(
  setup: BroadcastSetup,
  twitch = false,
): string | null {
  if (!setup.available)
    return (
      setup.message ||
      "The production engine is unavailable. Check broadcast setup."
    );
  if (!setup.mainLandscape)
    return "Choose a landscape video size in Output settings.";
  if (!setup.portrait)
    return "The portrait canvas is unavailable. Check video settings and try again.";
  if (twitch && !setup.enhanced)
    return "Enable Enhanced Broadcasting in Output settings for paired Twitch video.";
  return null;
}
export const YoutubeStudioCatalogSchema = Schema.Struct({
  accountId: Schema.String,
  broadcasts: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      streamId: Schema.String,
      privacy: Schema.Literals(["public", "unlisted", "private"]),
      madeForKids: Schema.Boolean,
      autoStart: Schema.Boolean,
      autoStop: Schema.Boolean,
    }),
  ),
  streams: Schema.Array(
    Schema.Struct({ id: Schema.String, title: Schema.String }),
  ),
  truncated: Schema.Boolean,
});
export type YoutubeStudioCatalog = Schema.Schema.Type<
  typeof YoutubeStudioCatalogSchema
>;
export const maxCustomDestinations = 8;
export const maxSavedDestinations = maxCustomDestinations + 3;
export const StreamServerSchema = boundedText(1000).check(
  Schema.makeFilter(
    (value) => {
      try {
        const url = new URL(value);
        return (
          ["rtmp:", "rtmps:"].includes(url.protocol) &&
          !!url.hostname &&
          !url.username &&
          !url.password &&
          !url.hash &&
          !url.search
        );
      } catch {
        return false;
      }
    },
    {
      message:
        "Use an RTMP or RTMPS server URL. Enter the stream key separately.",
    },
  ),
);
export const StreamKeySchema = boundedText(2048).check(
  Schema.makeFilter(
    (value) =>
      !/\s/.test(value) &&
      value.split("").every((character) => character.charCodeAt(0) >= 32),
  ),
);
const destinationFields = {
  id: DestinationId,
  name: boundedText(80),
  feed: DestinationFormatSchema,
  enabled: Schema.Boolean,
};
export const YoutubeBroadcastSettingsSchema = Schema.Struct({
  title: boundedText(100).check(Schema.makeFilter((value) => !!value.trim())),
  privacy: Schema.Literals(["public", "unlisted", "private"]),
  madeForKids: Schema.Boolean,
  studio: Schema.optional(
    Schema.Struct({
      broadcastId: boundedText(128),
      portraitStreamId: boundedText(128),
      paired: Schema.Literal(true),
    }),
  ),
});
export const AccountDestinationSchema = Schema.Struct({
  ...destinationFields,
  kind: Schema.Literal("account"),
  provider: Schema.Literals(["twitch", "youtube", "kick"]),
  accountId: boundedText(128),
  youtube: Schema.NullOr(YoutubeBroadcastSettingsSchema),
});
const manualFields = {
  ...destinationFields,
  kind: Schema.Literal("manual"),
  provider: Schema.Literal("custom"),
  server: StreamServerSchema,
};
export const ManualDestinationSchema = Schema.Struct({
  ...manualFields,
  credentialId: Schema.NullOr(DestinationId),
});
export const DestinationSchema = Schema.Union([
  ManualDestinationSchema,
  AccountDestinationSchema,
]);
export const DestinationInputSchema = Schema.Union([
  Schema.Struct({
    ...manualFields,
    streamKey: Schema.optional(StreamKeySchema),
  }),
  AccountDestinationSchema,
]);
export type AccountDestination = Schema.Schema.Type<
  typeof AccountDestinationSchema
>;
export type ManualDestination = Schema.Schema.Type<
  typeof ManualDestinationSchema
>;
export const broadcastScopes: Record<AccountProvider, string> = {
  twitch: "channel:read:stream_key",
  kick: "streamkey:read",
  youtube: "https://www.googleapis.com/auth/youtube.force-ssl",
};
export function canBroadcast(account: AccountConnection) {
  return (
    account.status === "connected" &&
    !!account.accountId &&
    (account.scopes.includes(broadcastScopes[account.provider]) ||
      (account.provider === "youtube" &&
        account.scopes.includes("https://www.googleapis.com/auth/youtube")))
  );
}
export function destinationReadiness(
  destination: Destination,
  accounts: readonly AccountConnection[],
) {
  if (destination.kind === "manual")
    return destination.credentialId ? null : "Add stream key";
  const account = accounts.find(
    (item) =>
      item.provider === destination.provider &&
      item.accountId === destination.accountId,
  );
  if (!account || account.status !== "connected") return "Connect account";
  if (!canBroadcast(account)) return "Update permissions";
  if (
    destination.provider === "youtube" &&
    destination.feed === "dual" &&
    !destination.youtube?.studio
  )
    return "Pair YouTube streams";
  if (destination.provider === "youtube" && !destination.youtube)
    return "Set up broadcast";
  return null;
}
const attemptId = boundedText(80);
const BroadcastOutputReviewSchema = Schema.Union([
  Schema.Struct({ state: Schema.Literal("idle") }),
  Schema.Struct({ state: Schema.Literal("unavailable") }),
  Schema.Struct({
    state: Schema.Literal("active"),
    sessionId: Schema.NullOr(boundedText(200)),
  }),
]);
export type BroadcastOutputReview = Schema.Schema.Type<
  typeof BroadcastOutputReviewSchema
>;
export const MultistreamCommandSchema = Schema.Union([
  Schema.Struct({
    ...CommandIdentity,
    action: Schema.Literal("start"),
    review: Schema.Struct({
      attemptId,
      revision: configRevision,
    }),
  }),
  Schema.Struct({
    ...CommandIdentity,
    action: Schema.Literal("stop"),
    review: Schema.optional(
      Schema.Struct({
        attemptId,
        state: Schema.Literals(["active", "failed"]),
        output: BroadcastOutputReviewSchema,
      }),
    ),
  }),
  Schema.Struct({
    ...CommandIdentity,
    action: Schema.Literal("destination"),
    review: Schema.Struct({
      attemptId,
      activationId: Schema.NullOr(attemptId),
      revision: configRevision,
    }),
    destinationId: DestinationId,
    active: Schema.Boolean,
  }),
]);
const fraction = Schema.Number.check(
  Schema.isBetween({ minimum: 0, maximum: 1 }),
);
export const LayoutRectSchema = Schema.Struct({
  x: fraction,
  y: fraction,
  width: fraction.check(Schema.isGreaterThanOrEqualTo(0.02)),
  height: fraction.check(Schema.isGreaterThanOrEqualTo(0.02)),
}).check(
  Schema.makeFilter(
    (rect) =>
      rect.x + rect.width <= 1.000001 && rect.y + rect.height <= 1.000001,
    { message: "Keep the region inside the canvas" },
  ),
);
export const VerticalRegionSchema = Schema.Struct({
  id: DestinationId,
  name: boundedText(60),
  source: LayoutRectSchema,
  target: LayoutRectSchema,
  fit: Schema.Literals(["cover", "contain"]),
});
export const VerticalLayoutSchema = Schema.Struct({
  size: Schema.Literals(["360p", "720p", "1080p"]),
  fps: Schema.Literals([30, 60]),
  bitrate: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1000, maximum: 12000 }),
  ),
  background: Schema.String.check(Schema.isPattern(/^#[a-fA-F0-9]{6}$/)),
  regions: Schema.mutable(Schema.Array(VerticalRegionSchema)).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(4),
    Schema.makeFilter(
      (regions) =>
        new Set(regions.map((region) => region.id)).size === regions.length,
    ),
  ),
});
export type VerticalLayout = Schema.Schema.Type<typeof VerticalLayoutSchema>;
export const verticalSizes = {
  "360p": { width: 360, height: 640 },
  "720p": { width: 720, height: 1280 },
  "1080p": { width: 1080, height: 1920 },
} as const satisfies Record<
  VerticalLayout["size"],
  { width: number; height: number }
>;
export type LayoutRect = Schema.Schema.Type<typeof LayoutRectSchema>;
export const defaultVerticalLayout = (): VerticalLayout => ({
  size: "720p",
  fps: 30,
  bitrate: 4500,
  background: "#000000",
  regions: [
    {
      id: "main",
      name: "Program",
      source: { x: 0, y: 0, width: 1, height: 1 },
      target: { x: 0, y: 0, width: 1, height: 1 },
      fit: "cover",
    },
  ],
});
export const MultistreamConfigSchema = Schema.Struct({
  vertical: VerticalLayoutSchema,
  revision: configRevision,
  destinations: Schema.mutable(Schema.Array(DestinationSchema)).check(
    Schema.isMaxLength(maxSavedDestinations),
    Schema.makeFilter(
      (items) => new Set(items.map((item) => item.id)).size === items.length,
      { message: "Destination IDs must be unique" },
    ),
  ),
});
export const DestinationStatusSchema = Schema.Union([
  Schema.Struct({ state: Schema.Literal("idle") }),
  Schema.Struct({ state: Schema.Literal("connecting") }),
  Schema.Struct({ state: Schema.Literal("sending"), bytesSent: Schema.Number }),
  Schema.Struct({
    state: Schema.Literal("reconnecting"),
    message: Schema.String,
  }),
  Schema.Struct({ state: Schema.Literal("failed"), message: Schema.String }),
]);
export const MultistreamStateSchema = Schema.Struct({
  config: MultistreamConfigSchema,
  attemptId,
  activationIds: Schema.Record(DestinationId, attemptId),
  session: Schema.Union([
    Schema.Struct({ state: Schema.Literal("idle") }),
    Schema.Struct({ state: Schema.Literal("observed") }),
    Schema.Struct({ state: Schema.Literal("starting") }),
    Schema.Struct({
      state: Schema.Literal("active"),
      durationMs: positive,
    }),
    Schema.Struct({ state: Schema.Literal("stopping") }),
    Schema.Struct({ state: Schema.Literal("failed"), message: Schema.String }),
  ]),
  destinations: Schema.Record(DestinationId, DestinationStatusSchema),
  nativeDestinationId: Schema.NullOr(DestinationId),
  feeds: BroadcastSetupSchema.fields.outputs,
});
export type BroadcastFeed = Schema.Schema.Type<typeof BroadcastFeedSchema>;
export type Destination = Schema.Schema.Type<typeof DestinationSchema>;
export type MultistreamConfig = Schema.Schema.Type<
  typeof MultistreamConfigSchema
>;
export type MultistreamState = Schema.Schema.Type<
  typeof MultistreamStateSchema
>;
export type DestinationStatus = Schema.Schema.Type<
  typeof DestinationStatusSchema
>;
export const emptyMultistreamConfig = (): MultistreamConfig => ({
  vertical: defaultVerticalLayout(),
  revision: 0,
  destinations: [],
});
export const destinationPresets = {
  twitch: {
    name: "Twitch",
    server: "rtmps://ingest.global-contribute.live-video.net/app",
  },
  youtube: { name: "YouTube", server: "rtmps://a.rtmps.youtube.com/live2" },
  kick: { name: "Kick", server: "" },
  custom: { name: "Custom RTMP", server: "" },
} as const;

/** The worker refreshes the engine under its command lock before committing retirement. */
export function broadcastRetirementBlockedReason(
  obs: Pick<
    ObsState,
    "streaming" | "recording" | "replayActive" | "connected" | "error"
  >,
  busy: boolean,
  hasEngine = true,
) {
  if (obs.recording) return "Stop the recording before shutting down Live.";
  if (obs.replayActive)
    return "Stop the replay buffer before shutting down Live.";
  if (busy || obs.streaming) return "End broadcasts before shutting down Live.";
  if (hasEngine && (!obs.connected || obs.error))
    return "Restore the production engine connection before shutting down Live.";
  return null;
}
