import * as Schema from "effect/Schema";
export const studioApps = {
  vtube: "VTube Studio",
  meld: "Meld Studio",
  voicemod: "Voicemod",
  speakerbot: "Speaker.bot",
} as const;
export type StudioApp = keyof typeof studioApps;
export const studioAppIds = Object.keys(studioApps) as StudioApp[];
export function isStudioApp(value: string): value is StudioApp {
  return Object.hasOwn(studioApps, value);
}
export function needsAccessKey(value: string) {
  return !isStudioApp(value) || value === "voicemod";
}
export const IntegrationProviderSchema = Schema.Literals([
  ...studioAppIds,
  "streamlabs-desktop",
  "joysticktv",
  "streamelements",
  "streamlabs",
  "discord",
]);
export const IntegrationConnectionIdSchema = Schema.String.check(
  Schema.isPattern(
    /^(?:vtube|meld|speakerbot|voicemod|streamlabs-desktop|joysticktv|streamelements|streamlabs|discord(?::[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?)$/,
  ),
);
export const IntegrationNameSchema = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(80),
  Schema.isPattern(/\S/),
);
export const maxDiscordConnections = 32;
export function integrationProviderForId(
  id: string,
): IntegrationProvider | undefined {
  if (isStudioApp(id)) return id;
  if (id === "streamlabs-desktop" || id === "joysticktv") return id;
  if (id === "streamelements" || id === "streamlabs") return id;
  if (Schema.is(IntegrationConnectionIdSchema)(id)) return "discord";
  return undefined;
}
export const IntegrationRemovalSchema = Schema.Struct({
  id: IntegrationConnectionIdSchema,
  expectedRevision: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(1),
  ),
});
export const IntegrationConfigurationSchema = Schema.Struct({
  restoreMissingEventDefinitions: Schema.optional(Schema.Boolean),
  restoreMissingEventFields: Schema.optional(Schema.Boolean),
  id: IntegrationConnectionIdSchema,
  provider: IntegrationProviderSchema,
  accountId: Schema.String.check(Schema.isMaxLength(120)),
  name: Schema.optional(IntegrationNameSchema),
  enabled: Schema.Boolean,
  expectedRevision: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(0),
  ),
  joystickClientId: Schema.optional(
    Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(200),
      Schema.isPattern(/^\S+$/),
    ),
  ),
  token: Schema.optional(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(8192)),
  ),
});
export const IntegrationConnectionSchema = Schema.Struct({
  id: IntegrationConnectionIdSchema,
  provider: IntegrationProviderSchema,
  accountId: Schema.String,
  name: Schema.String,
  enabled: Schema.Boolean,
  revision: Schema.Number,
  hasToken: Schema.Boolean,
  automaticRenewal: Schema.optional(Schema.Boolean),
  status: Schema.Literals([
    "disabled",
    "connecting",
    "connected",
    "degraded",
    "auth-required",
  ]),
  error: Schema.NullOr(Schema.String),
});
export type IntegrationProvider = Schema.Schema.Type<
  typeof IntegrationProviderSchema
>;
export type IntegrationConfiguration = Schema.Schema.Type<
  typeof IntegrationConfigurationSchema
>;
export type IntegrationConnection = Schema.Schema.Type<
  typeof IntegrationConnectionSchema
>;

export type IntegrationRemoval = Schema.Schema.Type<
  typeof IntegrationRemovalSchema
>;
