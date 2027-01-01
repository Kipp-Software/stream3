import { missingGrantInput } from "../developer/developer-grant-inputs";
import {
  OverlaySchema,
  validateOverlay,
  type Overlay,
} from "../editor/overlay";
import { triggerAccess } from "./triggers";
import { twitchCommandDeclarationError } from "./chat-commands";
import { whisperDeclarationError } from "./whisper";
import { hueDeclarationError } from "./hue";
import { CommunityRequestsSchema, requestBindingError } from "./requests";
import {
  CommunityAssetPayloadSchema,
  pluginAssetHash,
  PluginRemoteMediaSchema,
  validatePluginMedia,
  type PluginAsset,
  type CommunityAssetPayload,
} from "../plugins/assets";
import { imageAccess } from "./media";
import { PluginLibrarySchema } from "../plugins/library";
import { CommunityResourcesSchema } from "./resources";
import { directoryAllows, directoryAccess } from "./directories";
import { CommunityExtensionsSchema } from "./extensions";
import {
  CommunitySettingsSchema,
  validateCommunityBindings,
  CommunitySettingsVersionSchema,
  CommunitySettingsMigrationsSchema,
} from "./settings";
import * as Schema from "effect/Schema";
import {
  CommunityActionBundleSchema,
  isCallableManualTrigger,
  canRunManuallyWithoutArguments,
  automationStepSummary,
  CommunityActionDefinitionSchema,
  type AutomationDefinition,
  type AutomationStep,
} from "../automation/automation";
import { automationImportSelection } from "../automation/automation-import";
import {
  ManagedCompanionSchema,
  CompanionPlatformSchema,
  ArtifactDigestSchema,
} from "./managed";
import { CompanionFeedsSchema } from "../developer/companion";
import {
  PluginManifestSchema,
  parsePluginManifest,
  type PluginManifest,
  pluginComponentFields,
  PluginJsonSchema,
  validatePluginJson,
  PluginSourceDeclarationSchema,
  pluginSnapshot,
  equalPluginManifest,
} from "../plugins/plugins";

export type CommunityAppFile = string | Uint8Array;
export const communityAssetTypes = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  woff2: "font/woff2",
  woff: "font/woff",
  ttf: "font/ttf",
  otf: "font/otf",
  mp4: "video/mp4",
  webm: "video/webm",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  flac: "audio/flac",
} as const;
export function communityAssetMime(
  path: string,
): PluginAsset["mime"] | undefined {
  const extension = path.split(".").at(-1) as keyof typeof communityAssetTypes;
  return Object.hasOwn(communityAssetTypes, extension)
    ? communityAssetTypes[extension]
    : undefined;
}
export function communitySourceText(content: CommunityAppFile): string {
  return typeof content === "string"
    ? content
    : new TextDecoder("utf-8", { fatal: true }).decode(content);
}
export const communityAppLimits = {
  files: 256,
  sourceBytes: 2 * 1024 * 1024,
  compiledBytes: 48 * 1024 * 1024,
  assetBytes: 20 * 1024 * 1024,
  assetsBytes: 32 * 1024 * 1024,
  packageBytes: 34 * 1024 * 1024,
  manifestBytes: 64 * 1024,
  readmeBytes: 64 * 1024,
  actions: 100,
  plugins: 1,
  pathLength: 240,
} as const;

const text = (maximum: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maximum));
const identifier = text(80).check(
  Schema.isPattern(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u),
);
const semver = text(80).check(
  Schema.isPattern(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u),
);
const feed = text(2048).check(
  Schema.makeFilter((input) => {
    try {
      const url = new URL(input);
      if (
        url.protocol === "https:" &&
        !url.port &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        url.pathname.endsWith(".json")
      )
        return true;
    } catch {}
    return "Choose a public HTTPS JSON feed without credentials, a custom port, query or fragment";
  }),
);
export const CommunityReleaseSchema = Schema.Struct({
  version: semver,
  channel: Schema.Literals(["stable", "preview"]),
  sha256: ArtifactDigestSchema,
  helperSha256: Schema.optional(ArtifactDigestSchema),
  signature: Schema.optional(
    Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{86}$/u)),
  ),
  notes: Schema.optional(text(1000)),
});
export const CommunityFeedSchema = Schema.Struct({
  publisherId: Schema.optional(identifier),
  appId: identifier,
  releases: Schema.Array(CommunityReleaseSchema).check(
    Schema.isMaxLength(32),
    Schema.makeFilter(
      (items) =>
        new Set(items.map((r) => r.version)).size === items.length ||
        "A version may only appear once",
    ),
  ),
});

/** Portable, archive-root-relative names; no URL, filesystem or platform interpretation. */
export function validCommunityAppPath(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= communityAppLimits.pathLength &&
    path
      .split("/")
      .every(
        (part) =>
          /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(part) &&
          !part.endsWith(".") &&
          !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
      )
  );
}

const path = text(communityAppLimits.pathLength).check(
  Schema.makeFilter(
    (value) =>
      validCommunityAppPath(value) ||
      "Use a portable archive-root-relative path",
  ),
);
const componentSource = Schema.Union([
  Schema.Struct({
    ...pluginComponentFields,
    sample: Schema.optional(path),
    template: text(4096),
  }),
  Schema.Struct({
    ...pluginComponentFields,
    sample: Schema.optional(path),
    entry: path,
    library: Schema.optional(PluginLibrarySchema),
    script: Schema.optional(path),
    style: Schema.optional(path),
    remoteMedia: Schema.optional(PluginRemoteMediaSchema),
    assets: Schema.optional(
      Schema.Array(identifier).check(Schema.isMaxLength(32)),
    ),
  }),
]);
const contributions = <S extends Schema.Top>(schema: S, max: number) =>
  Schema.optional(
    Schema.Record(identifier, schema).check(
      Schema.makeFilter(
        (items) =>
          (Object.keys(items).length <= max &&
            !Object.keys(items).some(
              (k) => k === "constructor" || k === "prototype",
            )) ||
          "Use up to " + max + " unique local IDs without reserved names",
      ),
    ),
  );
const features = [
  "actions",
  "components",
  "assets",
  "sources",
  "templates",
  "settings",
  "requests",
  "resources",
  "controls",
  "extensions",
  "companion",
] as const;
export const CommunityAppManifestSchema = Schema.Struct({
  updates: Schema.optional(
    Schema.Struct({
      feed,
      ed25519: Schema.optional(
        Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/u)),
      ),
    }),
  ),
  format: Schema.Literal("stream3.app"),
  version: Schema.Literal(1),
  host: Schema.Struct({
    api: Schema.Literal(1),
    optional: Schema.optional(
      Schema.Array(Schema.Literals(features)).check(
        Schema.isMaxLength(features.length),
      ),
    ),
    requires: Schema.optional(
      Schema.Array(Schema.Literals(features)).check(
        Schema.isMaxLength(features.length),
      ),
    ),
  }),
  companion: Schema.optional(
    Schema.Struct({
      name: text(120),
      description: text(1000),
      protocol: Schema.Literal(1),
      managed: Schema.optional(ManagedCompanionSchema),
      platforms: Schema.Array(CompanionPlatformSchema).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(3),
      ),
      transport: Schema.Literals(["http", "websocket"]),
      feeds: Schema.optional(CompanionFeedsSchema),
      permissions: Schema.Array(
        Schema.Struct({
          actionId: identifier,
          observe: Schema.optional(Schema.Boolean),
        }),
      ).check(
        Schema.isMaxLength(64),
        Schema.makeFilter(
          (items) =>
            new Set(items.map((p) => p.actionId)).size === items.length ||
            "Duplicate companion action",
        ),
      ),
      url: Schema.optional(
        text(2048).check(
          Schema.makeFilter((url) => {
            try {
              const parsed = new URL(url);
              return (
                (parsed.protocol === "https:" &&
                  !parsed.username &&
                  !parsed.password &&
                  !/(^|\.)invalid\.?$/i.test(parsed.hostname)) ||
                "Use a public HTTPS companion URL or bundle the instructions in the app README"
              );
            } catch {
              return "Invalid companion URL";
            }
          }),
        ),
      ),
    }),
  ),
  metadata: Schema.Struct({
    id: identifier.check(
      Schema.makeFilter(
        (id) =>
          (!id.startsWith("stream3.native.") &&
            id !== "constructor" &&
            id !== "prototype") ||
          "Choose a package ID outside reserved host identities",
      ),
    ),
    name: text(120),
    version: semver,
    author: text(200),
    publisherId: Schema.optional(identifier),
    license: Schema.optional(text(120)),
    support: Schema.optional(
      text(2048).check(
        Schema.makeFilter((value) => {
          try {
            const url = new URL(value);
            return (
              (url.protocol === "https:" &&
                !url.username &&
                !url.password &&
                !url.search &&
                !url.hash) ||
              "Choose a public HTTPS support page"
            );
          } catch {
            return "Choose a public HTTPS support page";
          }
        }),
      ),
    ),
    description: Schema.optional(text(1000)),
  }),
  dependencies: Schema.optional(
    Schema.Array(Schema.Struct({ id: identifier, version: semver })).check(
      Schema.isMaxLength(16),
    ),
  ),
  assets: contributions(path, 32),
  templates: contributions(path, 16),
  components: contributions(componentSource, 64),
  sources: contributions(PluginSourceDeclarationSchema, 32),
  controls: PluginManifestSchema.fields.controls,
  actions: contributions(path, communityAppLimits.actions),
  resources: Schema.optional(CommunityResourcesSchema),
  requests: Schema.optional(CommunityRequestsSchema),
  settings: Schema.optional(CommunitySettingsSchema),
  extensions: Schema.optional(CommunityExtensionsSchema),
  settingsVersion: Schema.optional(CommunitySettingsVersionSchema),
  settingsMigrations: Schema.optional(CommunitySettingsMigrationsSchema),
  readme: Schema.optional(
    path.check(
      Schema.makeFilter(
        (value) =>
          value.endsWith(".md") ||
          value.endsWith(".txt") ||
          "README must reference a .md or .txt file",
      ),
    ),
  ),
}).check(
  Schema.makeFilter((value) => {
    const requestError = requestBindingError(
      value.requests ?? [],
      value.settings ?? [],
    );
    if (requestError) return requestError;
    for (const currency of value.resources?.currencies ?? []) {
      if (
        !value.settings?.some(
          (f) =>
            f.key === currency.accountSetting &&
            f.type === "account" &&
            f.provider === currency.platform &&
            f.required,
        )
      )
        return "Bind each currency to a required account setting for its platform.";
      if (
        currency.deliveryKey &&
        !Object.values(value.sources ?? {}).some(
          (s) =>
            s.kind === "automation-state" && s.key === currency.deliveryKey,
        )
      )
        return "Declare an automation-state source for the currency delivery key.";
    }
    const hueError = hueDeclarationError(
      value.resources?.hue,
      value.settings ?? [],
      value.requests ?? [],
    );
    if (hueError) return hueError;
    const commandError = twitchCommandDeclarationError(
      value.resources?.twitchCommands,
      value.settings ?? [],
    );
    if (commandError) return commandError;
    const whisperError = whisperDeclarationError(
      value.resources?.whisper,
      value.settings ?? [],
      value.requests ?? [],
      value.resources?.hue?.credential,
    );
    if (whisperError) return whisperError;
    for (const source of Object.values(value.sources ?? {})) {
      if (source.kind !== "poll" || !source.auth) continue;
      const key = source.auth.settingKey;
      if (
        value.resources?.whisper?.code === key ||
        value.resources?.hue?.credential === key ||
        value.requests?.some(
          (r) =>
            r.secret?.settingKey === key &&
            (r.secret.scheme === "telegram-bot" || r.originSetting),
        )
      )
        return "Use a separate credential for a polling source.";
    }
    for (const migration of value.settingsMigrations ?? [])
      for (const step of migration.steps)
        if (
          (step.type === "collection-rename-field" ||
            step.type === "collection-set-default") &&
          !value.resources?.collections.includes(step.collection)
        )
          return `Declare migration collection ${step.collection} in resources.collections`;
    const dependencies = value.dependencies ?? [];
    if (dependencies.some((dependency) => dependency.id === value.metadata.id))
      return "Apps cannot depend on themselves";
    if (
      new Set(dependencies.map((dependency) => dependency.id)).size !==
      dependencies.length
    )
      return "App dependencies must be unique";
    if (
      new Set(value.host.requires ?? []).size !==
      (value.host.requires?.length ?? 0)
    )
      return "Required features must be unique";
    if (
      new Set(value.host.optional ?? []).size !==
        (value.host.optional?.length ?? 0) ||
      value.host.optional?.some((item) => value.host.requires?.includes(item))
    )
      return "Choose each feature as required or optional only once";
    if (value.updates?.ed25519 && !value.metadata.publisherId)
      return "Declare a stable publisher ID for signed releases";
    if (value.companion && !value.companion.url && !value.readme)
      return "Supply a companion URL or bundle the instructions in the app README";
    if (value.host.requires?.includes("companion") && !value.companion)
      return "A required companion must be declared";
    if (
      value.companion &&
      !value.companion.permissions.length &&
      !value.companion.feeds?.length
    )
      return "Declare at least one companion action or feed";
    if (
      value.companion &&
      new Set(value.companion.platforms).size !==
        value.companion.platforms.length
    )
      return "Companion platforms must be unique";
    const managed = value.companion?.managed;
    if (
      managed?.runtime === "native" &&
      (!value.companion?.platforms.includes(managed.platform) ||
        managed.entry.endsWith(".exe") !== (managed.platform === "win32-x64"))
    )
      return "Choose a supported native target and matching filename";
    const references = [
      ...Object.values(value.actions ?? {}),
      ...Object.values(value.templates ?? {}),
    ];
    for (const source of Object.values(value.sources ?? {})) {
      if (
        source.kind === "settings" &&
        source.keys.some(
          (key) =>
            !value.settings?.some(
              (f) => f.key === key && "display" in f && f.display,
            ),
        )
      )
        return "Only settings marked display can be shared with components";
    }
    for (const field of value.settings ?? []) {
      for (const part of field.type === "repeat" ? field.fields : [field])
        if (
          part.type === "asset" &&
          part.aliases.some((key) => !Object.hasOwn(value.assets ?? {}, key))
        )
          return "Asset choices must reference declared aliases";
    }
    if (!features.some((feature) => Object.keys(value[feature] ?? {}).length))
      return "Declare at least one contribution";
    for (const sound of value.resources?.sounds ?? []) {
      if (
        !value.settings?.some(
          (field) =>
            field.type === "connection" &&
            field.provider === "audio" &&
            field.key === sound.output,
        )
      )
        return "Choose a declared audio output for playback";
      if (
        sound.source === "folder"
          ? !value.resources?.directories?.some(
              (d) =>
                d.id === sound.binding &&
                d.read &&
                d.types.some((t) => t === "mp3" || t === "wav"),
            )
          : !value.requests?.some(
              (r) =>
                r.id === sound.binding &&
                r.method === "GET" &&
                !r.secret &&
                !r.query?.length &&
                !r.setup &&
                !r.responseHeaders &&
                !r.responseText &&
                !Object.keys(r.select).length &&
                !/\{(?!name\})/.test(r.url),
            )
      )
        return "Sound playback requires a readable audio directory or a public GET request with optional {name} and no credentials or outputs";
    }
    for (const media of value.resources?.media ?? []) {
      const connection = (key: string, provider: "obs" | "discord") =>
        value.settings?.some(
          (f) =>
            f.type === "connection" && f.key === key && f.provider === provider,
        );
      if (
        media.source === "obs"
          ? !connection(media.binding, "obs")
          : !value.resources?.directories?.some(
              (d) =>
                d.id === media.binding &&
                d.read &&
                d.types.some((t) => ["png", "jpg", "jpeg"].includes(t)),
            )
      )
        return "Choose a declared production access setting or a readable image folder";
      if (
        media.sourceName &&
        (media.source !== "obs" ||
          !value.settings?.some(
            (f) => f.type === "text" && f.key === media.sourceName,
          ))
      )
        return "Source binding must reference a text setting";
      if (media.discord && !connection(media.discord, "discord"))
        return "Choose a declared Discord connection for image sharing";
    }
    const assets = Object.values(value.assets ?? {});
    if (assets.some((name) => !communityAssetMime(name)))
      return "Unsupported package media type";
    if (new Set(assets).size !== assets.length)
      return "Each asset path must have one alias";
    for (const component of Object.values(value.components ?? {})) {
      if ("entry" in component) {
        for (const alias of component.assets ?? [])
          if (!Object.hasOwn(value.assets ?? {}, alias))
            return "Unknown component asset " + alias;
        if (
          new Set(component.assets ?? []).size !==
          (component.assets?.length ?? 0)
        )
          return "Duplicate component asset";
      }
      for (const source of Object.values(component.inputs ?? {}))
        if (!Object.hasOwn(value.sources ?? {}, source))
          return "Components must reference a declared source";
    }
    if (references.some((item) => !item.endsWith(".json")))
      return "Action and template definitions must use .json files";
    if (
      new Set(references.map((item) => item.toLowerCase())).size !==
      references.length
    )
      return "Definition paths must be unique, including letter case";
    return true;
  }),
);
export type CommunityAppManifest = typeof CommunityAppManifestSchema.Type;

type ScriptStep = Extract<AutomationStep, { type: "script" }>;
type AudioStep = Extract<AutomationStep, { type: "audio" }>;
export type CommunityActionSource = Omit<
  AutomationDefinition,
  "steps" | "id"
> & {
  readonly id?: string;
  readonly steps: readonly (
    | Exclude<AutomationStep, ScriptStep | AudioStep>
    | (Omit<AudioStep, "operation"> & {
        readonly operation:
          | Exclude<AudioStep["operation"], { type: "sound" }>
          | (Omit<
              Extract<AudioStep["operation"], { type: "sound" }>,
              "assetId"
            > & { readonly asset: string });
      })
    | (Omit<ScriptStep, "source"> & {
        readonly sourceFile: string;
      })
  )[];
};
function hasCatalog(manifest: CommunityAppManifest) {
  return !!(
    Object.keys(manifest.components ?? {}).length ||
    Object.keys(manifest.sources ?? {}).length ||
    manifest.controls?.length
  );
}

const compiledShape = Schema.Struct({
  manifest: CommunityAppManifestSchema,
  managedSource: Schema.optional(
    Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(communityAppLimits.sourceBytes),
    ),
  ),
  samples: Schema.optional(
    Schema.Record(identifier, Schema.Record(Schema.String, PluginJsonSchema)),
  ),
  templates: Schema.optional(
    Schema.Array(
      Schema.Struct({ id: identifier, overlay: OverlaySchema }),
    ).check(Schema.isMaxLength(16)),
  ),
  assets: Schema.optional(
    Schema.Array(CommunityAssetPayloadSchema).check(Schema.isMaxLength(64)),
  ),
  readme: Schema.optional(
    Schema.String.check(
      Schema.makeFilter(
        (value) =>
          byteLength(value) <= communityAppLimits.readmeBytes ||
          "App README exceeds 64 KiB",
      ),
    ),
  ),
  automations: Schema.NullOr(CommunityActionBundleSchema),
  plugins: Schema.Array(PluginManifestSchema).check(
    Schema.isMaxLength(communityAppLimits.plugins),
  ),
});
export const CompiledCommunityAppSchema = compiledShape.check(
  Schema.makeFilter((value) => {
    try {
      if (byteLength(JSON.stringify(value)) > communityAppLimits.compiledBytes)
        return "Compiled app exceeds 48 MiB";
      if (
        (value.manifest.companion?.managed?.runtime === "node") !==
          (value.managedSource !== undefined) ||
        (value.managedSource &&
          byteLength(value.managedSource) > communityAppLimits.sourceBytes)
      )
        return "Managed JavaScript must match its declaration and fit in 2 MiB";
      if (
        (value.manifest.readme !== undefined) !==
        (value.readme !== undefined)
      )
        return "Compiled README must match the manifest declaration";
      if (
        value.manifest.companion &&
        !value.manifest.companion.url &&
        !value.readme?.trim()
      )
        return "Include companion setup instructions in the app README";
      if (
        (value.automations?.definitions.length ?? 0) !==
          Object.keys(value.manifest.actions ?? {}).length ||
        value.plugins.length !== Number(hasCatalog(value.manifest))
      )
        return "Compiled resources do not match the manifest";
      if (
        !Object.keys(value.manifest.actions ?? {}).length &&
        value.automations !== null
      )
        return "Apps without actions must use null automations";
      if (
        value.automations?.definitions.some(
          (action) => !Object.hasOwn(value.manifest.actions ?? {}, action.id),
        )
      )
        return "Action IDs must match the manifest";
      const samples = value.samples ?? {};
      const declarations = Object.entries(
        value.manifest.components ?? {},
      ).filter(([, def]) => def.sample);
      if (
        Object.keys(samples).length !== declarations.length ||
        byteLength(JSON.stringify(samples)) > 256 * 1024
      )
        return "Declare each component sample and keep all samples within 256 KiB";
      for (const [key, component] of declarations) {
        const data = samples[key];
        if (data) validatePluginJson(data);
        if (
          !data ||
          typeof data !== "object" ||
          Array.isArray(data) ||
          JSON.stringify(Object.keys(data).sort()) !==
            JSON.stringify(Object.keys(component.inputs ?? {}).sort())
        )
          return (
            component.sample +
            ": sample keys must match the component's named inputs"
          );
      }
      const templates = value.templates ?? [];
      if (
        templates.length !==
          Object.keys(value.manifest.templates ?? {}).length ||
        new Set(templates.map((t) => t.id)).size !== templates.length
      )
        return "Templates must match the manifest";
      for (const { id, overlay } of templates) {
        if (!Object.hasOwn(value.manifest.templates ?? {}, id))
          return "Undeclared template";
        validateOverlay(overlay);
        const assetAliases = new Map(
          Object.entries(value.manifest.assets ?? {}).map(([name, path]) => [
            templateAssetId(value.manifest, name),
            communityAssetMime(path),
          ]),
        );
        for (const layer of overlay.layers) {
          if (
            layer.fontAsset &&
            !assetAliases.get(layer.fontAsset)?.startsWith("font/")
          )
            return "Unknown template font";
          if (
            layer.source?.startsWith("asset:") &&
            !assetAliases.get(layer.source.slice(6))?.startsWith("image/")
          )
            return "Unknown template image";
        }
        for (const layer of overlay.layers)
          if (
            layer.plugin &&
            (!value.plugins[0] ||
              !equalPluginManifest(
                pluginSnapshot(value.plugins[0], layer.plugin.componentId),
                layer.plugin.manifest,
              ))
          )
            return "Templates may only contain this app's components";
      }
      const assetPayloads = value.assets ?? [];
      if (
        new Set(assetPayloads.map((asset) => asset.path)).size !==
          assetPayloads.length ||
        assetPayloads.length !==
          Object.keys(value.manifest.assets ?? {}).length ||
        assetPayloads.some(
          (asset) =>
            !Object.values(value.manifest.assets ?? {}).includes(asset.path) ||
            communityAssetMime(asset.path) !== asset.mime,
        )
      )
        return "Asset payloads must match declared files";
      if (
        assetPayloads.reduce((sum, asset) => sum + asset.bytes, 0) >
        communityAppLimits.assetsBytes
      )
        return "App assets exceed 32 MiB";
      if (value.automations) {
        automationImportSelection(value.automations.definitions);
        for (const action of value.automations.definitions)
          for (const trigger of action.triggers) {
            if (
              trigger.type === "event" &&
              trigger.source === "hue" &&
              (!value.manifest.resources?.hue || trigger.event !== "switch")
            )
              return "Declare a Hue bridge before subscribing to its switches";
            if (
              (trigger.type === "event" &&
                trigger.event === "automation.value") ||
              (trigger.type === "value" && !trigger.key.trim())
            )
              return "App value triggers require one exact key";
            if (trigger.type === "chat" && trigger.commandBindings)
              return "Command remapping belongs to deployment";
            if (
              trigger.type !== "manual" &&
              triggerAccess(trigger).length > 7800
            )
              return "Split this trigger into smaller permissions for review";
          }
        const metadata = value.automations.metadata;
        const expected = bundleMetadata(value.manifest);
        if (
          !metadata ||
          metadata.name !== expected.name ||
          metadata.author !== expected.author ||
          metadata.version !== expected.version ||
          metadata.description !== expected.description
        )
          return "Action metadata must match the app manifest";
      }

      for (const rule of value.manifest.companion?.permissions ?? []) {
        const action = value.automations?.definitions.find(
          (a) => a.id === rule.actionId,
        );
        if (!action?.triggers.some(isCallableManualTrigger))
          return "Companions must reference actions with an enabled manual trigger in this package";
      }
      for (const feed of value.manifest.companion?.feeds ?? []) {
        for (const id of feed.actionIds) {
          const action = value.automations?.definitions.find(
            (item) => item.id === id,
          );
          if (
            !action?.steps.some(
              (step) =>
                step.type === "script" &&
                step.capabilities.variables.some(
                  (rule) =>
                    rule.write &&
                    rule.scope === feed.scope &&
                    feed.key.startsWith(rule.keyPrefix),
                ),
            )
          )
            return `Companion feed ${feed.name} requires packaged action ${id} to declare script write access to ${feed.scope}.${feed.key}`;
        }
      }
      for (const extension of value.manifest.extensions ?? []) {
        const action = value.automations?.definitions.find(
          (action) => action.id === extension.actionId,
        );
        if (
          !action ||
          !action.steps.length ||
          action.steps.some((step) => step.type !== "script") ||
          !canRunManuallyWithoutArguments(action)
        )
          return "Extensions must reference packaged manual script-only actions without required caller arguments";
      }
      for (const action of value.automations?.definitions ?? [])
        validateCommunityBindings(action, value.manifest.settings ?? []);
      for (const action of value.automations?.definitions ?? [])
        for (const step of action.steps) {
          if (step.type === "audio" && step.operation.type === "sound") {
            const { assetId } = step.operation;
            if (
              !assetPayloads.some(
                (a) =>
                  a.mime.startsWith("audio/") && assetId === "sound_" + a.hash,
              )
            )
              return "Sound must reference a declared audio asset";
          }
          const resources = value.manifest.resources;
          if (
            step.type === "chat" &&
            step.twitchCommandApp &&
            (!resources?.twitchCommands ||
              step.twitchCommandApp !== value.manifest.metadata.id)
          )
            return "Use only this app’s declared Twitch commands.";
          if (
            step.type === "points" &&
            (step.operation.type === "payout-rules" ||
              step.operation.type === "payout-state")
          ) {
            const op = step.operation;
            if (
              op.appId !== value.manifest.metadata.id ||
              !resources?.currencies?.some(
                (c) =>
                  c.id === op.currency &&
                  c.platform === op.platform &&
                  "$" + c.accountSetting === op.accountId &&
                  (op.type !== "payout-state" ||
                    c.earn.some((policy) => policy.type === op.rule)),
              )
            )
              return "Pin the payout rule to this app, a declared earning policy and its currency account.";
          }
          if (
            step.type === "points" &&
            (step.operation.type === "reserve" ||
              step.operation.type === "settle") &&
            (step.operation.appId !== value.manifest.metadata.id ||
              !resources?.sharedBalances?.includes(step.operation.definition))
          )
            return "Reservations must use this app ID";
          if (step.type === "core") {
            const operation = step.operation;
            if (
              (operation.type === "currency-get" ||
                operation.type === "currency-spend") &&
              (operation.appId !== value.manifest.metadata.id ||
                !resources?.currencies?.some(
                  (c) =>
                    c.id === operation.currency &&
                    c.platform === operation.platform &&
                    "$" + c.accountSetting === operation.accountId,
                ))
            )
              return "Pin the currency to this app and its declared channel setting.";
            if (
              operation.type === "view-query" &&
              (operation.appId !== value.manifest.metadata.id ||
                !value.manifest.settings?.some(
                  (f) => f.type === "view" && f.key === operation.slot,
                ))
            )
              return "Select one declared read-only view on this app.";
            if (
              operation.type === "collection-transaction" &&
              (operation.appId !== value.manifest.metadata.id ||
                !resources?.sharedBalances?.includes(operation.definition) ||
                !resources.jobNamespaces.includes(operation.namespace))
            )
              return "Pin the points definition and scheduled job namespace to this app";
            if (
              (operation.type === "app-whisper-session" ||
                operation.type === "app-whisper-code") &&
              (!resources?.whisper ||
                operation.appId !== value.manifest.metadata.id)
            )
              return "Lobby controls and whispers must use this app's declared Twitch lobby.";
            if (
              operation.type === "app-sound-play" &&
              (operation.appId !== value.manifest.metadata.id ||
                !resources?.sounds?.some((s) => s.id === operation.sound))
            )
              return "Choose a matching declared sound";
            if (
              "media" in operation &&
              (operation.appId !== value.manifest.metadata.id ||
                !resources?.media?.some(
                  (m) =>
                    m.id === operation.media &&
                    (operation.type !== "app-image-discord" || m.discord),
                ))
            )
              return "Media steps need a matching declared source and destination";
            if (
              "directory" in operation &&
              (operation.appId !== value.manifest.metadata.id ||
                !resources?.directories?.some(
                  (d) =>
                    d.id === operation.directory &&
                    directoryAllows(d, operation.type),
                ))
            )
              return "File steps must reference this app and a declared folder with suitable access";
            if (
              (operation.type === "community-action" ||
                operation.type === "community-timer") &&
              (operation.appId !== value.manifest.metadata.id ||
                !value.manifest.settings?.some(
                  (field) =>
                    field.key === operation.slot &&
                    field.type ===
                      (operation.type === "community-action"
                        ? "action"
                        : "timer"),
                ))
            )
              return "Bind an action or timer to a matching setting declared by this app";
            if (
              operation.type === "community-settings" &&
              operation.appId !== value.manifest.metadata.id
            )
              return "Settings steps must reference this app";
            if (
              operation.type === "community-request" &&
              (operation.appId !== value.manifest.metadata.id ||
                (value.manifest.resources?.hue?.requestId !==
                  operation.requestId &&
                  !value.manifest.requests?.some(
                    (request) => request.id === operation.requestId,
                  )))
            )
              return "Request steps must reference an app-local declared request";
            if (
              (operation.type === "collection-query" ||
                operation.type === "collection-transaction" ||
                operation.type === "collection-batch" ||
                operation.type === "viewer-batch" ||
                operation.type === "collection-get" ||
                operation.type === "collection-list" ||
                operation.type === "collection-mutate") &&
              !resources?.collections.includes(operation.collection)
            )
              return "Collection steps must use a declared resource namespace";
            if (
              (operation.type === "job-list" ||
                operation.type === "job-schedule" ||
                operation.type === "job-cancel") &&
              !resources?.jobNamespaces.includes(operation.namespace)
            )
              return "Job steps must use a declared resource namespace";
          }
          if (step.type === "script")
            for (const grant of step.capabilities.operations) {
              const missing = missingGrantInput(grant, "plugin");
              if (missing) return "Pin inputs." + missing + " for " + grant.id;
              if (
                ["core.app-whisper-session", "core.app-whisper-code"].includes(
                  grant.id,
                ) &&
                (!resources?.whisper ||
                  grant.inputs?.appId !== value.manifest.metadata.id)
              )
                return "Pin this app's declared Twitch lobby in the script grant.";
              if (
                String(grant.id) === "core.app-sound-play" &&
                (grant.inputs?.appId !== value.manifest.metadata.id ||
                  !resources?.sounds?.some((s) => s.id === grant.inputs?.sound))
              )
                return "Pin this app and sound source";
              if (
                ["core.app-image-open", "core.app-image-discord"].includes(
                  grant.id,
                ) &&
                (grant.inputs?.appId !== value.manifest.metadata.id ||
                  !resources?.media?.some(
                    (m) =>
                      m.id === grant.inputs?.media &&
                      (String(grant.id) !== "core.app-image-discord" ||
                        m.discord),
                  ))
              )
                return "Media capabilities must pin this app and its declared media source and destination";
              if (
                (grant.id.startsWith("core.app-file-") ||
                  grant.id === "core.app-image-resize") &&
                (grant.inputs?.appId !== value.manifest.metadata.id ||
                  !resources?.directories?.some(
                    (d) =>
                      d.id === grant.inputs?.directory &&
                      directoryAllows(d, grant.id.slice(5)),
                  ))
              )
                return "File capabilities must restrict appId and directory to an app-local folder with suitable access";
              if (
                (grant.id === "core.currency-get" ||
                  grant.id === "points.payout-rules" ||
                  grant.id === "points.payout-state" ||
                  grant.id === "core.currency-spend") &&
                (grant.inputs?.appId !== value.manifest.metadata.id ||
                  !resources?.currencies?.some(
                    (c) =>
                      c.id === grant.inputs?.currency &&
                      c.platform === grant.inputs?.platform &&
                      "$" + c.accountSetting === grant.inputs?.accountId &&
                      (grant.id !== "points.payout-state" ||
                        c.earn.some(
                          (policy) => policy.type === grant.inputs?.rule,
                        )),
                  ))
              )
                return grant.id === "points.payout-state"
                  ? "Pin the payout rule to this app, a declared earning policy and its currency account."
                  : "Pin the currency to this app and its declared channel setting.";
              if (
                grant.id === "core.view-query" &&
                (grant.inputs?.appId !== value.manifest.metadata.id ||
                  !value.manifest.settings?.some(
                    (f) => f.type === "view" && f.key === grant.inputs?.slot,
                  ))
              )
                return "Pin this app ID and a declared read-only view.";
              if (
                grant.id === "points.reserve" ||
                grant.id === "points.settle"
              ) {
                if (
                  grant.inputs?.appId !== value.manifest.metadata.id ||
                  typeof grant.inputs?.definition !== "string" ||
                  !resources?.sharedBalances?.includes(grant.inputs.definition)
                )
                  return "Reservations require this app ID and a specific points definition";
              }
              if (
                (grant.id === "core.community-action" ||
                  grant.id === "core.community-timer") &&
                (grant.inputs?.appId !== value.manifest.metadata.id ||
                  !value.manifest.settings?.some(
                    (field) =>
                      field.key === grant.inputs?.slot &&
                      field.type ===
                        (grant.id === "core.community-action"
                          ? "action"
                          : "timer"),
                  ))
              )
                return "Action and timer capabilities must restrict appId and slot to an app-local declaration";
              if (
                grant.id === "core.community-settings" &&
                grant.inputs?.appId !== value.manifest.metadata.id
              )
                return "Settings capabilities must restrict appId to this app";
              if (
                grant.id === "core.community-request" &&
                (grant.inputs?.appId !== value.manifest.metadata.id ||
                  typeof grant.inputs?.requestId !== "string" ||
                  (value.manifest.resources?.hue?.requestId !==
                    grant.inputs.requestId &&
                    !value.manifest.requests?.some(
                      (request) => request.id === grant.inputs?.requestId,
                    )))
              )
                return "Request capabilities must restrict appId and requestId to an app-local declaration";
              if (
                grant.id === "core.collection-transaction" &&
                (grant.inputs?.appId !== value.manifest.metadata.id ||
                  typeof grant.inputs?.definition !== "string" ||
                  !resources?.sharedBalances?.includes(
                    grant.inputs.definition,
                  ) ||
                  typeof grant.inputs.namespace !== "string" ||
                  !resources.jobNamespaces.includes(grant.inputs.namespace))
              )
                return "Pin the reservation owner, balance definition and job namespace to this app";
              if (
                grant.id === "core.collection-query" ||
                grant.id === "core.collection-transaction" ||
                grant.id === "core.collection-batch" ||
                grant.id === "core.viewer-batch" ||
                grant.id === "core.collection-get" ||
                grant.id === "core.collection-list" ||
                grant.id === "core.collection-mutate"
              ) {
                const collection = grant.inputs?.collection;
                if (
                  typeof collection !== "string" ||
                  !resources?.collections.includes(collection)
                )
                  return "Collection capabilities must restrict inputs.collection to a declared namespace";
              }
              if (
                grant.id === "core.job-list" ||
                grant.id === "core.job-schedule" ||
                grant.id === "core.job-cancel"
              ) {
                const namespace = grant.inputs?.namespace;
                if (
                  typeof namespace !== "string" ||
                  !resources?.jobNamespaces.includes(namespace)
                )
                  return "Job capabilities must restrict inputs.namespace to a declared namespace";
              }
            }
        }
      for (const field of value.manifest.settings ?? []) {
        if (field.type !== "observe") continue;
        const handler = value.automations?.definitions.find(
          (a) => a.id === field.actionId,
        );
        if (!handler || !canRunManuallyWithoutArguments(handler))
          return "Observers require a packaged, enabled manual handler without required caller arguments.";
      }
      const manualIds = new Set(
        value.automations?.definitions
          .filter(canRunManuallyWithoutArguments)
          .map((action) => action.id) ?? [],
      );
      for (const plugin of value.plugins) {
        parsePluginManifest(plugin);
        const expected = projectCatalog(
          value.manifest,
          assetPayloads,
          (componentId) => {
            const component = plugin.components.find(
              (item) => item.id === componentId,
            );
            if (!component?.html)
              throw new Error("Missing compiled HTML for " + componentId);
            return component.html;
          },
        );
        if (!equalPluginManifest(expected, plugin))
          return "Component catalog, sources, controls and assets must match the manifest";
        for (const source of plugin.sources) {
          if (
            source.kind === "connected" &&
            source.account &&
            !value.manifest.settings?.some(
              (field) =>
                field.type === "account" &&
                field.key === source.account &&
                field.provider === source.provider,
            )
          )
            return "Connected sources must use a declared account setting";
          if (
            source.kind === "poll" &&
            source.auth &&
            (source.auth.appId !== value.manifest.metadata.id ||
              !value.manifest.settings?.some(
                (field) =>
                  field.type === "secret" &&
                  field.key === source.auth!.settingKey,
              ))
          )
            return "Authenticated sources must reference this app's declared secret settings";
        }
        if (
          plugin.controls?.some((control) => !manualIds.has(control.actionId))
        )
          return "Owner controls must reference a packaged action with an enabled manual trigger and no required caller arguments";
      }
      return true;
    } catch (error) {
      return error instanceof Error
        ? error.message
        : "Invalid compiled community app";
    }
  }),
);
export type CompiledCommunityApp = typeof CompiledCommunityAppSchema.Type;

const byteLength = (value: string) =>
  new TextEncoder().encode(value).byteLength;
const bundleMetadata = (manifest: CommunityAppManifest) => ({
  name: manifest.metadata.name,
  author: manifest.metadata.author,
  version: manifest.metadata.version,
  description: manifest.metadata.description ?? "",
});
export const parseCommunityAppManifest = Schema.decodeUnknownSync(
  CommunityAppManifestSchema,
  { onExcessProperty: "error" },
);
export const parseCompiledCommunityApp = Schema.decodeUnknownSync(
  CompiledCommunityAppSchema,
  { onExcessProperty: "error" },
);
const parseDefinition = Schema.decodeUnknownSync(
  CommunityActionDefinitionSchema,
  {
    onExcessProperty: "error",
  },
);

function object(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`${name} must be a JSON object`);
  return value as Record<string, unknown>;
}

type ReadSource = (name: unknown, extensions: readonly string[]) => string;
function referencePath(name: unknown, extensions: readonly string[]): string {
  if (
    typeof name !== "string" ||
    !validCommunityAppPath(name) ||
    !extensions.some((extension) => name.endsWith(extension))
  )
    throw new Error(
      `Expected a portable ${extensions.join(" or ")} source path`,
    );
  return name;
}
/** Both the browser compiler and Live derive a route from the same pair. */
export function pluginWebhookKey(pluginId: string, sourceId: string) {
  return JSON.stringify([pluginId, sourceId]);
}

export async function webhookRoutes(manifest: CommunityAppManifest) {
  const routes = new Map<string, string>();
  await Promise.all(
    Object.entries(manifest.sources ?? {}).map(async ([alias, source]) => {
      if (source.kind !== "webhook") return;
      const key = pluginWebhookKey(manifest.metadata.id, alias);
      const digest = await pluginAssetHash(new TextEncoder().encode(key));
      routes.set("webhook:" + alias, "wh_" + digest.slice(0, 32));
    }),
  );
  return routes;
}

function resolveActionSource(
  name: string,
  read: ReadSource,
  assets?: ReadonlyMap<string, PluginAsset>,
  id?: string,
  routes?: ReadonlyMap<string, string>,
) {
  const action = object(JSON.parse(read(name, [".json"])), name);
  if (routes && Array.isArray(action.triggers)) {
    for (const raw of action.triggers) {
      const trigger = object(raw, name + " trigger");
      if (
        trigger.type !== "event" ||
        typeof trigger.source !== "string" ||
        !trigger.source.startsWith("webhook:")
      )
        continue;
      const route = routes.get(trigger.source);
      if (!route)
        throw new Error(
          "Unknown webhook source " +
            trigger.source +
            ". Declare a webhook in manifest sources.",
        );
      trigger.source = route;
    }
  }
  if (!Array.isArray(action.steps))
    throw new Error(`${name} must declare steps`);
  const steps = action.steps.map((value: unknown) => {
    const step = object(value, `${name} step`);
    if (
      step.type === "audio" &&
      step.operation &&
      typeof step.operation === "object" &&
      "type" in step.operation &&
      step.operation.type === "sound"
    ) {
      const operation = object(step.operation, "audio operation");
      const { asset: alias, ...rest } = operation;
      if (typeof alias !== "string" || Object.hasOwn(rest, "assetId"))
        throw new Error(
          "Use a declared audio asset alias for sound operations",
        );
      const asset = assets?.get(alias);
      if (assets && !asset?.mime.startsWith("audio/"))
        throw new Error("Sound must reference a declared audio asset");
      return {
        ...step,
        operation: {
          ...rest,
          assetId: asset ? `sound_${asset.hash}` : alias,
        },
      };
    }
    if (step.type !== "script") return step;
    if (Object.hasOwn(step, "source"))
      throw new Error(
        `${name}: use sourceFile instead of inline script source`,
      );
    const { sourceFile, ...rest } = step;
    return { ...rest, source: read(sourceFile, [".js"]) };
  });
  if (id && action.id !== undefined && id !== action.id)
    throw new Error(name + ": action id differs from the manifest");
  return { ...action, id, steps };
}
type HtmlSource = Extract<
  NonNullable<CommunityAppManifest["components"]>[string],
  { entry: string }
>;
function buildHtml({ entry, script, style }: HtmlSource, read: ReadSource) {
  let html = read(entry, [".html"]);
  if (style) {
    const css = read(style, [".css"]);
    if (/<\/style/i.test(css))
      throw new Error(style + ": style source contains a closing style tag");
    html += "\n<style>\n" + css + "\n</style>";
  }
  if (script) {
    const js = read(script, [".js"]);
    if (/<\/script/i.test(js))
      throw new Error(script + ": script source contains a closing script tag");
    html += "\n<script>\n" + js + "\n</script>";
  }
  return html;
}
function projectCatalog(
  manifest: CommunityAppManifest,
  assets: readonly PluginAsset[],
  getHtml: (id: string, source: HtmlSource) => string,
): PluginManifest {
  const { id, name, version, description } = manifest.metadata;
  const components = Object.entries(manifest.components ?? {}).map(
    ([componentId, { sample: _sample, ...component }]) => {
      if ("template" in component) return { id: componentId, ...component };
      const {
        entry: _entry,
        script: _script,
        style: _style,
        assets: aliases,
        ...rest
      } = component;
      const html = getHtml(componentId, component);
      const refs = aliases?.map((alias) => {
        const asset = assets.find((a) => a.path === manifest.assets?.[alias]);
        if (!asset) throw new Error("Unknown asset " + alias);
        return {
          path: alias,
          mime: asset.mime,
          hash: asset.hash,
          bytes: asset.bytes,
        };
      });
      return {
        id: componentId,
        ...rest,
        ...(Object.values(component.inputs ?? {}).some((key) => {
          const source = manifest.sources?.[key];
          return source?.kind === "connected" && source.topic === "chat";
        })
          ? { chatAssets: true }
          : {}),
        ...(manifest.resources?.media?.some((m) => m.display)
          ? { mediaAppId: id }
          : {}),
        html,
        ...(refs?.length ? { assets: refs } : {}),
      };
    },
  );
  return parsePluginManifest({
    apiVersion: 1,
    id,
    name,
    version,
    ...(description ? { description } : {}),
    ...(manifest.controls ? { controls: manifest.controls } : {}),
    components,
    sources: Object.entries(manifest.sources ?? {}).map(
      ([sourceId, source]) => ({ id: sourceId, ...source }),
    ),
  });
}

/** Local template asset IDs are stable inside the package. Studio remaps them on copy. */
export function templateAssetId(manifest: CommunityAppManifest, alias: string) {
  const index = Object.keys(manifest.assets ?? {})
    .sort()
    .indexOf(alias);
  if (index < 0) throw new Error("Unknown template asset " + alias);
  return "00000000-0000-4000-8000-" + String(index + 1).padStart(12, "0");
}
function resolveTemplate(
  file: string,
  read: ReadSource,
  manifest: CommunityAppManifest,
  plugin?: PluginManifest,
): Overlay {
  const template = object(JSON.parse(read(file, [".json"])), file);
  if (!Array.isArray(template.layers))
    throw new Error(file + ": expected overlay layers");
  const asset = (alias: string, kind: string) => {
    const path = manifest.assets?.[alias];
    if (!path || !communityAssetMime(path)?.startsWith(kind + "/"))
      throw new Error(file + ": expected " + kind + " asset " + alias);
    return templateAssetId(manifest, alias);
  };
  const layers = template.layers.map((value: unknown) => {
    const item = object(value, file + " layer");
    if (item.kind === "plugin") {
      const ref = object(item.plugin, file + " component reference");
      if (
        !plugin ||
        typeof ref.componentId !== "string" ||
        Object.keys(ref).length !== 1
      )
        throw new Error("Reference a package component by componentId");
      item.plugin = {
        componentId: ref.componentId,
        manifest: pluginSnapshot(plugin, ref.componentId),
      };
    }
    if (typeof item.source === "string" && item.source.startsWith("asset:"))
      item.source = "asset:" + asset(item.source.slice(6), "image");
    if (typeof item.fontAsset === "string")
      item.fontAsset = asset(item.fontAsset, "font");
    return item;
  });
  return validateOverlay({ ...template, layers });
}

/** Folder and ZIP intake enumerate the same explicit dependencies without running author code. */
export function communityAppSourceReferences(
  manifest: CommunityAppManifest,
  definitions: ReadonlyMap<string, CommunityAppFile>,
): readonly string[] {
  const parsed = parseCommunityAppManifest(manifest);
  const actions = Object.values(parsed.actions ?? {});
  const references = new Set([
    "stream3.app.json",
    ...actions,
    ...Object.values(parsed.templates ?? {}),
    ...(parsed.readme ? [parsed.readme] : []),
    ...Object.values(parsed.assets ?? {}),
  ]);
  const read: ReadSource = (input, extensions) => {
    const name = referencePath(input, extensions);
    references.add(name);
    if (!actions.includes(name)) return "";
    const content = definitions.get(name);
    if (content === undefined) throw new Error("Missing app file: " + name);
    return communitySourceText(content);
  };
  for (const name of actions) resolveActionSource(name, read);
  const managed = parsed.companion?.managed;
  if (managed?.runtime === "node") read(managed.entry, [".mjs"]);
  for (const component of Object.values(parsed.components ?? {})) {
    if (component.sample) read(component.sample, [".json"]);
    if (!("entry" in component)) continue;
    read(component.entry, [".html"]);
    if (component.style) read(component.style, [".css"]);
    if (component.script) read(component.script, [".js"]);
  }
  return [...references];
}

const validatedSource = Symbol("compiled package");
export type CompiledCommunityAppSource = {
  readonly [validatedSource]: true;
  readonly app: CompiledCommunityApp;
  readonly files: ReadonlyMap<string, CommunityAppFile>;
};

/** Resolve data and source files without evaluating package code or touching the filesystem. */
export async function compileCommunityApp(
  files: ReadonlyMap<string, CommunityAppFile>,
): Promise<CompiledCommunityAppSource> {
  if (files.size > communityAppLimits.files)
    throw new Error("App exceeds 256 files");
  let bytes = 0;
  let assetBytes = 0;
  const names = new Set<string>();
  for (const [name, content] of files) {
    if (!validCommunityAppPath(name))
      throw new Error(`Invalid app file path: ${name}`);
    if (names.has(name.toLowerCase()))
      throw new Error(`Duplicate app file path: ${name}`);
    names.add(name.toLowerCase());
    const size =
      typeof content === "string" ? byteLength(content) : content.byteLength;
    if (communityAssetMime(name)) {
      assetBytes += size;
      if (
        size > communityAppLimits.assetBytes ||
        assetBytes > communityAppLimits.assetsBytes
      )
        throw new Error("App assets exceed their byte limits");
    } else bytes += size;
    if (bytes > communityAppLimits.sourceBytes)
      throw new Error("App source exceeds 2 MiB");
  }
  files = new Map(
    [...files].map(([name, content]) => [
      name,
      typeof content === "string" ? content : Uint8Array.from(content),
    ]),
  );
  const read = (name: unknown, extensions: readonly string[]) => {
    const path = referencePath(name, extensions);
    const content = files.get(path);
    if (content === undefined) throw new Error(`Missing app file: ${path}`);
    return communitySourceText(content);
  };
  const manifestText = read("stream3.app.json", [".json"]);
  if (byteLength(manifestText) > communityAppLimits.manifestBytes)
    throw new Error("App manifest exceeds 64 KiB");
  const manifest = parseCommunityAppManifest(JSON.parse(manifestText));
  const assets: CommunityAssetPayload[] = [];
  for (const path of Object.values(manifest.assets ?? {})) {
    const content = files.get(path);
    if (content === undefined) throw new Error(`Missing app asset: ${path}`);
    const bytes =
      typeof content === "string" ? new TextEncoder().encode(content) : content;
    const mime = communityAssetMime(path)!;
    validatePluginMedia(bytes, mime);
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 8192)
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    assets.push(
      Schema.decodeUnknownSync(CommunityAssetPayloadSchema)({
        path,
        hash: await pluginAssetHash(bytes),
        mime,
        bytes: bytes.byteLength,
        data: btoa(binary),
      }),
    );
  }
  const references = assets.map(({ data: _data, ...asset }) => asset);
  const byAlias = new Map(
    Object.entries(manifest.assets ?? {}).map(([alias, path]) => [
      alias,
      references.find((a) => a.path === path)!,
    ]),
  );
  const routes = await webhookRoutes(manifest);
  const definitions = Object.entries(manifest.actions ?? {}).map(
    ([id, name]) => {
      try {
        return parseDefinition(
          resolveActionSource(name, read, byAlias, id, routes),
        );
      } catch (error) {
        throw new Error(
          name +
            ": " +
            (error instanceof Error ? error.message : "Invalid action"),
        );
      }
    },
  );
  const plugins = hasCatalog(manifest)
    ? [
        projectCatalog(manifest, references, (_, source) =>
          buildHtml(source, read),
        ),
      ]
    : [];
  const templates = Object.entries(manifest.templates ?? {}).map(
    ([id, file]) => ({
      id,
      overlay: resolveTemplate(file, read, manifest, plugins[0]),
    }),
  );
  const samples = Object.fromEntries(
    Object.entries(manifest.components ?? {}).flatMap(([id, component]) => {
      if (!component.sample) return [];
      const data = read(component.sample, [".json"]);
      try {
        return [[id, JSON.parse(data)]];
      } catch {
        throw new Error(component.sample + ": invalid JSON sample");
      }
    }),
  );
  const managed = manifest.companion?.managed;
  const managedSource =
    managed?.runtime === "node" ? read(managed.entry, [".mjs"]) : undefined;
  if (
    managedSource !== undefined &&
    (await pluginAssetHash(new TextEncoder().encode(managedSource))) !==
      managed?.sha256
  )
    throw new Error(
      "Managed companion SHA-256 does not match the declared JavaScript",
    );
  const app = parseCompiledCommunityApp({
    manifest,
    ...(managedSource !== undefined ? { managedSource } : {}),
    ...(Object.keys(samples).length ? { samples } : {}),
    ...(templates.length ? { templates } : {}),
    ...(assets.length ? { assets } : {}),
    ...(manifest.readme
      ? { readme: read(manifest.readme, [".md", ".txt"]) }
      : {}),
    automations: definitions.length
      ? {
          format: "stream3.automations",
          version: 1,
          metadata: bundleMetadata(manifest),
          definitions,
        }
      : null,
    plugins,
  });
  const declared = communityAppSourceReferences(manifest, files);
  if (declared.some((name) => name.endsWith("/stream3.app.json")))
    throw new Error("Only the package root may contain stream3.app.json");
  return {
    [validatedSource]: true,
    app,
    files: new Map(declared.map((path) => [path, files.get(path)!])),
  };
}

/** The installer, consent gate and offline inspector share this summary. */
/** Execution environments are derived from reviewed code, never publisher claims. */
export function communityExecution(app: CompiledCommunityApp) {
  const declarative = new Set<string>();
  const quickjs: { action: string; step: number; operations: string[] }[] = [];
  for (const action of app.automations?.definitions ?? []) {
    for (const [index, step] of action.steps.entries()) {
      if (step.type === "script")
        quickjs.push({
          action: action.id,
          step: index + 1,
          operations: [
            ...new Set(step.capabilities.operations.map((grant) => grant.id)),
          ],
        });
      else declarative.add(action.id);
    }
  }
  const browser = Object.entries(app.manifest.components ?? {}).flatMap(
    ([key, component]) => ("entry" in component ? [key] : []),
  );
  const program = app.manifest.companion?.managed
    ? ("managed" as const)
    : app.manifest.companion
      ? ("independent" as const)
      : null;
  return { declarative: [...declarative], quickjs, browser, program };
}

export function communityPermissions(app: CompiledCommunityApp): string[] {
  const access = new Set<string>();
  if (app.manifest.updates?.ed25519)
    access.add(
      "Publisher feed signing key · Ed25519 · " + app.manifest.updates.ed25519,
    );
  if (app.manifest.updates)
    access.add("Check for releases on request · " + app.manifest.updates.feed);
  for (const field of app.manifest.settings ?? []) {
    if (field.type === "action")
      access.add(
        "Queue the selected action · " +
          field.label +
          (field.parameters.length
            ? " · " +
              field.parameters
                .map((p) => p.key + " (" + p.type + ")")
                .join(", ")
            : ""),
      );
    if (field.type === "observe")
      access.add(
        "Observe " +
          field.outcome +
          " runs of your chosen action · " +
          field.label +
          " → " +
          field.actionId,
      );
    if (field.type === "view")
      access.add(
        "Read published rows · " + field.collection + " v" + field.version,
      );
    if (field.type === "timer")
      access.add(
        "Enable, disable or toggle the selected timer · " + field.label,
      );
  }
  for (const { overlay } of app.templates ?? [])
    for (const layer of overlay.layers) {
      if (layer.source && /^https?:/i.test(layer.source))
        access.add("Load template media from " + layer.source);
      if (layer.kind === "obs-source")
        access.add("Display source " + layer.name);
    }
  for (const plugin of app.plugins) {
    for (const control of plugin.controls ?? []) {
      for (const input of control.inputs ?? []) {
        if (input.type === "chat-message")
          access.add(
            "Use owner-selected " +
              (input.provider ?? "any platform") +
              " chat message · " +
              control.name +
              " · " +
              control.actionId,
          );
        if (input.type === "twitch-reward")
          access.add(
            "Select a manageable Twitch reward · " +
              control.name +
              " · " +
              control.actionId,
          );
        if (input.type === "dynamic")
          access.add(
            (input.table
              ? "Private table · " +
                input.table.columns.map((column) => column.label).join(", ") +
                " from "
              : "Offer choices from ") +
              input.source +
              " · " +
              control.name +
              " · " +
              control.actionId,
          );
      }
      if (control.result?.youtubeChapters)
        access.add(
          "Offer a reviewed YouTube archive chapter update from global " +
            control.result.youtubeChapters +
            " · only the owner can publish",
        );
      if (control.result)
        access.add(
          "Show private result " +
            control.result.key +
            " · " +
            control.name +
            " · " +
            control.actionId,
        );
    }
    for (const source of plugin.sources) {
      switch (source.kind) {
        case "settings":
          access.add(
            "Show app settings on the overlay · " + source.keys.join(", "),
          );
          break;
        case "connected":
          access.add(
            `Read ${source.provider} ${source.topic}${source.account ? " using " + source.account : ""}${source.window ? " · latest " + source.window + " messages, badges and moderation" + (source.emotes?.length ? " · load " + source.emotes.join(", ") + " emotes" : "") + (source.namePaint ? " · look up public viewer IDs on 7TV for name paints" : "") : ""}`,
          );
          break;
        case "automation-state":
          access.add("Read global value " + source.key);
          break;
        case "webhook":
          access.add(
            "Receive " + source.provider + " webhooks for " + source.id,
          );
          break;
        case "poll":
          access.add(
            `Read ${source.url} every ${source.intervalMs / 1000}s${source.auth ? " using " + source.auth.settingKey + " (" + source.auth.scheme + ")" : ""}`,
          );
          break;
      }
    }
    for (const component of plugin.components) {
      if (component.html === undefined) continue;
      access.add("Run sandboxed browser code for " + component.name);
      if (component.playback)
        access.add(
          "Authorize one live player for " +
            component.name +
            " to advance its displayed playlist",
        );
      for (const origin of [
        ...(component.remoteMedia?.images ?? []),
        ...(component.remoteMedia?.media ?? []),
      ])
        access.add("Load browser media directly from " + origin);
    }
  }
  const commands = app.manifest.resources?.twitchCommands;
  if (commands)
    access.add(
      "Send these exact commands as your selected Twitch broadcaster in their own channel after a message from the trusted user ID (" +
        commands.sender +
        "). Requires opt-in (" +
        commands.enabled +
        ") and account (" +
        commands.account +
        ") · " +
        commands.commands.join(" · "),
    );
  for (const model of app.manifest.resources?.models ?? [])
    if (model.publish)
      access.add(
        "Offer all rows and keys to approved readers · " +
          model.publish.name +
          " v" +
          model.publish.version +
          " · " +
          model.collection +
          " · " +
          model.fields.map((f) => f.name).join(", "),
      );
  if (app.manifest.resources?.whisper)
    access.add(
      "Whisper the saved lobby code (" +
        app.manifest.resources.whisper.code +
        ") from your selected Twitch account to viewers who type !join while your lobby is open. Acceptance does not guarantee delivery.",
    );
  if (app.manifest.resources?.hue)
    access.add(
      "Control selected Hue lights and receive selected switch events over local HTTPS · approve the bridge certificate and devices in Settings",
    );
  for (const req of app.manifest.requests ?? []) {
    const url = req.originSetting
      ? req.url.replace(
          /^https:\/\/[^/]+/i,
          "[owner-approved HTTPS origin · " + req.originSetting + "]",
        )
      : req.url;
    access.add(
      `${req.method} ${url}${req.query?.length ? " with query parameters " + req.query.join(", ") : ""}${req.secret ? " using " + req.secret.settingKey + " (" + req.secret.scheme + " in " + req.secret.location + " " + req.secret.name + ")" : ""}${req.setup ? " · owner setup " + req.setup.kind : ""}${req.bodyEncoding === "text" ? " · send plain text" : ""}${req.snapshot ? " · share concurrent snapshot reads" : ""}${req.returnHttpErrors ? " · read HTTP errors" : ""}${req.responseText ? " · read response text" : ""}${req.responseHeaders ? " · read headers " + Object.values(req.responseHeaders).join(", ") : ""}`,
    );
  }
  for (const background of app.manifest.extensions ?? [])
    access.add(
      `Run ${background.name} every ${background.intervalMs / 1000}s when started`,
    );
  for (const sound of app.manifest.resources?.sounds ?? [])
    access.add(
      "Play " +
        sound.id +
        " from " +
        sound.source +
        " " +
        sound.binding +
        " on output " +
        sound.output,
    );
  for (const source of app.manifest.resources?.media ?? [])
    access.add(
      "Image " + source.label + " (" + source.id + ") · " + imageAccess(source),
    );
  for (const dir of app.manifest.resources?.directories ?? [])
    access.add(
      "Local folder " +
        dir.label +
        " (" +
        dir.id +
        ") · " +
        directoryAccess(dir),
    );
  for (const collection of app.manifest.resources?.collections ?? [])
    access.add("Retain collection " + collection);
  for (const model of app.manifest.resources?.models ?? [])
    access.add(
      "Collection " +
        model.collection +
        " · up to " +
        (model.maxEntries ?? 150000) +
        " rows" +
        (model.ttlSeconds
          ? " · expires after " + model.ttlSeconds + " seconds"
          : " · no expiry") +
        " · " +
        model.fields
          .map(
            (f) =>
              f.name +
              " (" +
              f.type +
              (f.unique ? ", unique" : f.indexed ? ", indexed" : "") +
              ")",
          )
          .join(", "),
    );
  for (const c of app.manifest.resources?.currencies ?? []) {
    access.add(
      "Start tracking in Automations → Audience → History & loyalty to earn points.",
    );
    if (c.deliveryKey)
      access.add(
        "Live refunds queued purchases when you pause or remove a currency, switch its channel or replace its earning rules.",
      );
    access.add(
      "Local currency " +
        c.name +
        " · " +
        c.platform +
        " · " +
        (c.enrollment === "include-history"
          ? "Include past watch time only with your approval in History & loyalty"
          : "Earn from activation") +
        " · " +
        c.earn
          .map((rule) =>
            rule.type === "chat"
              ? rule.points +
                " per chat every " +
                rule.cooldownMinutes +
                " min" +
                (rule.liveOnly ? " while live" : "") +
                (rule.excludeCommands ? ", excluding commands" : "")
              : rule.points + " per " + rule.minutes + " observed min",
          )
          .join(" · ") +
        (c.deliveryKey ? " · write global overlay value " + c.deliveryKey : ""),
    );
  }
  for (const definition of app.manifest.resources?.sharedBalances ?? [])
    access.add(
      "Reserve and settle viewer points in shared balance " +
        definition +
        " for " +
        app.manifest.metadata.id,
    );
  for (const jobs of app.manifest.resources?.jobNamespaces ?? [])
    access.add("Schedule jobs in " + jobs);
  for (const action of app.automations?.definitions ?? []) {
    if (action.queuePriority === "high")
      access.add("High queue priority · " + action.name + " · " + action.queue);
    for (const trigger of action.triggers)
      if (trigger.type !== "manual")
        access.add(
          "Automatic trigger · " +
            triggerAccess(trigger) +
            " · " +
            action.name +
            " (" +
            action.id +
            ")",
        );
    for (const step of action.steps) {
      if (step.type === "script") {
        access.add("Run isolated script · " + action.name);
        for (const rule of step.capabilities.operations)
          access.add(
            `Allow ${rule.id}${rule.connectionId ? " on " + rule.connectionId : ""} · ${rule.inputs ? JSON.stringify(rule.inputs) : "all inputs"}`,
          );
        for (const rule of step.capabilities.variables)
          access.add(
            `${[rule.read ? "Read" : "", rule.write ? "Write" : ""].filter(Boolean).join(" and ")} ${rule.scope} values · ${rule.keyPrefix || "*"}`,
          );
      } else if (
        step.type !== "stop" &&
        step.type !== "delay" &&
        step.type !== "call" &&
        step.type !== "enqueue"
      ) {
        const account =
          step.type === "core" &&
          "channelId" in step.operation &&
          step.operation.type.startsWith("joystick-")
            ? " · Channel " + step.operation.channelId
            : step.type === "platform" && "accountId" in step.operation
              ? " · " +
                (
                  {
                    twitch: "Twitch",
                    kick: "Kick",
                    youtube: "YouTube",
                  } as const
                )[step.operation.provider] +
                " account " +
                step.operation.accountId
              : "";
        const target =
          (step.type === "obs" ||
            step.type === "obs-read" ||
            step.type === "obs-request") &&
          step.connectionId
            ? " on " + step.connectionId
            : "";
        access.add(
          step.type + " · " + automationStepSummary(step) + account + target,
        );
      }
    }
  }
  if (app.manifest.companion) {
    const { name, url, permissions, managed } = app.manifest.companion;
    if (managed) {
      access.add(
        `Optional managed program · ${managed.runtime === "node" ? "included JavaScript" : "separate " + managed.platform + " executable"} · ${managed.entry} ${managed.version} · SHA-256 ${managed.sha256}`,
      );
      for (const use of managed.capabilities)
        access.add("Program declares OS use · " + use);
    }
    access.add(
      `External program · ${name} · ${url ?? "bundled instructions"} · runs with your OS permissions`,
    );
    for (const permission of permissions)
      access.add(
        "Companion may run " +
          permission.actionId +
          (permission.observe ? " and observe its activity" : "") +
          " over " +
          app.manifest.companion.transport,
      );
    for (const feed of app.manifest.companion.feeds ?? [])
      access.add(
        "Companion · " +
          companionFeedSummary(feed) +
          " over " +
          app.manifest.companion.transport,
      );
  }
  return [...access].sort();
}

export function companionFeedSummary(
  feed: (typeof CompanionFeedsSchema.Type)[number],
) {
  const access = [
    feed.read && "read current value",
    feed.observe &&
      (feed.scope === "global"
        ? "observe changes with values"
        : "observe changes without values"),
    feed.delivery &&
      `receive queued writes (expires after ${feed.delivery.ttlSeconds}s)`,
  ]
    .filter(Boolean)
    .join(", ");
  return `${feed.name} · ${access} · ${feed.scope}.${feed.key} from ${feed.actionIds.join(", ")}`;
}

/** Check the publisher feed independently of any transport. */
export function parseCommunityFeed(json: string) {
  if (new TextEncoder().encode(json).length > 65536)
    throw new Error("Release feeds cannot exceed 64 KiB.");
  return Schema.decodeUnknownSync(CommunityFeedSchema)(JSON.parse(json), {
    onExcessProperty: "error",
  });
}

/** The owner and publisher see the same migration warnings before choosing a release. */
export function communityMigrationReview(
  previous: number,
  app: CompiledCommunityApp,
) {
  const next = app.manifest.settingsVersion ?? 1;
  const operations: string[] = [];
  for (let from = previous; from < next; from++) {
    const migration = app.manifest.settingsMigrations?.find(
      (m) => m.from === from,
    );
    if (!migration)
      return {
        blocked: true,
        note:
          "The package lacks a migration from settings version " + from + ".",
      };
    for (const step of migration.steps)
      operations.push(
        step.type +
          " · " +
          ("collection" in step
            ? step.collection
            : "key" in step
              ? step.key
              : step.from),
      );
  }
  if (previous > next)
    return {
      blocked: true,
      note:
        "This ZIP would downgrade settings from " +
        previous +
        " to " +
        next +
        ". Choose a compatible version.",
    };
  return {
    blocked: false,
    note:
      next === previous
        ? "Settings version " +
          next +
          " is unchanged. An older ZIP must support the current settings, stored resources and dependencies. Restoring code does not restore earlier data."
        : "Settings " +
          previous +
          " → " +
          next +
          ". " +
          operations.join(", ") +
          ". The previous settings version cannot be restored after this migration.",
  };
}
