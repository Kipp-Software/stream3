import * as Schema from "effect/Schema";
import {
  viewerSelection,
  viewerUserId,
  validViewerSelection,
} from "./automation-viewer-query";
import {
  AutomationValueSchema,
  AutomationRuntimeFieldsSchema,
  type AutomationRuntimeFields,
} from "./automation-value";

const namespace = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/u),
);
const required = (n: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(n));
const interval = (min: number, max: number) =>
  Schema.Int.check(Schema.isBetween({ minimum: min, maximum: max }));
const revision = interval(0, Number.MAX_SAFE_INTEGER);
const key = required(100);
const scalar = Schema.Union([
  Schema.String.check(Schema.isMaxLength(256)),
  Schema.Number.check(Schema.isFinite()),
  Schema.Boolean,
]);
const cursor = Schema.String.check(Schema.isMaxLength(3000));
const fieldName = Schema.String.check(
  Schema.isPattern(/^[A-Za-z][A-Za-z0-9_]{0,63}$/u),
  Schema.makeFilter((s) => !["prototype", "constructor"].includes(s)),
);
const column = Schema.Struct({
  name: fieldName,
  type: Schema.Literals(["string", "number", "boolean"]),
  required: Schema.optional(Schema.Boolean),
  indexed: Schema.optional(Schema.Boolean),
  unique: Schema.optional(Schema.Boolean),
});
export const CollectionModelSchema = Schema.Struct({
  collection: namespace,
  publish: Schema.optional(
    Schema.Struct({ name: required(100), version: interval(1, 65535) }),
  ),
  fields: Schema.Array(column).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(24),
    Schema.makeFilter(
      (fields) =>
        (new Set(fields.map((f) => f.name)).size === fields.length &&
          fields.filter((f) => f.indexed || f.unique).length <= 6) ||
        "Choose distinct fields and up to six indexes.",
    ),
  ),
  maxEntries: Schema.optional(interval(1, 150000)),
  ttlSeconds: Schema.optional(interval(1, 31536000)),
});
export type CollectionModel = typeof CollectionModelSchema.Type;
/** Applies after a collection's JSON value passes the common storage codec. */
export function collectionQueryError(
  model: CollectionModel | undefined,
  query: Pick<
    DataCommand<"collection-query">,
    "index" | "equal" | "minimum" | "maximum"
  >,
) {
  const field = model?.fields.find(
    (f) => f.name === query.index && (f.indexed || f.unique),
  );
  if (!field && query.index !== "$key")
    return "Select a declared index or $key.";
  if (
    query.equal !== undefined &&
    typeof query.equal !== (field?.type ?? "string")
  )
    return "Filter value has the wrong type.";
  if (
    (query.minimum !== undefined || query.maximum !== undefined) &&
    field?.type !== "number"
  )
    return "Ranges require a numeric index.";
  return undefined;
}
export function collectionValueError(value: unknown, model: CollectionModel) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return "A typed collection requires an object.";
  const allowed = new Set(model.fields.map((f) => f.name));
  for (const field of Object.keys(value))
    if (!allowed.has(field)) return "Undeclared collection field: " + field;
  const record = value as Record<string, unknown>;
  for (const f of model.fields) {
    const v = Object.hasOwn(record, f.name) ? record[f.name] : undefined;
    if (v === undefined && !f.required) continue;
    if (
      typeof v !== f.type ||
      (typeof v === "number" && !Number.isFinite(v)) ||
      (typeof v === "string" && (f.indexed || f.unique) && v.length > 256)
    )
      return "Invalid or missing " + f.type + " field: " + f.name;
  }
}

const viewer = {
  platform: Schema.Literals(["twitch", "youtube", "kick"]),
  accountId: required(200),
};
const pageCommands = [
  "start",
  "advance",
  "cancel",
  "resume",
  "status",
  "discard",
] as const;
const checkpoint = {
  collection: namespace,
  jobId: namespace,
  command: Schema.Literals(pageCommands),
  expectedRevision: revision,
};
const viewerBatch = {
  type: Schema.Literal("viewer-batch"),
  ...checkpoint,
  ...viewerSelection,
  command: Schema.Literals([...pageCommands, "run", "commit"]),
  afterConflict: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
};
const entry = Schema.Struct({ key, revision, value: AutomationValueSchema });
const row = { key, expectedRevision: revision };
const put = Schema.Struct({ ...row, value: AutomationValueSchema });
const status = Schema.Literals([
  "running",
  "cancelled",
  "completed",
  "discarded",
]);
const progress = {
  status,
  revision,
  processed: revision,
  total: revision,
  changed: revision,
  conflictCount: revision,
  conflicts: Schema.Array(required(200)).check(Schema.isMaxLength(64)),
};
const audiencePage = {
  type: Schema.Literal("audience-query"),
  ...viewer,
  since: revision,
  limit: interval(1, 40),
  cursor,
  excludeGroups: Schema.optional(
    Schema.Array(key).check(Schema.isMaxLength(8)),
  ),
  excludeRoles: Schema.optional(
    Schema.Array(
      Schema.Literals(["viewer", "vip", "moderator", "broadcaster"]),
    ).check(Schema.isMaxLength(4)),
  ),
  subscribedOnly: Schema.optional(Schema.Boolean),
};
export const dataOperations = {
  "view-query": Schema.Struct({
    type: Schema.Literal("view-query"),
    appId: required(80),
    slot: required(80),
    order: Schema.Literals(["asc", "desc"]),
    cursor,
    limit: interval(1, 20),
  }),
  "collection-query": Schema.Struct({
    type: Schema.Literal("collection-query"),
    collection: namespace,
    index: required(64),
    order: Schema.Literals(["asc", "desc"]),
    cursor,
    limit: interval(1, 20),
    equal: Schema.optional(scalar),
    minimum: Schema.optional(Schema.Number.check(Schema.isFinite())),
    maximum: Schema.optional(Schema.Number.check(Schema.isFinite())),
    rankKey: Schema.optional(key),
  }),
  "collection-batch": Schema.Struct({
    type: Schema.Literal("collection-batch"),
    ...checkpoint,
    mode: Schema.Literals(["import", "export", "delete", "migrate", "rebuild"]),
    rows: Schema.optional(
      Schema.Array(put).check(Schema.isMinLength(1), Schema.isMaxLength(64)),
    ),
    final: Schema.optional(Schema.Boolean),
    migration: Schema.optional(
      Schema.Union([
        Schema.Struct({
          type: Schema.Literal("rename"),
          from: fieldName,
          to: fieldName,
        }),
        Schema.Struct({
          type: Schema.Literal("default"),
          field: fieldName,
          value: scalar,
        }),
      ]),
    ),
  }),
  "collection-transaction": Schema.Struct({
    type: Schema.Literal("collection-transaction"),
    appId: required(80),
    collection: namespace,
    namespace,
    definition: required(100),
    changes: Schema.Array(
      Schema.Union([
        Schema.Struct({
          type: Schema.Literal("set"),
          ...row,
          value: AutomationValueSchema,
        }),
        Schema.Struct({ type: Schema.Literal("delete"), ...row }),
      ]),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(20)),
    reservation: Schema.Struct({
      platform: viewer.platform,
      userId: required(200),
      amount: required(20),
      transactionId: required(512),
    }),
    job: Schema.Struct({
      key,
      expectedRevision: revision,
      dueAt: revision,
      event: namespace,
      fields: AutomationRuntimeFieldsSchema,
    }),
  }),
  "viewer-batch": Schema.Union([
    Schema.Struct({ ...viewerBatch, mode: Schema.Literal("clear") }),
    Schema.Struct({
      ...viewerBatch,
      mode: Schema.Literal("set"),
      value: AutomationValueSchema,
    }),
    Schema.Struct({
      ...viewerBatch,
      mode: Schema.Literal("increment"),
      amount: Schema.Number.check(Schema.isFinite()),
      createMissing: Schema.Boolean,
    }),
    Schema.Struct({
      ...viewerBatch,
      mode: Schema.Literal("erase-viewer"),
      key: Schema.Literal("*"),
      userIds: Schema.Tuple([viewerUserId]),
      population: Schema.Literals(["selected-saved", "selected-temporary"]),
    }),
  ]).check(Schema.makeFilter(validViewerSelection)),
  "audience-query": Schema.Union([
    Schema.Struct({
      ...audiencePage,
      source: Schema.Literals(["observed", "attendance", "rewards"]),
    }),
    Schema.Struct({
      ...audiencePage,
      source: Schema.Literal("stream"),
      streamId: required(200),
      minimumMinutes: revision,
      minimumMessages: revision,
    }),
  ]),
};
const local = { effect: "local", retry: "never" } as const;
const read = { effect: "read", retry: "safe" } as const;
const nullable = Schema.NullOr(Schema.Number);
export const dataCatalog = {
  "view-query": {
    output: Schema.Struct({
      entries: Schema.Array(entry),
      nextCursor: Schema.NullOr(cursor),
      revision,
      total: revision,
    }),
    policy: read,
  },
  "collection-query": {
    output: Schema.Struct({
      entries: Schema.Array(entry),
      nextCursor: Schema.NullOr(cursor),
      revision,
      total: revision,
      rank: nullable,
      sum: nullable,
      minimum: nullable,
      maximum: nullable,
      usedBytes: revision,
      capacity: revision,
      stored: revision,
    }),
    policy: read,
  },
  "collection-batch": {
    output: Schema.Struct({ ...progress, entries: Schema.Array(entry) }),
    policy: local,
  },
  "collection-transaction": {
    output: Schema.Struct({
      revision,
      changed: revision,
      dueAt: revision,
      jobRevision: revision,
      points: revision,
      amount: revision,
    }),
    policy: local,
  },
  "viewer-batch": {
    output: Schema.Struct({
      ...progress,
      nextConflict: Schema.NullOr(required(200)),
      jobId: namespace,
      managed: Schema.Boolean,
      failure: Schema.NullOr(required(256)),
      capacity: Schema.Struct({
        usedValues: revision,
        valueLimit: revision,
        usedBytes: revision,
        byteLimit: revision,
        newValues: revision,
      }),
    }),
    policy: local,
  },
  "audience-query": {
    output: Schema.Struct({
      platform: viewer.platform,
      accountId: Schema.String,
      userIds: Schema.Array(required(200)),
      entries: Schema.Array(
        Schema.Struct({
          userId: required(200),
          login: Schema.String,
          name: Schema.String,
          observedAt: revision,
          role: Schema.Literals([
            "viewer",
            "vip",
            "moderator",
            "broadcaster",
            "unknown",
          ]),
          isSubscribed: Schema.NullOr(Schema.Boolean),
        }),
      ),
      nextCursor: Schema.NullOr(cursor),
      snapshot: Schema.String,
      total: revision,
      asOf: revision,
      complete: Schema.Literal(false),
      missing: Schema.Array(Schema.String),
    }),
    policy: read,
  },
};
export type DataOperation =
  (typeof dataOperations)[keyof typeof dataOperations]["Type"];
export type DataCommand<K extends DataOperation["type"]> = Extract<
  DataOperation,
  { type: K }
>;
export function dataPreview(
  op: DataOperation,
  capacity: boolean,
): AutomationRuntimeFields {
  const size = capacity ? Number.MAX_SAFE_INTEGER : 0;
  const entries = (n: number) =>
    capacity
      ? Array.from({ length: n }, () => ({
          key: "x".repeat(100),
          value: "x".repeat(2048),
          revision: size,
        }))
      : [];
  const progress = {
    revision: size,
    changed: size,
    processed: size,
    total: size,
    conflictCount: size,
    status: "completed",
    conflicts: capacity
      ? Array.from({ length: 64 }, () => "x".repeat(200))
      : [],
  };
  switch (op.type) {
    case "view-query":
      return {
        entries: entries(op.limit),
        nextCursor: capacity ? "x".repeat(3000) : null,
        revision: size,
        total: size,
      };
    case "collection-query":
      return {
        revision: size,
        total: size,
        rank: null,
        sum: null,
        minimum: null,
        maximum: null,
        usedBytes: size,
        capacity: size,
        stored: size,
        nextCursor: capacity ? "x".repeat(3000) : null,
        entries: entries(op.limit),
      };
    case "collection-transaction":
      return {
        revision: size,
        changed: size,
        dueAt: op.job.dueAt,
        jobRevision: size,
        points: size,
        amount: size,
      };
    case "collection-batch":
      return { ...progress, entries: entries(op.mode === "export" ? 10 : 0) };
    case "viewer-batch":
      return {
        ...progress,
        jobId: op.jobId,
        managed: false,
        failure: capacity ? "x".repeat(256) : null,
        capacity: {
          usedValues: size,
          valueLimit: size,
          usedBytes: size,
          byteLimit: size,
          newValues: size,
        },
        nextConflict: capacity ? "x".repeat(200) : null,
      };
    case "audience-query":
      return {
        platform: op.platform,
        accountId: capacity ? "x".repeat(200) : op.accountId,
        userIds: capacity
          ? Array.from({ length: op.limit }, () => "x".repeat(200))
          : [],
        entries: capacity
          ? Array.from({ length: op.limit }, () => ({
              userId: "x".repeat(200),
              login: "x".repeat(100),
              name: "x".repeat(100),
              observedAt: size,
              role: "broadcaster",
              isSubscribed: false,
            }))
          : [],
        nextCursor: capacity ? "x".repeat(128) : null,
        snapshot: "x".repeat(36),
        total: size,
        asOf: size,
        complete: false,
        missing: ["provider-total"],
      };
  }
}
