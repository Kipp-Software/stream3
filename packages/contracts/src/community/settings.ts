import {
  providerAccountOperations,
  joystickOperations,
  twitchAccountOperations,
} from "../developer/developer-grant-inputs";
import { ObsConnectionIdSchema } from "../obs/obs-connections";
import { validProviderAccountId } from "../automation/account-target";
import { HueDeclarationSchema, HueApprovalSchema } from "./hue";
import * as Schema from "effect/Schema";
import { CommunityMediaListSchema, ImageUploadApprovalsSchema } from "./media";
import { CommunityDirectoryBindingsSchema } from "./directories";
import { AutomationValueSchema } from "../automation/automation-value";
import { storageOperationSchemas } from "../automation/automation-storage";
import type { AutomationDefinition } from "../automation/automation";

/** The built-in target shares its operation ID with the Developer API. */
export const productionAccessId = "native";
const key = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9_.-]{0,79}$/u),
  Schema.makeFilter(
    (value) =>
      !["constructor", "prototype"].includes(value) || "Reserved setting key",
  ),
);
export { key as CommunitySettingKeySchema };
const label = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(120),
);
const string = Schema.String.check(Schema.isMaxLength(2000));
const common = {
  key,
  label,
  description: Schema.optional(string),
  required: Schema.optional(Schema.Boolean),
};
export const CommunityPropertySchema = Schema.Union([
  Schema.Struct({
    ...common,
    type: Schema.Literal("text"),
    default: Schema.optional(string),
    minLength: Schema.optional(
      Schema.Number.check(
        Schema.isInt(),
        Schema.isBetween({ minimum: 0, maximum: 2000 }),
      ),
    ),
    maxLength: Schema.optional(
      Schema.Number.check(
        Schema.isInt(),
        Schema.isBetween({ minimum: 0, maximum: 2000 }),
      ),
    ),
  }),
  Schema.Struct({
    ...common,
    type: Schema.Literal("number"),
    default: Schema.optional(Schema.Number),
    minimum: Schema.optional(Schema.Number),
    maximum: Schema.optional(Schema.Number),
    integer: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({
    ...common,
    type: Schema.Literal("boolean"),
    default: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({
    ...common,
    type: Schema.Literal("choice"),
    options: Schema.Array(Schema.Struct({ value: string, label })).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(40),
    ),
    default: Schema.optional(string),
  }),
]);
const presentation = {
  group: Schema.optional(label),
  // Layout affects only the operator form. Bindings and credentials stay
  // outside switchable pages regardless of any surrounding conditions.
  layout: Schema.optional(
    Schema.Struct({
      page: Schema.String.check(
        Schema.isMaxLength(40),
        Schema.isPattern(/^\S(?:[^\r\n]*\S)?$/u),
      ),
      columns: Schema.optional(Schema.Literals([1, 2, 3])),
      accent: Schema.optional(
        Schema.String.check(Schema.isPattern(/^#[\da-f]{6}$/iu)),
      ),
    }),
  ),
  display: Schema.optional(Schema.Literal(true)),
  visibleWhen: Schema.optional(
    Schema.Struct({
      key,
      equals: Schema.Union([
        string,
        Schema.Number.check(Schema.isFinite()),
        Schema.Boolean,
      ]),
    }),
  ),
};
// Conditions apply only to scalar setup values. A package cannot hide
// credentials, connected accounts, permission targets or overlay properties.
export const CommunityScalarSettingSchema = Schema.Union([
  Schema.Struct({
    ...CommunityPropertySchema.members[0].fields,
    ...presentation,
    editor: Schema.optional(Schema.Literals(["date", "time", "multiline"])),
  }),
  Schema.Struct({
    ...CommunityPropertySchema.members[1].fields,
    ...presentation,
    editor: Schema.optional(Schema.Literal("slider")),
  }),
  Schema.Struct({
    ...CommunityPropertySchema.members[2].fields,
    ...presentation,
  }),
  Schema.Struct({
    ...CommunityPropertySchema.members[3].fields,
    ...presentation,
  }),
]);
const binding = { ...common, group: presentation.group };
const colorFields = {
  ...common,
  type: Schema.Literal("color"),
  default: Schema.optional(string),
};
const assetFields = {
  ...common,
  type: Schema.Literal("asset"),
  aliases: Schema.Array(key).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(32),
  ),
  default: Schema.optional(key),
};
const rowField = Schema.Union([
  ...CommunityPropertySchema.members,
  Schema.Struct(colorFields),
  Schema.Struct(assetFields),
]);
const groupRows = Schema.Array(
  Schema.Record(
    key,
    Schema.Union([
      string,
      Schema.Number.check(Schema.isFinite()),
      Schema.Boolean,
    ]),
  ),
).check(Schema.isMaxLength(20));
export const CommunitySettingSchema = Schema.Union([
  ...CommunityScalarSettingSchema.members,
  Schema.Struct({ ...binding, type: Schema.Literal("stream-deck-key") }),
  Schema.Struct({ ...colorFields, ...presentation }),
  Schema.Struct({ ...assetFields, ...presentation }),
  Schema.Struct({
    ...common,
    ...presentation,
    type: Schema.Literal("repeat"),
    fields: Schema.Array(rowField).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(8),
    ),
    minRows: Schema.optional(
      Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 20 })),
    ),
    maxRows: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 })),
    rows: Schema.optional(groupRows),
  }),
  Schema.Struct({
    ...binding,
    type: Schema.Literal("account"),
    provider: Schema.Literals(["twitch", "youtube", "kick"]),
  }),
  Schema.Struct({
    ...binding,
    type: Schema.Literal("connection"),
    provider: Schema.Literals(["obs", "discord", "audio"]),
  }),
  Schema.Struct({
    ...binding,
    type: Schema.Literal("scene"),
    connection: key,
  }),
  Schema.Struct({
    ...binding,
    type: Schema.Literal("source"),
    sources: Schema.Array(string).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(40),
    ),
  }),
  Schema.Struct({ ...binding, type: Schema.Literal("secret") }),
  Schema.Struct({
    ...binding,
    type: Schema.Literal("action"),
    parameters: Schema.Array(CommunityPropertySchema).check(
      Schema.isMaxLength(12),
    ),
  }),
  Schema.Struct({ ...binding, type: Schema.Literal("timer") }),
  Schema.Struct({
    ...binding,
    type: Schema.Literal("observe"),
    actionId: Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(100),
    ),
    outcome: Schema.Literals([
      "completed",
      "failed",
      "cancelled",
      "interrupted",
    ]),
  }),
  Schema.Struct({
    ...binding,
    type: Schema.Literal("view"),
    collection: Schema.String.check(
      Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/u),
    ),
    version: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 })),
  }),
]);
export type CommunitySetting = typeof CommunitySettingSchema.Type;
/** Top-level settings, row fields and action parameters share the same possible values. */
function validateFieldDefinition(field: CommunitySetting) {
  if (
    field.type === "number" &&
    field.editor === "slider" &&
    (field.minimum === undefined ||
      field.maximum === undefined ||
      field.minimum >= field.maximum ||
      field.default === undefined ||
      !Number.isFinite(field.minimum) ||
      !Number.isFinite(field.maximum))
  )
    throw new Error("A slider needs a default and a finite increasing range");
  if (
    field.type === "asset" &&
    new Set(field.aliases).size !== field.aliases.length
  )
    throw new Error("Choose each asset once");
  if (
    field.type === "number" &&
    field.minimum !== undefined &&
    field.maximum !== undefined &&
    (field.minimum > field.maximum ||
      (field.integer && Math.ceil(field.minimum) > Math.floor(field.maximum)))
  )
    throw new Error("Choose a range containing at least one allowed number");
  if (field.type === "text" && field.required && field.maxLength === 0)
    throw new Error("Required text must allow at least one character");
  if (
    field.type === "text" &&
    (field.minLength ?? 0) > (field.maxLength ?? 2000)
  )
    throw new Error("Minimum length exceeds maximum");
  if (
    field.type === "choice" &&
    (field.options.some((option) => option.value === "") ||
      new Set(field.options.map((option) => option.value)).size !==
        field.options.length)
  )
    throw new Error("Choice values must be unique and nonempty");
  if (
    field.type === "source" &&
    (field.sources.includes("") ||
      new Set(field.sources).size !== field.sources.length)
  )
    throw new Error("Source IDs must be unique and nonempty");
  if ("default" in field && field.default !== undefined)
    validateCommunitySetting(field, field.default);
}
export const CommunitySettingsSchema = Schema.Array(
  CommunitySettingSchema,
).check(
  Schema.isMaxLength(40),
  Schema.makeFilter((fields) => {
    if (new Set(fields.map((field) => field.key)).size !== fields.length)
      return "Setting keys must be unique";
    const accents = new Map<string, string>();
    try {
      for (const field of fields) {
        validateFieldDefinition(field);
        if ("layout" in field && field.layout?.accent) {
          const { page, accent } = field.layout;
          const previous = accents.get(page);
          if (previous && previous !== accent.toLowerCase())
            return "Choose one accent color per settings page";
          accents.set(page, accent.toLowerCase());
        }
        if (field.type === "repeat") {
          if ((field.minRows ?? 0) > field.maxRows)
            return "Check the row count";
          if (
            new Set(field.fields.map((f) => f.key)).size !== field.fields.length
          )
            return "Repeated field keys must be unique";
          for (const member of field.fields) validateFieldDefinition(member);
          if (field.rows)
            validateCommunitySetting(field, JSON.stringify(field.rows));
        }
        if (field.type === "action") {
          if (
            new Set(field.parameters.map((p) => p.key)).size !==
            field.parameters.length
          )
            return "Action parameter keys must be unique";
          for (const p of field.parameters) {
            if (p.default !== undefined)
              return "Pass action parameters explicitly";
            validateFieldDefinition(p);
          }
        }
        if ("visibleWhen" in field && field.visibleWhen) {
          const { key, equals } = field.visibleWhen;
          const parent = fields.find((item) => item.key === key);
          if (
            !parent ||
            parent === field ||
            !["number", "boolean", "text", "choice"].includes(parent.type) ||
            ("visibleWhen" in parent && parent.visibleWhen)
          )
            return "Show a field only from a different, always visible scalar setting";
          validateCommunitySetting(parent, equals);
        }
        if (
          field.type === "scene" &&
          !fields.some(
            (item) =>
              item.type === "connection" &&
              item.provider === "obs" &&
              item.key === field.connection,
          )
        )
          return "Scene selection requires a declared production access setting";
      }
      return true;
    } catch (error) {
      return error instanceof Error ? error.message : "Invalid settings";
    }
  }),
);
export const CommunitySettingValuesSchema = Schema.Record(
  key,
  Schema.Union([
    Schema.String.check(Schema.isMaxLength(8000)),
    Schema.Number.check(Schema.isFinite()),
    Schema.Boolean,
  ]),
).check(
  Schema.makeFilter(
    (values) =>
      (Object.keys(values).length <= 40 &&
        new TextEncoder().encode(JSON.stringify(values)).length <= 32768) ||
      "Settings exceed 40 fields or 32 KiB",
  ),
);
export type CommunitySettingValues = typeof CommunitySettingValuesSchema.Type;
export type CommunityRow = Record<string, string | number | boolean>;
export function communityMinimumRows(
  field: Extract<CommunitySetting, { type: "repeat" }>,
) {
  return Math.max(field.minRows ?? 0, field.required ? 1 : 0);
}
export function communityRows(
  field: Extract<CommunitySetting, { type: "repeat" }>,
  value: unknown,
): CommunityRow[] {
  if (value !== undefined && (typeof value !== "string" || value.length > 8000))
    throw new Error("Group exceeds 8,000 characters");
  const rows =
    value === undefined
      ? (field.rows ?? [])
      : Schema.decodeUnknownSync(groupRows)(JSON.parse(value));
  const defaults = communitySettingDefaults(field.fields);
  return rows.map((row) => ({ ...defaults, ...row }));
}
/** Explicit publication of presentation values. Never pass a connection,
 * credential, action binding or unrelated field through a component. */
export function displayCommunitySettings(
  fields: readonly CommunitySetting[],
  values: CommunitySettingValues,
  keys: readonly string[],
) {
  values = effectiveCommunitySettings(fields, values);
  const result: Record<string, string | number | boolean | CommunityRow[]> = {};
  for (const name of keys) {
    const field = fields.find((f) => f.key === name);
    if (!field || !("display" in field) || !field.display)
      throw new Error("This setting is unavailable to the display");
    if (!communityFieldVisible(field, values)) continue;
    const value = values[name];
    if (value !== undefined) {
      validateCommunitySetting(field, value);
      result[name] =
        field.type === "repeat" ? communityRows(field, value) : value;
    }
  }
  return result;
}
export function communityFieldVisible(
  field: CommunitySetting,
  values: CommunitySettingValues,
) {
  return (
    !("visibleWhen" in field && field.visibleWhen) ||
    values[field.visibleWhen.key] === field.visibleWhen.equals
  );
}
export function validateCommunitySetting(
  field: CommunitySetting,
  value: string | number | boolean,
) {
  const invalid = () => {
    throw new Error(`Invalid value for ${field.label}`);
  };
  switch (field.type) {
    case "repeat": {
      const rows = communityRows(field, value);
      if (
        rows.length < communityMinimumRows(field) ||
        rows.length > field.maxRows
      )
        throw new Error("Check the number of rows in " + field.label);
      for (const [index, row] of rows.entries()) {
        try {
          validateCommunitySettings(field.fields, row);
        } catch (error) {
          throw new Error(
            field.label +
              " · row " +
              (index + 1) +
              " · " +
              (error instanceof Error ? error.message : "Check this row"),
          );
        }
      }
      break;
    }
    case "stream-deck-key": {
      if (typeof value !== "string" || value.length > 1300) return invalid();
      let parsed: unknown;
      try {
        parsed = JSON.parse(value);
      } catch {
        return invalid();
      }
      if (
        !Array.isArray(parsed) ||
        parsed.length !== 2 ||
        parsed.some(
          (id) => typeof id !== "string" || !id.trim() || id.length > 100,
        )
      )
        invalid();
      break;
    }
    case "asset":
      if (typeof value !== "string" || !field.aliases.includes(value))
        invalid();
      break;
    case "color":
      if (
        typeof value !== "string" ||
        !/^#[0-9a-f]{6}([0-9a-f]{2})?$|^transparent$/i.test(value)
      )
        invalid();
      break;
    case "number":
      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        (field.integer && !Number.isInteger(value)) ||
        value < (field.minimum ?? -Infinity) ||
        value > (field.maximum ?? Infinity)
      )
        invalid();
      break;
    case "boolean":
      if (typeof value !== "boolean") invalid();
      break;
    case "text":
      if (
        typeof value !== "string" ||
        value.length < (field.minLength ?? 0) ||
        value.length > (field.maxLength ?? 2000)
      )
        invalid();
      if (
        value !== "" &&
        field.editor === "time" &&
        !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(value))
      )
        throw new Error("Enter a 24-hour time in HH:mm");
      if (value !== "" && field.editor === "date") {
        const iso = String(value);
        const day = new Date(iso + "T00:00:00Z");
        if (
          !/^\d{4}-\d\d-\d\d$/.test(iso) ||
          iso.startsWith("0000") ||
          !Number.isFinite(day.valueOf()) ||
          day.toISOString().slice(0, 10) !== iso
        )
          throw new Error("Enter a calendar date in YYYY-MM-DD");
      }
      break;
    case "choice":
      if (!field.options.some((option) => option.value === value)) invalid();
      break;
    case "source":
      if (typeof value !== "string" || !field.sources.includes(value))
        invalid();
      break;
    case "action":
    case "observe":
    case "view":
    case "timer":
      if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value)) invalid();
      break;
    case "account":
    case "connection":
    case "scene":
    case "secret":
      if (typeof value !== "string" || value.length > 2000) invalid();
      break;
  }
  if (field.required && value === "") invalid();
}
export function communitySettingDefaults(
  fields: readonly CommunitySetting[],
): CommunitySettingValues {
  return Object.fromEntries(
    fields.flatMap((field) =>
      field.type === "repeat" && field.rows
        ? [[field.key, JSON.stringify(field.rows)]]
        : "default" in field && field.default !== undefined
          ? [[field.key, field.default]]
          : [],
    ),
  );
}
/** Clearing a defaulted field restores its declared initial value. */
export function effectiveCommunitySettings(
  fields: readonly CommunitySetting[],
  values: CommunitySettingValues,
): CommunitySettingValues {
  return { ...communitySettingDefaults(fields), ...values };
}
export function validateCommunitySettings(
  fields: readonly CommunitySetting[],
  values: CommunitySettingValues,
) {
  values = effectiveCommunitySettings(fields, values);
  for (const [name, value] of Object.entries(values)) {
    const field = fields.find((field) => field.key === name);
    if (!field || field.type === "secret")
      throw new Error(`Unknown public setting: ${name}`);
    validateCommunitySetting(field, value);
  }
  for (const field of fields)
    if (
      (field.required || (field.type === "repeat" && !!field.minRows)) &&
      communityFieldVisible(field, values) &&
      field.type !== "secret" &&
      values[field.key] === undefined
    )
      throw new Error(`${field.label} is required`);
  return values;
}

export const CommunitySettingsVersionSchema = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: 1000000 }),
);
const collectionField = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z_][a-zA-Z0-9_-]{0,79}$/u),
  Schema.makeFilter(
    (value) =>
      !["__proto__", "constructor", "prototype"].includes(value) ||
      "Reserved collection field",
  ),
);
export const CommunityCollectionMigrationSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("collection-rename-field"),
    collection: storageOperationSchemas["collection-list"].fields.collection,
    from: collectionField,
    to: collectionField,
  }),
  Schema.Struct({
    type: Schema.Literal("collection-set-default"),
    collection: storageOperationSchemas["collection-list"].fields.collection,
    key: collectionField,
    value: AutomationValueSchema,
  }),
]);
export type CommunityCollectionMigration =
  typeof CommunityCollectionMigrationSchema.Type;
export const CommunitySettingsMigrationsSchema = Schema.Array(
  Schema.Struct({
    from: CommunitySettingsVersionSchema,
    to: CommunitySettingsVersionSchema,
    steps: Schema.Array(
      Schema.Union([
        CommunityCollectionMigrationSchema,
        Schema.Struct({ type: Schema.Literal("retire"), key }),
        Schema.Struct({ type: Schema.Literal("rename"), from: key, to: key }),
        Schema.Struct({
          type: Schema.Literal("set-default"),
          key,
          value: Schema.Union([string, Schema.Number, Schema.Boolean]),
        }),
      ]),
    ).check(Schema.isMaxLength(40)),
  }),
).check(
  Schema.isMaxLength(32),
  Schema.makeFilter((migrations) => {
    if (
      new Set(migrations.map((migration) => migration.from)).size !==
      migrations.length
    )
      return "Migration starting versions must be unique";
    if (migrations.some((migration) => migration.to !== migration.from + 1))
      return "Each settings migration must advance one version";
    if (
      migrations.some((migration) =>
        migration.steps.some(
          (step) =>
            (step.type === "rename" ||
              step.type === "collection-rename-field") &&
            step.from === step.to,
        ),
      )
    )
      return "Renames must change the setting key";
    return true;
  }),
);
export type CommunitySettingsMigrations =
  typeof CommunitySettingsMigrationsSchema.Type;
/** Pure migration: secrets remain vault references; defaults never overwrite user values. */
export function migrateCommunitySettings(
  previous: {
    schemaVersion: number;
    values: CommunitySettingValues;
    references: { [key: string]: string };
  },
  target: number,
  migrations: CommunitySettingsMigrations,
) {
  if (target < previous.schemaVersion)
    throw new Error("Settings schema downgrade is not supported");
  const values = { ...previous.values };
  const references = { ...previous.references };
  const collectionSteps: CommunityCollectionMigration[] = [];
  let version = previous.schemaVersion;
  while (version < target) {
    const migration = migrations.find((item) => item.from === version);
    if (!migration || migration.to !== version + 1)
      throw new Error(`Missing settings migration from version ${version}`);
    for (const step of migration.steps) {
      switch (step.type) {
        case "retire":
          delete references[step.key];
          delete values[step.key];
          break;
        case "rename": {
          if (
            Object.hasOwn(values, step.to) ||
            Object.hasOwn(references, step.to)
          )
            throw new Error(`Settings migration would overwrite ${step.to}`);
          if (Object.hasOwn(values, step.from)) {
            values[step.to] = values[step.from];
            delete values[step.from];
          }
          if (Object.hasOwn(references, step.from)) {
            references[step.to] = references[step.from];
            delete references[step.from];
          }
          break;
        }
        case "collection-rename-field":
        case "collection-set-default":
          collectionSteps.push(step);
          break;
        case "set-default":
          if (
            !Object.hasOwn(values, step.key) &&
            !Object.hasOwn(references, step.key)
          )
            values[step.key] = step.value;
          break;
      }
    }
    version = migration.to;
  }
  return { values, references, schemaVersion: version, collectionSteps };
}
export const CommunityConfigurationSchema = Schema.Struct({
  hue: Schema.optional(
    Schema.Struct({
      ...HueDeclarationSchema.fields,
      binding: Schema.optional(HueApprovalSchema),
    }),
  ),
  targets: Schema.optional(
    Schema.Array(
      Schema.Struct({
        type: Schema.Literals(["action", "timer", "observe", "view"]),
        collection: Schema.optional(Schema.String),
        value: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
        name: Schema.String,
        queue: Schema.String,
        revision: Schema.Int,
        effects: Schema.Array(Schema.String),
      }),
    ).check(Schema.isMaxLength(2048)),
  ),
  media: Schema.optional(CommunityMediaListSchema),
  approvedUploads: Schema.optional(ImageUploadApprovalsSchema),
  directories: Schema.optional(CommunityDirectoryBindingsSchema),
  schemaVersion: CommunitySettingsVersionSchema,
  appId: key,
  revision: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(1),
  ),
  fields: CommunitySettingsSchema,
  values: CommunitySettingValuesSchema,
  secrets: Schema.Array(key).check(Schema.isMaxLength(40)),
  requestSetup: Schema.optional(
    Schema.Array(
      Schema.Struct({
        id: key,
        method: Schema.String,
        url: string,
        originSetting: Schema.optional(key),
        secretKey: Schema.optional(key),
        probe: Schema.optional(Schema.Literals(["test", "choices"])),
      }),
    ).check(Schema.isMaxLength(32)),
  ),
  missing: Schema.optional(Schema.Array(key).check(Schema.isMaxLength(40))),
  connections: Schema.optional(
    Schema.Array(
      Schema.Struct({
        provider: Schema.Literals(["obs", "discord", "audio"]),
        id: Schema.String,
        name: Schema.String,
        revision: Schema.optional(Schema.Int),
        scenes: Schema.optional(Schema.Array(Schema.String)),
      }),
    ).check(Schema.isMaxLength(256)),
  ),
});
export type CommunityConfiguration = typeof CommunityConfigurationSchema.Type;

export const CommunityPollAuthSchema = Schema.Struct({
  appId: key,
  settingKey: key,
  scheme: Schema.Literals(["bearer", "raw"]),
});
export const CommunityPollAuthorizationSchema = Schema.Struct({
  pluginId: key,
  sourceId: key,
  url: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2048)),
  settingKey: key,
  scheme: CommunityPollAuthSchema.fields.scheme,
});
export const CommunityPollAuthorizationsSchema = Schema.Array(
  CommunityPollAuthorizationSchema,
).check(Schema.isMaxLength(256));
export type CommunityPollAuthorization =
  typeof CommunityPollAuthorizationSchema.Type;

type ScriptOperations = Extract<
  AutomationDefinition["steps"][number],
  { type: "script" }
>["capabilities"]["operations"];

const viewerOperations = [
  "core.viewer-batch",
  "core.viewer-query",
  "core.viewer-delete",
] as const;

/** The authoring compiler and installation both need to distinguish literal
 * dollar-prefixed strings from references to a streamer's settings. */
export const communityGrantBindings = {
  accountId: [
    ...twitchAccountOperations,
    ...providerAccountOperations,
    ...viewerOperations,
    "core.audience-query",
    "core.emote-catalog",
    "core.audience-stats",
    "core.audience-history",
    "core.currency-get",
    "points.award-audience",
    "points.payout-rules",
    "points.payout-state",
    "core.currency-spend",
    "core.broadcast-snapshot",
    "core.delete-message",
  ],
  broadcasterId: ["platform.moderate", "platform.role-update"],
  channelId: ["core.delete-message", ...joystickOperations],
  actorId: ["platform.actor-control"],
  botId: ["core.delete-message"],
  key: viewerOperations,
} as const satisfies Record<string, readonly ScriptOperations[number]["id"][]>;

function communityBindingScope(
  name: string,
  fields: readonly CommunitySetting[],
  values?: CommunitySettingValues,
) {
  function exactScope(value: string) {
    if (
      !value.trim() ||
      value !== value.trim() ||
      value.includes("{{") ||
      /[\p{Cc}]/u.test(value)
    )
      throw new Error(
        "Use a literal account, channel or viewer key, or a declared $setting. Runtime templates cannot define access.",
      );
    return value;
  }
  function viewerKey(key: string) {
    exactScope(key);
    if (!key.startsWith("$")) return key;
    const field = fields.find((f) => f.key === key.slice(1));
    if (
      !field ||
      field.type !== "text" ||
      !field.required ||
      !field.maxLength ||
      field.maxLength > 60
    )
      throw new Error(
        "Bind the viewer key to a required text setting of at most 60 characters",
      );
    const value = selected(key, field);
    if (values && !/^[a-z0-9_]{1,60}$/.test(value))
      throw new Error(
        "Enter a viewer key using lowercase letters, numbers and underscores",
      );
    return value;
  }
  function selected(id: string, field: CommunitySetting) {
    if (!values) return id;
    const value = values[field.key];
    if (typeof value !== "string" || !value)
      throw new Error(`Choose ${field.label} before activating ${name}`);
    return value;
  }
  const scopedBroadcaster = (id: string, provider: unknown) =>
    communityGrantBindings.broadcasterId.some((op) => op === id) &&
    provider === "twitch";
  function platformAccount(provider: unknown, id: unknown) {
    if (provider === "twitch") return twitchAccount(id);
    if (
      typeof id !== "string" ||
      (provider !== "kick" && provider !== "youtube")
    )
      throw new Error("Choose the provider and its account.");
    const account = resolve(id, provider, "account");
    if (!values && id.startsWith("$")) return account;
    if (account.startsWith("$") || !validProviderAccountId(provider, account))
      throw new Error("Choose a valid connected account ID.");
    return account;
  }
  // Bot slots are independent of the broadcaster picker. A required text
  // setting can pin a second ID without granting access to an arbitrary bot.
  function actingAccount(provider: unknown, id: unknown) {
    if (typeof id === "string" && id.startsWith("$")) {
      const field = fields.find((f) => f.key === id.slice(1));
      if (field?.type === "text" && field.required) {
        if (!values) return id;
        const value = selected(id, field);
        if (value.startsWith("$"))
          throw new Error("Choose an exact bot account ID.");
        return platformAccount(provider, value);
      }
    }
    return platformAccount(provider, id);
  }
  function twitchAccount(id: unknown) {
    const invalid = () =>
      new Error(
        `Pin accountId to a numeric Twitch ID or a declared Twitch account setting in ${name}`,
      );
    if (typeof id !== "string") throw invalid();
    const account = resolve(id, "twitch", "account");
    if (!values && id.startsWith("$")) return account;
    if (!/^[1-9]\d{0,63}$/u.test(account)) throw invalid();
    return account;
  }
  function resolve(
    id: string,
    provider: string,
    type: "connection" | "account" = "connection",
  ) {
    if (!id.startsWith("$")) return type === "account" ? exactScope(id) : id;
    const key = id.slice(1);
    const field = fields.find((f) => f.key === key);
    if (!field || field.type !== type || field.provider !== provider)
      throw new Error(`Declare ${provider} ${type} setting ${key} for ${name}`);
    const value = selected(id, field);
    if (type === "account") return exactScope(value);
    return provider === "audio" && value === "system-default" ? "" : value;
  }
  function productionTarget(binding: string) {
    const target = resolve(binding, "obs");
    // Compilation validates the field. Installation supplies the reviewed ID.
    if (!values && binding.startsWith("$")) return target;
    if (
      target !== productionAccessId &&
      !Schema.is(ObsConnectionIdSchema)(target)
    )
      throw new Error(
        `Choose stream3 or a named OBS Studio connection for ${name}`,
      );
    return target;
  }
  function joystickChannel(id: unknown) {
    if (typeof id !== "string")
      throw new Error("Choose a JoystickTV channel ID");
    if (id.startsWith("$")) {
      const key = id.slice(1);
      const field = fields.find((f) => f.key === key);
      if (!field || field.type !== "text" || !field.required)
        throw new Error(
          "Bind a required text setting to the JoystickTV channel ID",
        );
      if (!values) return id;
      id = selected(id, field);
    }
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(id))
      throw new Error("Enter a valid JoystickTV channel ID");
    return id;
  }
  function bindOperations(operations: ScriptOperations) {
    return operations
      .filter((grant) => {
        if (values && grant.connectionId?.startsWith("$")) {
          const key = grant.connectionId.slice(1);
          const connection = fields.find((field) => field.key === key);
          if (
            connection?.type === "connection" &&
            !connection.required &&
            !values[key]
          )
            return false;
        }
        // A multi-platform app can use one or more optional account
        // pickers. Unselected providers grant no operation at all.
        const broadcaster = scopedBroadcaster(grant.id, grant.inputs?.provider);
        if (
          !values ||
          (!broadcaster &&
            !communityGrantBindings.accountId.some((id) => id === grant.id))
        )
          return true;
        const binding = broadcaster
          ? grant.inputs?.broadcasterId
          : grant.inputs?.accountId;
        if (typeof binding !== "string" || !binding.startsWith("$"))
          return true;
        const field = fields.find((f) => f.key === binding.slice(1));
        return (
          !field ||
          field.type !== "account" ||
          !!field.required ||
          !!values[field.key]
        );
      })
      .map((grant) =>
        scopedBroadcaster(grant.id, grant.inputs?.provider) &&
        grant.inputs?.broadcasterId !== undefined
          ? {
              ...grant,
              inputs: {
                ...grant.inputs,
                broadcasterId: twitchAccount(grant.inputs.broadcasterId),
              },
            }
          : providerAccountOperations.some((id) => id === grant.id)
            ? {
                ...grant,
                inputs: {
                  ...grant.inputs,
                  accountId: platformAccount(
                    grant.inputs?.provider,
                    grant.inputs?.accountId,
                  ),
                  ...(grant.id === "platform.actor-control"
                    ? {
                        actorId: actingAccount(
                          grant.inputs?.provider,
                          grant.inputs?.actorId,
                        ),
                      }
                    : {}),
                },
              }
            : twitchAccountOperations.some((id) => id === grant.id)
              ? {
                  ...grant,
                  inputs: {
                    ...grant.inputs,
                    accountId: twitchAccount(grant.inputs?.accountId),
                  },
                }
              : joystickOperations.some((id) => id === grant.id)
                ? {
                    ...grant,
                    inputs: {
                      ...grant.inputs,
                      channelId: joystickChannel(grant.inputs?.channelId),
                    },
                  }
                : communityGrantBindings.channelId.some(
                      (id) => id === grant.id,
                    ) &&
                    typeof grant.inputs?.platform === "string" &&
                    typeof grant.inputs.accountId === "string" &&
                    typeof grant.inputs.channelId === "string"
                  ? {
                      ...grant,
                      inputs: {
                        ...grant.inputs,
                        accountId: resolve(
                          grant.inputs.accountId,
                          grant.inputs.platform,
                          "account",
                        ),
                        ...(grant.inputs.botId !== undefined
                          ? {
                              botId: actingAccount(
                                grant.inputs.platform,
                                grant.inputs.botId,
                              ),
                            }
                          : {}),
                        channelId: resolve(
                          grant.inputs.channelId,
                          grant.inputs.platform,
                          "account",
                        ),
                      },
                    }
                  : (grant.id === "core.audience-stats" ||
                        grant.id === "core.audience-history" ||
                        grant.id === "core.currency-get" ||
                        grant.id === "points.award-audience" ||
                        grant.id === "points.payout-rules" ||
                        grant.id === "points.payout-state" ||
                        grant.id === "core.currency-spend" ||
                        grant.id === "core.audience-query" ||
                        grant.id === "core.emote-catalog" ||
                        grant.id === "core.broadcast-snapshot" ||
                        communityGrantBindings.key.some(
                          (id) => id === grant.id,
                        )) &&
                      typeof grant.inputs?.platform === "string" &&
                      typeof grant.inputs.accountId === "string"
                    ? {
                        ...grant,
                        inputs: {
                          ...grant.inputs,
                          ...(typeof grant.inputs.key === "string"
                            ? { key: viewerKey(grant.inputs.key) }
                            : {}),
                          accountId: resolve(
                            grant.inputs.accountId,
                            grant.inputs.platform,
                            "account",
                          ),
                        },
                      }
                    : grant.connectionId
                      ? {
                          ...grant,
                          connectionId:
                            grant.id === "discord.send"
                              ? resolve(grant.connectionId, "discord")
                              : productionTarget(grant.connectionId),
                        }
                      : grant,
      );
  }
  return {
    resolve,
    productionTarget,
    selected,
    viewerKey,
    platformAccount,
    joystickChannel,
    bindOperations,
  };
}

/** Direct action tests resolve only their grants, without inventing a workflow. */
export function resolveCommunityGrants(
  name: string,
  operations: ScriptOperations,
  fields: readonly CommunitySetting[],
  values?: CommunitySettingValues,
): ScriptOperations {
  return communityBindingScope(name, fields, values).bindOperations(operations);
}

export function resolveCommunityBindings(
  action: AutomationDefinition,
  fields: readonly CommunitySetting[],
  values?: CommunitySettingValues,
): AutomationDefinition {
  const {
    resolve,
    productionTarget,
    selected,
    viewerKey,
    platformAccount,
    joystickChannel,
    bindOperations,
  } = communityBindingScope(action.name, fields, values);
  // Grants use the explicit native ID. Executable triggers and steps select
  // built-in production by omitting the connection field entirely.
  function productionBinding(binding?: string) {
    if (binding === undefined) return {};
    const connectionId = productionTarget(binding);
    return connectionId === productionAccessId ? {} : { connectionId };
  }
  return {
    ...action,
    triggers: action.triggers.map((trigger) => {
      if (trigger.type === "obs") {
        const { connectionId, ...rest } = trigger;
        return { ...rest, ...productionBinding(connectionId) };
      }
      if (trigger.type !== "event") return trigger;
      const { obsConnectionId, ...rest } = trigger;
      const { connectionId } = productionBinding(obsConnectionId);
      return {
        ...rest,
        ...(connectionId ? { obsConnectionId: connectionId } : {}),
        ...(trigger.accountId
          ? {
              accountId:
                trigger.source === "joysticktv"
                  ? joystickChannel(trigger.accountId)
                  : resolve(trigger.accountId, trigger.source, "account"),
            }
          : {}),
      };
    }),
    steps: action.steps.map((step) => {
      if (
        step.type === "core" &&
        "channelId" in step.operation &&
        joystickOperations.some((id) => id === "core." + step.operation.type)
      ) {
        return {
          ...step,
          operation: {
            ...step.operation,
            channelId: joystickChannel(step.operation.channelId),
          },
        };
      }
      if (step.type === "audio" && "deviceId" in step.operation)
        return {
          ...step,
          operation: {
            ...step.operation,
            deviceId: resolve(step.operation.deviceId, "audio"),
          },
        };
      if (
        step.type === "obs" &&
        step.operation.type === "scene" &&
        step.operation.name.startsWith("$")
      ) {
        const name = step.operation.name;
        const scene = fields.find((field) => field.key === name.slice(1));
        if (scene?.type !== "scene")
          throw new Error(
            "Bind " + name + " to a scene setting in " + action.name,
          );
        // A scene picker owns its target. An explicit ID could redirect the
        // chosen scene to a different production with the same scene name.
        if (step.connectionId !== undefined)
          throw new Error(
            "Use the scene setting’s production target in " + action.name,
          );
        const target = productionBinding("$" + scene.connection);
        return {
          ...step,
          ...(values ? target : {}),
          operation: { ...step.operation, name: selected(name, scene) },
        };
      }
      if (
        step.type === "obs" ||
        step.type === "obs-read" ||
        step.type === "obs-request"
      ) {
        const { connectionId, ...rest } = step;
        return { ...rest, ...productionBinding(connectionId) };
      }
      if (step.type === "core" && step.operation.type === "delete-message") {
        const op = step.operation;
        return {
          ...step,
          operation: {
            ...op,
            accountId: resolve(op.accountId, op.platform, "account"),
            channelId: resolve(op.channelId, op.platform, "account"),
          },
        };
      }
      if (
        step.type === "platform" &&
        "accountId" in step.operation &&
        step.operation.accountId !== undefined
      )
        return {
          ...step,
          operation: {
            ...step.operation,
            accountId: platformAccount(
              step.operation.provider,
              step.operation.accountId,
            ),
          },
        };
      if (
        step.type === "points" &&
        (step.operation.type === "award-audience" ||
          step.operation.type === "payout-rules" ||
          step.operation.type === "payout-state")
      )
        return {
          ...step,
          operation: {
            ...step.operation,
            accountId: resolve(
              step.operation.accountId,
              step.operation.platform,
              "account",
            ),
          },
        };
      if (
        step.type === "core" &&
        (step.operation.type === "audience-stats" ||
          step.operation.type === "audience-history" ||
          step.operation.type === "currency-get" ||
          step.operation.type === "currency-spend" ||
          step.operation.type === "audience-query" ||
          step.operation.type === "emote-catalog" ||
          step.operation.type === "broadcast-snapshot")
      )
        return {
          ...step,
          operation: {
            ...step.operation,
            accountId: resolve(
              step.operation.accountId,
              step.operation.platform,
              "account",
            ),
          },
        };
      if (
        step.type === "core" &&
        (step.operation.type === "viewer-batch" ||
          step.operation.type === "viewer-query" ||
          step.operation.type === "viewer-delete")
      ) {
        const op = step.operation;
        const accountId = resolve(op.accountId, op.platform, "account");
        if (op.type === "viewer-batch" && op.mode === "erase-viewer") {
          if (op.userIds[0].includes("{{"))
            throw new Error(
              "Erase viewer steps must select a literal viewer ID",
            );
          return { ...step, operation: { ...op, accountId } };
        }
        return {
          ...step,
          operation: { ...op, accountId, key: viewerKey(op.key) },
        };
      }
      if (step.type === "script")
        return {
          ...step,
          capabilities: {
            ...step.capabilities,
            operations: bindOperations(step.capabilities.operations),
          },
        };
      if (step.type === "discord")
        return {
          ...step,
          connectionId: resolve(step.connectionId, "discord"),
        };
      return step;
    }),
  };
}
export function validateCommunityBindings(
  action: AutomationDefinition,
  fields: readonly CommunitySetting[],
) {
  resolveCommunityBindings(action, fields);
}
