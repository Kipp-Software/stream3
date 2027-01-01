import * as Schema from "effect/Schema";
import {
  CommunitySettingKeySchema,
  CommunitySettingsVersionSchema,
  CommunitySettingValuesSchema,
  communityFieldVisible,
  validateCommunitySetting,
  type CommunityConfiguration,
  type CommunitySetting,
} from "./settings";

const profile = Schema.Struct({
  format: Schema.Literal("stream3.settings"),
  appId: CommunitySettingKeySchema,
  schemaVersion: CommunitySettingsVersionSchema,
  values: CommunitySettingValuesSchema,
});

export const settingsProfileBytes = 34 * 1024;
const decode = Schema.decodeUnknownSync(profile, { onExcessProperty: "error" });

/** Portable edits only. Keep approval targets local even when they are text
 * settings. A package cannot include a capability by styling it as a page. */
function portableFields(configuration: CommunityConfiguration) {
  const local = new Set([
    ...(configuration.requestSetup ?? []).map((r) => r.originSetting),
    ...(configuration.media ?? []).flatMap((m) => [
      m.discord,
      m.sourceName,
      m.binding,
    ]),
  ]);
  return configuration.fields.filter(
    (field) => "layout" in field && field.layout && !local.has(field.key),
  );
}
export function exportSettingsProfile(configuration: CommunityConfiguration) {
  const { appId, schemaVersion, values } = configuration;
  const saved = portableFields(configuration).filter(
    (field) =>
      communityFieldVisible(field, values) && values[field.key] !== undefined,
  );
  return JSON.stringify({
    format: "stream3.settings",
    appId,
    schemaVersion,
    values: Object.fromEntries(
      saved.map((field) => [field.key, values[field.key]]),
    ),
  });
}

/** A partial profile overlays the saved revision. No permission or connection
 * selections can change. Review is separate from committing the draft. */
export function importSettingsProfile(
  configuration: CommunityConfiguration,
  text: string,
) {
  if (new TextEncoder().encode(text).length > settingsProfileBytes)
    throw Error("Choose a profile under 34 KiB.");
  const input = decode(JSON.parse(text));
  if (
    input.appId !== configuration.appId ||
    input.schemaVersion !== configuration.schemaVersion
  )
    throw Error("Choose a profile for this app and settings version.");
  const fields = new Map<string, CommunitySetting>(
    portableFields(configuration).map((f) => [f.key, f]),
  );
  const values = Schema.decodeUnknownSync(CommunitySettingValuesSchema)({
    ...configuration.values,
    ...input.values,
  });
  const changes: string[] = [];
  for (const [key, value] of Object.entries(input.values)) {
    const field = fields.get(key);
    if (!field || !communityFieldVisible(field, values))
      throw Error("The profile contains an unavailable field.");
    validateCommunitySetting(field, value);
    if (value !== configuration.values[key]) changes.push(field.label);
  }
  return { values, changes };
}
