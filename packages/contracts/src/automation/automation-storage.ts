import * as Schema from "effect/Schema";
import {
  AutomationValueSchema,
  AutomationRuntimeFieldsSchema,
  isAutomationValue,
} from "./automation-value";
function storageSchemas(draft: boolean) {
  const text = Schema.String.check(Schema.isMaxLength(100));
  const name = draft
    ? text
    : Schema.String.check(
        Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/),
      );
  const revision = Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  );
  const key = draft
    ? text
    : Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100));
  const value = draft
    ? AutomationValueSchema
    : AutomationValueSchema.check(
        Schema.makeFilter(
          (value) =>
            isAutomationValue([{ key: "entry", revision: 1, value }]) ||
            "Collection values support two nested levels",
        ),
        Schema.makeFilter(
          (value) =>
            new TextEncoder().encode(JSON.stringify(value)).length <= 2048 ||
            "Collection entries are limited to 2 KiB",
        ),
      );
  const entry = Schema.Struct({ key, revision, value });
  const operations = {
    "collection-get": Schema.Struct({
      type: Schema.Literal("collection-get"),
      collection: name,
      key,
    }),
    "collection-list": Schema.Struct({
      type: Schema.Literal("collection-list"),
      collection: name,
      cursor: Schema.String.check(Schema.isMaxLength(100)),
      limit: Schema.Number.check(
        Schema.isInt(),
        Schema.isBetween({ minimum: 1, maximum: 20 }),
      ),
    }),
    "collection-mutate": Schema.Struct({
      type: Schema.Literal("collection-mutate"),
      collection: name,
      changes: Schema.Array(
        Schema.Union([
          Schema.Struct({
            type: Schema.Literal("set"),
            key,
            expectedRevision: revision,
            value,
          }),
          Schema.Struct({
            type: Schema.Literal("delete"),
            key,
            expectedRevision: revision,
          }),
        ]),
      ).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(20),
        Schema.makeFilter(
          (changes) =>
            draft ||
            new Set(changes.map((change) => change.key)).size ===
              changes.length ||
            "Duplicate collection keys",
        ),
      ),
    }),
    "job-schedule": Schema.Struct({
      type: Schema.Literal("job-schedule"),
      namespace: name,
      key,
      expectedRevision: revision,
      dueAt: revision,
      intervalMs: Schema.Number.check(
        Schema.isInt(),
        Schema.makeFilter(
          (value) =>
            draft ||
            value === 0 ||
            (value >= 1000 && value <= 31536000000) ||
            "Use zero or an interval from 1 second to 365 days",
        ),
      ),
      event: name,
      fields: AutomationRuntimeFieldsSchema.check(
        Schema.makeFilter(
          (value) =>
            draft ||
            (Object.keys(value).length <= 60 &&
              new TextEncoder().encode(JSON.stringify(value)).length <= 8192) ||
            "Job fields exceed 8 KiB",
        ),
      ),
    }),
    "job-cancel": Schema.Struct({
      type: Schema.Literal("job-cancel"),
      namespace: name,
      key,
      expectedRevision: revision,
    }),
    "job-list": Schema.Struct({
      type: Schema.Literal("job-list"),
      namespace: name,
      cursor: Schema.String.check(Schema.isMaxLength(100)),
      limit: Schema.Number.check(
        Schema.isInt(),
        Schema.isBetween({ minimum: 1, maximum: 20 }),
      ),
    }),
  };
  return { operations, entry, key, revision, name };
}
const {
  operations: storageOperationSchemas,
  entry,
  key,
  revision,
  name,
} = storageSchemas(false);
export { storageOperationSchemas };
export const storageDraftOperationSchemas = storageSchemas(true).operations;
export const storageOperationCatalog = {
  "collection-get": {
    output: Schema.Struct({ entry: Schema.NullOr(entry) }),
    policy: { effect: "read", retry: "safe" } as const,
  },
  "collection-list": {
    output: Schema.Struct({
      entries: Schema.Array(entry),
      nextCursor: Schema.NullOr(key),
    }),
    policy: { effect: "read", retry: "safe" } as const,
  },
  "collection-mutate": {
    output: Schema.Struct({ revision, changed: Schema.Number }),
    policy: { effect: "local", retry: "never" } as const,
  },
  "job-schedule": {
    output: Schema.Struct({ revision, dueAt: revision }),
    policy: { effect: "local", retry: "never" } as const,
  },
  "job-cancel": {
    output: Schema.Struct({ revision, cancelled: Schema.Boolean }),
    policy: { effect: "local", retry: "never" } as const,
  },
  "job-list": {
    output: Schema.Struct({
      jobs: Schema.Array(
        Schema.Struct({
          key,
          revision,
          dueAt: revision,
          intervalMs: revision,
          event: name,
          status: Schema.Literals(["scheduled", "completed", "cancelled"]),
        }),
      ),
      nextCursor: Schema.NullOr(key),
    }),
    policy: { effect: "read", retry: "safe" } as const,
  },
};
export type StorageOperation =
  (typeof storageOperationSchemas)[keyof typeof storageOperationSchemas]["Type"];
