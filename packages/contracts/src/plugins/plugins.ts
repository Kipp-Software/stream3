import { PluginAssetSchema, PluginRemoteMediaSchema } from "./assets";
import {
  CommunityPollAuthSchema,
  CommunityPropertySchema,
  CommunityScalarSettingSchema,
  CommunitySettingKeySchema,
  CommunitySettingsSchema,
  CommunitySettingValuesSchema,
  communitySettingDefaults,
  validateCommunitySettings,
} from "../community/settings";
import * as Schema from "effect/Schema";
import {
  CustomEventDefinitionSchema,
  validateCustomEvents,
} from "../media/custom-alerts";
import { AutomationFieldsSchema } from "../automation/automation-fields";
import {
  PluginLibrarySchema,
  PluginLibraryValuesSchema,
  checkPluginLibrary,
  preservePluginLibrary,
} from "./library";

export const pluginLimits = {
  manifestBytes: 2 * 1024 * 1024,
  dataBytes: 262_144,
  dataNodes: 4096,
  dataDepth: 12,
  sources: 32,
  components: 64,
  templateLength: 4096,
  htmlLength: 32_768,
  outputLength: 16_384,
} as const;
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const id = text(80).check(
  Schema.isPattern(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u),
);
const forbiddenKeys = new Set(["__proto__", "prototype", "constructor"]);
const isPropertyKey = Schema.is(CommunitySettingKeySchema);
// Settings keys are flat and may themselves contain dots. Feed paths are nested.
const templatePath = (path: string) =>
  path.startsWith("properties.")
    ? ["properties", path.slice("properties.".length)]
    : path.split(".");
const validPath = (path: string) =>
  path.startsWith("properties.")
    ? isPropertyKey(templatePath(path)[1])
    : path.length <= 256 &&
      path.split(".").length <= 12 &&
      path
        .split(".")
        .every(
          (part) =>
            /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(part) && !forbiddenKeys.has(part),
        );
export function validPluginTemplate(template: string): boolean {
  if (!template.length || template.length > pluginLimits.templateLength)
    return false;
  const remainder = template.replace(/{{([^{}]*)}}/g, (_, path: string) =>
    validPath(path.trim()) ? "" : "{{invalid}}",
  );
  return !remainder.includes("{{") && !remainder.includes("}}");
}
const url = text(2048).check(
  Schema.makeFilter((value) => {
    try {
      const parsed = new URL(value);
      return (
        (parsed.protocol === "https:" &&
          !parsed.username &&
          !parsed.password &&
          !parsed.port &&
          !parsed.hash) ||
        "Use a public HTTPS URL without credentials, a custom port, or fragment"
      );
    } catch {
      return "Use a valid HTTPS URL";
    }
  }),
);
const stateFields = {
  kind: Schema.Literal("automation-state"),
  key: text(200),
};
const settingsFields = {
  kind: Schema.Literal("settings"),
  keys: Schema.Array(CommunitySettingKeySchema).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(40),
    Schema.makeFilter(
      (keys) =>
        new Set(keys).size === keys.length || "Choose each setting once",
    ),
  ),
};
const connectedFields = {
  kind: Schema.Literal("connected"),
  account: Schema.optional(CommunitySettingKeySchema),
  provider: Schema.Literals(["twitch", "youtube", "kick"]),
  topic: Schema.Literals(["chat", "metrics", "alerts"]),
  window: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 })),
  ),
  namePaint: Schema.optional(Schema.Literal("7tv")),
  emotes: Schema.optional(
    Schema.Array(Schema.Literals(["7tv", "bttv", "ffz"])).check(
      Schema.isMaxLength(3),
    ),
  ),
};
const pollFields = {
  kind: Schema.Literal("poll"),
  url,
  auth: Schema.optional(CommunityPollAuthSchema),
  intervalMs: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(5000),
    Schema.isLessThanOrEqualTo(3_600_000),
  ),
};
const webhookFields = {
  kind: Schema.Literal("webhook"),
  provider: Schema.Literals(["generic", "kofi", "patreon", "fourthwall"]),
  eventDefinitions: Schema.optional(
    Schema.Array(CustomEventDefinitionSchema).check(Schema.isMaxLength(32)),
  ),
};
export const PluginSourceDeclarationSchema = Schema.Union([
  Schema.Struct({ ...settingsFields }),
  Schema.Struct({ ...stateFields }),
  Schema.Struct({ ...connectedFields }),
  Schema.Struct({ ...pollFields }),
  Schema.Struct({ ...webhookFields }),
]);
export const PluginSourceSchema = Schema.Union([
  Schema.Struct({ id, ...settingsFields }),
  Schema.Struct({ id, ...stateFields }),
  Schema.Struct({ id, ...connectedFields }),
  Schema.Struct({ id, ...pollFields }),
  Schema.Struct({ id, ...webhookFields }),
]);
export type PluginSource = Schema.Schema.Type<typeof PluginSourceSchema>;
export const pluginComponentFields = {
  name: text(120),
  playback: Schema.optional(text(64)),
  size: Schema.optional(
    Schema.Struct({
      width: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 3840 })),
      height: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2160 })),
    }),
  ),
  inputs: Schema.optional(
    Schema.Record(
      text(64).check(
        Schema.isPattern(/^[a-z][a-zA-Z0-9_]*$/u),
        Schema.makeFilter(
          (name) =>
            (!forbiddenKeys.has(name) && name !== "properties") ||
            "Reserved input name",
        ),
      ),
      id,
    ).check(
      Schema.makeFilter(
        (items) =>
          Object.keys(items).length <= 8 ||
          "At most eight named inputs per component",
      ),
    ),
  ),
  properties: Schema.optional(
    Schema.Array(CommunityPropertySchema).check(
      Schema.isMaxLength(20),
      Schema.makeFilter((fields) => {
        if (!Schema.is(CommunitySettingsSchema)(fields))
          return "Invalid or duplicate component properties";
        try {
          validateCommunitySettings(fields, communitySettingDefaults(fields));
          return true;
        } catch {
          return "Invalid component property defaults";
        }
      }),
    ),
  ),
};
const componentFields = {
  id,
  ...pluginComponentFields,
  values: Schema.optional(CommunitySettingValuesSchema),
};
export const PluginComponentSchema = Schema.Union([
  Schema.Struct({
    ...componentFields,
    html: Schema.optional(Schema.Never),
    template: text(pluginLimits.templateLength).check(
      Schema.makeFilter(
        (value) =>
          validPluginTemplate(value) ||
          "Use text and {{scalar.path}} placeholders only",
      ),
    ),
  }),
  Schema.Struct({
    ...componentFields,
    template: Schema.optional(Schema.Never),
    html: text(pluginLimits.htmlLength),
    library: Schema.optional(PluginLibrarySchema),
    libraryValues: Schema.optional(PluginLibraryValuesSchema),
    chatAssets: Schema.optional(Schema.Literal(true)),
    mediaAppId: Schema.optional(id),
    remoteMedia: Schema.optional(PluginRemoteMediaSchema),
    assets: Schema.optional(
      Schema.Array(PluginAssetSchema).check(Schema.isMaxLength(64)),
    ),
  }),
]);
export type PluginComponent = Schema.Schema.Type<typeof PluginComponentSchema>;
const selection = {
  key: CommunitySettingKeySchema,
  label: text(120),
  description: Schema.optional(text(2000)),
  group: Schema.optional(text(120)),
};
export const PluginOwnerInputSchema = Schema.Union([
  ...CommunityScalarSettingSchema.members,
  Schema.Struct({ ...selection, type: Schema.Literal("twitch-reward") }),
  Schema.Struct({
    ...selection,
    type: Schema.Literal("dynamic"),
    source: id,
    table: Schema.optional(
      Schema.Struct({
        value: CommunitySettingKeySchema,
        columns: Schema.Array(
          Schema.Struct({ key: CommunitySettingKeySchema, label: text(64) }),
        ).check(
          Schema.isMinLength(1),
          Schema.isMaxLength(5),
          Schema.makeFilter(
            (columns) =>
              new Set(columns.map((c) => c.key)).size === columns.length ||
              "Choose each table column once",
          ),
        ),
      }),
    ),
  }),
  Schema.Struct({
    ...selection,
    type: Schema.Literal("chat-message"),
    provider: Schema.optional(Schema.Literals(["twitch", "youtube", "kick"])),
  }),
]);
export type PluginOwnerInput = typeof PluginOwnerInputSchema.Type;
export function isOwnerSelection(field: PluginOwnerInput) {
  return (
    field.type === "dynamic" ||
    field.type === "chat-message" ||
    field.type === "twitch-reward"
  );
}
export const PluginOwnerControlSchema = Schema.Struct({
  id,
  name: text(120),
  actionId: text(100),
  fields: Schema.optional(AutomationFieldsSchema),
  inputs: Schema.optional(
    Schema.Array(PluginOwnerInputSchema).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(16),
    ),
  ),
  confirm: Schema.optional(text(500)),
  result: Schema.optional(
    Schema.Struct({
      label: text(120),
      youtubeChapters: Schema.optional(
        text(100).check(Schema.isPattern(/^[a-zA-Z][a-zA-Z0-9_]*$/u)),
      ),
      key: text(80).check(Schema.isPattern(/^[a-zA-Z][a-zA-Z0-9_]*$/u)),
    }),
  ),
}).check(
  Schema.makeFilter((control) => {
    const inputs = control.inputs ?? [];
    if (
      control.result?.youtubeChapters &&
      (!control.confirm?.trim() ||
        !inputs.some(
          (f) =>
            f.type === "text" &&
            f.key === "video" &&
            f.required &&
            !f.visibleWhen &&
            f.minLength === 11 &&
            f.maxLength === 11,
        ))
    )
      return "A YouTube chapter review requires confirmation and an always visible, required 11-character video text input.";
    const keys = [
      ...Object.keys(control.fields ?? {}),
      ...inputs.map((field) => field.key),
    ];
    if (keys.length > 64 || new Set(keys).size !== keys.length)
      return "Owner control inputs and fixed fields must use distinct keys (64 total)";
    if (inputs.filter((field) => field.type === "chat-message").length > 1)
      return "Select at most one chat message per owner control";
    if (
      inputs.filter(
        (field) => field.type === "dynamic" || field.type === "twitch-reward",
      ).length > 4
    )
      return "Use at most four dynamic lists per owner control";
    if (
      !Schema.is(CommunitySettingsSchema)(
        inputs.filter((field) => !isOwnerSelection(field)),
      )
    )
      return "Check owner control input limits, conditions and defaults";
    return true;
  }),
);
export type PluginOwnerControl = typeof PluginOwnerControlSchema.Type;
/** A list is a projection of one automation-state source. Only IDs reach the action. */
export const PluginOwnerChoicesSchema = Schema.Array(
  Schema.Struct({ value: text(500), label: text(500) }),
).check(
  Schema.isMaxLength(100),
  Schema.makeFilter(
    (items) =>
      new Set(items.map((item) => item.value)).size === items.length ||
      "Choose unique values",
  ),
);
export const PluginManifestSchema = Schema.Struct({
  apiVersion: Schema.Literal(1),
  id,
  name: text(120),
  version: text(80).check(
    Schema.isPattern(
      /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u,
    ),
  ),
  description: Schema.optional(Schema.String.check(Schema.isMaxLength(1000))),
  controls: Schema.optional(
    Schema.Array(PluginOwnerControlSchema).check(Schema.isMaxLength(32)),
  ),
  sources: Schema.Array(PluginSourceSchema).check(
    Schema.isMaxLength(pluginLimits.sources),
  ),
  components: Schema.Array(PluginComponentSchema).check(
    Schema.isMaxLength(pluginLimits.components),
  ),
}).check(
  Schema.makeFilter((manifest) => {
    if (
      new Set((manifest.controls ?? []).map((control) => control.id)).size !==
      (manifest.controls?.length ?? 0)
    )
      return "Control IDs must be unique";
    const privateKeys = new Set<string>();
    for (const control of manifest.controls ?? [])
      for (const field of control.inputs ?? []) {
        if (
          field.type === "dynamic" &&
          !manifest.sources.some(
            (source) =>
              source.id === field.source && source.kind === "automation-state",
          )
        )
          return "Dynamic controls require a declared automation-state source";
        if (field.type === "dynamic" && field.table) {
          const source = manifest.sources.find((s) => s.id === field.source);
          if (source?.kind === "automation-state") privateKeys.add(source.key);
        }
      }
    for (const source of manifest.sources) {
      if (
        source.kind === "connected" &&
        source.namePaint &&
        (!source.window ||
          source.topic !== "chat" ||
          source.provider === "youtube")
      )
        return "7TV name paints require a Twitch or Kick chat window.";
      if (
        source.kind === "connected" &&
        ((source.window && source.topic !== "chat") ||
          (source.emotes &&
            (!source.window ||
              new Set(source.emotes).size !== source.emotes.length)))
      )
        return "Only chat windows support emotes. Choose each emote provider once.";
      if (source.kind === "webhook" && source.eventDefinitions) {
        if (source.provider !== "generic")
          return "Only generic webhooks can declare custom event definitions";
        try {
          validateCustomEvents(source.eventDefinitions);
        } catch (error) {
          return String(error);
        }
      }
    }
    const sourceIds = new Set(manifest.sources.map((source) => source.id));
    if (sourceIds.size !== manifest.sources.length)
      return "Source IDs must be unique";
    if (
      new Set(manifest.components.map((component) => component.id)).size !==
      manifest.components.length
    )
      return "Component IDs must be unique";
    if (
      manifest.components.some((component) =>
        Object.values(component.inputs ?? {}).some(
          (source) => !sourceIds.has(source),
        ),
      )
    )
      return "Components must reference a declared source";
    for (const component of manifest.components) {
      if (
        Object.values(component.inputs ?? {}).some((id) =>
          manifest.sources.some(
            (s) =>
              s.id === id &&
              s.kind === "automation-state" &&
              privateKeys.has(s.key),
          ),
        )
      )
        return "Owner table rows cannot be used as public component inputs. Project public fields into a separate source.";
      if (component.html !== undefined) {
        const error = checkPluginLibrary(component);
        if (error) return error;
      }
      if (
        component.playback &&
        (component.html === undefined ||
          !manifest.sources.some(
            (source) =>
              source.id === component.inputs?.[component.playback!] &&
              source.kind === "automation-state",
          ))
      )
        return "Playback requires an HTML component and a named automation-state input";
      if (component.template) {
        for (const [, path] of component.template.matchAll(/{{([^{}]*)}}/g)) {
          const [root, key] = templatePath(path.trim());
          if (root === "properties") {
            if (!component.properties?.some((field) => field.key === key))
              return `Component ${component.id}: declare the property used by {{${path}}}`;
          } else if (!Object.hasOwn(component.inputs ?? {}, root)) {
            return `Component ${component.id}: declare an input named ${root} or correct {{${path}}}`;
          }
        }
      }
      try {
        validateCommunitySettings(component.properties ?? [], {
          ...communitySettingDefaults(component.properties ?? []),
          ...component.values,
        });
      } catch {
        return "Invalid component property values";
      }
    }
    return true;
  }),
);
export type PluginManifest = Schema.Schema.Type<typeof PluginManifestSchema>;
export const equalPluginManifest = Schema.toEquivalence(PluginManifestSchema);
export const PluginPreviewSchema = Schema.Struct({
  manifest: PluginManifestSchema,
  origin: text(2048),
  digest: text(64).check(Schema.isPattern(/^[a-f0-9]{64}$/)),
});
export type PluginPreview = Schema.Schema.Type<typeof PluginPreviewSchema>;
export const InstalledPluginSchema = Schema.Struct({
  ...PluginPreviewSchema.fields,
  revision: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(1),
  ),
  installedAt: text(80),
});
export type InstalledPlugin = Schema.Schema.Type<typeof InstalledPluginSchema>;
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
);
export const PluginRelayStatusSchema = Schema.Struct({
  status: Schema.Literals(["connecting", "ready", "offline", "error"]),
  url: Schema.NullOr(text(2048)),
  pending: count,
  oldestReceived: Schema.NullOr(count),
  error: Schema.NullOr(text(1000)),
  blockedEvents: count,
});
export type PluginRelayStatus = Schema.Schema.Type<
  typeof PluginRelayStatusSchema
>;
export const nativeWebhookProviders = [
  "kofi",
  "patreon",
  "fourthwall",
] as const;
export type NativeWebhookProvider = (typeof nativeWebhookProviders)[number];
export const WebhookProviderSchema = Schema.Literals([
  "generic",
  ...nativeWebhookProviders,
]);
export type WebhookProvider = typeof WebhookProviderSchema.Type;
export const webhookReplayWindow = {
  display: 60 * 60 * 1000,
  durable: 30 * 86400000,
} as const;
export type WebhookDeliveryClass = keyof typeof webhookReplayWindow;
export const PluginRelayRegistrationSchema = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^wh_[a-f0-9]{32}$/)),
  provider: WebhookProviderSchema,
  revision: Schema.Int.check(Schema.isGreaterThan(0)),
  enabled: Schema.Boolean,
  tokenDigest: Schema.String.check(Schema.isMaxLength(64)),
  verificationKey: Schema.optional(text(4096)),
  chatOnlyTypes: Schema.optional(
    Schema.Array(
      text(120).check(
        Schema.isPattern(/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/),
      ),
    ).check(Schema.isMaxLength(32)),
  ),
});
export type PluginRelayRegistration = typeof PluginRelayRegistrationSchema.Type;
const relayAckIdentity = {
  type: Schema.Literal("plugin-ack"),
  endpointId: text(40),
  id: text(200),
};
const relayRevision = Schema.Int.check(Schema.isGreaterThan(0));
export const PluginDeliveryAcknowledgementSchema = Schema.Union([
  Schema.Struct({
    ...relayAckIdentity,
    outcome: Schema.optional(Schema.Literal("committed")),
    revision: Schema.optional(relayRevision),
  }),
  Schema.Struct({
    ...relayAckIdentity,
    outcome: Schema.Literal("expired"),
    revision: relayRevision,
  }),
]);
export type PluginDeliveryAcknowledgement =
  typeof PluginDeliveryAcknowledgementSchema.Type;
export type PluginDeliveryOutcome =
  | { outcome: "committed"; revision?: number }
  | { outcome: "expired"; revision: number };
export const nativeWebhookIdentity = (provider: NativeWebhookProvider) => ({
  pluginId: `stream3.native.${provider}`,
  sourceId: "events",
  provider,
});
export const WebhookReceiptSchema = Schema.Struct({
  duplicate: Schema.Boolean,
  ignored: Schema.Boolean,
});
export type WebhookReceipt = typeof WebhookReceiptSchema.Type;
export type WebhookReply =
  | { accepted: true; receipt: WebhookReceipt }
  | { accepted: false; status: number; error: string };
export type WebhookHeaders = {
  patreonEvent?: string;
  patreonSignature?: string;
  fourthwallSignature?: string;
};
export const PluginWebhookSchema = Schema.Struct({
  id: text(40),
  pluginId: id,
  sourceId: id,
  provider: WebhookProviderSchema,
  revision: Schema.Number,
  enabled: Schema.Boolean,
  updatedAt: Schema.Number,
  hasToken: Schema.Boolean,
  relay: Schema.optional(PluginRelayStatusSchema),
  lastReceivedAt: Schema.optional(Schema.NullOr(text(80))),
});
export type PluginWebhook = Schema.Schema.Type<typeof PluginWebhookSchema>;

export const PluginJsonSchema = Schema.declare((value): value is PluginJson => {
  try {
    validatePluginJson(value);
    return true;
  } catch {
    return false;
  }
});
export const PluginRelayQueueSchema = Schema.Struct({
  pending: count,
  events: Schema.Array(
    Schema.Struct({
      id: text(200),
      revision: count,
      received: count,
      discardable: Schema.Boolean,
      event: PluginJsonSchema,
    }),
  ).check(Schema.isMaxLength(20)),
});
export type PluginRelayQueue = Schema.Schema.Type<
  typeof PluginRelayQueueSchema
>;
export type PluginRelayCommand = {
  sourceId: string;
  revision: number;
} & ({ action: "inspect" } | { action: "discard"; ids: readonly string[] });
export const PluginDataSchema = Schema.Union([
  Schema.Struct({ status: Schema.Literal("ready"), data: PluginJsonSchema }),
  Schema.Struct({
    status: Schema.Literals(["waiting", "error"]),
    message: Schema.String,
  }),
]);
export type PluginData = Schema.Schema.Type<typeof PluginDataSchema>;

export type PluginJson =
  | null
  | boolean
  | number
  | string
  | PluginJson[]
  | { [key: string]: PluginJson };
/** Bound external payload work before it enters any shared producer or renderer. */
export function validatePluginJson(input: unknown): PluginJson {
  let nodes = 0;
  let bytes = 0;
  const visit = (value: unknown, depth: number): void => {
    if (++nodes > pluginLimits.dataNodes || depth > pluginLimits.dataDepth)
      throw new Error("Plugin JSON exceeds complexity limits");
    if (value === null || typeof value === "boolean") {
      bytes += 5;
      return;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      bytes += 24;
      return;
    }
    if (typeof value === "string")
      bytes += new TextEncoder().encode(JSON.stringify(value)).byteLength;
    else if (Array.isArray(value)) {
      bytes += value.length + 2;
      for (const item of value) visit(item, depth + 1);
    } else if (
      typeof value === "object" &&
      value !== null &&
      [Object.prototype, null].includes(Object.getPrototypeOf(value))
    ) {
      for (const [key, item] of Object.entries(value)) {
        if (forbiddenKeys.has(key))
          throw new Error("Plugin JSON contains a reserved property");
        bytes += new TextEncoder().encode(JSON.stringify(key)).byteLength + 2;
        visit(item, depth + 1);
      }
    } else throw new Error("Plugin data must contain JSON values only");
    if (bytes > pluginLimits.dataBytes)
      throw new Error("Plugin JSON exceeds byte limit");
  };
  visit(input, 0);
  return input as PluginJson;
}
export function parsePluginManifest(input: unknown): PluginManifest {
  if (
    new TextEncoder().encode(JSON.stringify(input)).byteLength >
    pluginLimits.manifestBytes
  )
    throw new Error("Component catalog exceeds 2 MiB");
  return Schema.decodeUnknownSync(PluginManifestSchema, {
    onExcessProperty: "error",
  })(input);
}
/** One projection for insertion, comparisons, template instantiation and updates. */
export function pluginSnapshot(
  manifest: PluginManifest,
  componentId: string,
  previous?: PluginComponent,
): PluginManifest {
  const component = manifest.components.find((item) => item.id === componentId);
  if (!component) throw new Error("Component not found in package");
  const sources = new Set(Object.values(component.inputs ?? {}));
  const values = { ...communitySettingDefaults(component.properties ?? []) };
  for (const property of component.properties ?? []) {
    const value = previous?.values?.[property.key];
    if (value !== undefined) {
      try {
        validateCommunitySettings([property], { [property.key]: value });
        values[property.key] = value;
      } catch {
        /* An incompatible override falls back to the new validated default. */
      }
    }
  }
  const { controls: _controls, ...metadata } = manifest;
  return structuredClone({
    ...metadata,
    sources: manifest.sources.filter((source) => sources.has(source.id)),
    components: [
      {
        ...component,
        ...(component.html !== undefined
          ? preservePluginLibrary(
              component,
              previous?.html !== undefined ? previous : undefined,
            )
          : {}),
        ...(Object.keys(values).length ? { values } : {}),
      },
    ],
  });
}
const canonical = (value: PluginJson): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null)
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  return JSON.stringify(value);
};
/** Account and effective configuration are runtime-owned; IDs and component names never affect sharing. */
export function pluginSourceIdentity(
  source: PluginSource,
  scope: {
    accountId?: string;
    pluginId?: string;
    configuration?: Record<string, PluginJson>;
  } = {},
): string {
  if (source.kind === "connected" && !scope.accountId)
    throw new Error("Connected plugin sources require an account scope");
  if (source.kind === "poll" && source.auth && !scope.pluginId)
    throw new Error("Authenticated poll requires a plugin identity");
  const configuration = validatePluginJson(scope.configuration ?? {});
  const shared = { accountId: scope.accountId ?? null, configuration };
  switch (source.kind) {
    case "settings":
      if (!scope.pluginId)
        throw new Error("App settings require a plugin identity");
      return canonical({
        kind: source.kind,
        pluginId: scope.pluginId,
        keys: [...source.keys],
      });
    case "automation-state":
      return canonical({ kind: source.kind, key: source.key });
    case "connected":
      return canonical({
        ...shared,
        kind: source.kind,
        provider: source.provider,
        topic: source.topic,
        ...(source.window
          ? {
              window: source.window,
              ...(source.namePaint && { namePaint: source.namePaint }),
              emotes: [...(source.emotes ?? [])],
            }
          : {}),
      });
    case "poll":
      return canonical({
        ...shared,
        kind: source.kind,
        url: new URL(source.url).href,
        intervalMs: source.intervalMs,
        ...(source.auth
          ? { auth: source.auth, pluginId: scope.pluginId, sourceId: source.id }
          : {}),
      });
    case "webhook":
      return canonical({
        ...shared,
        kind: source.kind,
        provider: source.provider,
      });
  }
}
/** Returns plain text, never HTML. Missing or composite values resolve to empty text. */
export function renderPluginTemplate(
  template: string,
  data: PluginJson,
): string {
  return template
    .replace(/{{([^{}]*)}}/g, (_, path: string) => {
      let value: PluginJson | undefined = data;
      for (const part of templatePath(path.trim())) {
        if (
          value === null ||
          typeof value !== "object" ||
          Array.isArray(value) ||
          !Object.hasOwn(value, part)
        )
          return "";
        value = value[part];
      }
      return value == null || typeof value === "object"
        ? ""
        : String(value).slice(0, pluginLimits.outputLength);
    })
    .slice(0, pluginLimits.outputLength);
}
