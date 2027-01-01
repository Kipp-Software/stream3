import * as Schema from "effect/Schema";
import { automationValueLimits } from "./automation-value";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const required = (max: number) =>
  text(max).check(
    Schema.isMinLength(1),
    Schema.makeFilter((value) => !!value.trim()),
  );
export const viewerPopulations = [
  "observed",
  "all-saved",
  "all-temporary",
  "roster-saved",
  "roster-temporary",
  "selected-saved",
  "selected-temporary",
] as const;
export function viewerPopulation(
  population: (typeof viewerPopulations)[number],
) {
  return {
    temporary: population.endsWith("-temporary"),
    roster: population === "observed" || population.startsWith("roster-"),
    selected: population.startsWith("selected-"),
    includeMissing:
      population.startsWith("roster-") || population.startsWith("selected-"),
  };
}
export const viewerUserId = required(200).check(
  Schema.makeFilter(
    (id) =>
      (id === id.trim() && !id.includes(":") && !/[\p{Cc}]/u.test(id)) ||
      "Supply a stable viewer ID",
  ),
);
export const viewerSelection = {
  population: Schema.Literals(viewerPopulations),
  userIds: Schema.optional(
    Schema.Array(viewerUserId).check(
      Schema.isBetweenLength(1, automationValueLimits.items),
      Schema.isUnique(),
    ),
  ),
  platform: Schema.Literals(["twitch", "youtube", "kick", "joysticktv"]),
  accountId: required(200),
  key: required(100),
};
export function validViewerSelection(op: {
  population: (typeof viewerPopulations)[number];
  userIds?: readonly string[];
}) {
  return (
    viewerPopulation(op.population).selected === (op.userIds !== undefined) ||
    "Only a selected population takes a required list of viewer IDs"
  );
}
const cursor = text(200);
export const viewerOperations = {
  "viewer-query": Schema.Struct({
    type: Schema.Literal("viewer-query"),
    ...viewerSelection,
    includeAliases: Schema.optional(Schema.Boolean),
    order: Schema.Literals(["top", "bottom", "id", "changes"]),
    rankUserId: Schema.optional(required(200)),
    compareScore: Schema.optional(Schema.Number.check(Schema.isFinite())),
    excludeUserIds: Schema.optional(
      Schema.Array(required(512)).check(Schema.isMaxLength(120)),
    ),
    excludeLogins: Schema.optional(text(1000)),
    limit: Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 1, maximum: 20 }),
    ),
    cursor,
  }).check(
    Schema.makeFilter(validViewerSelection),
    Schema.makeFilter(
      (op) =>
        op.order !== "changes" ||
        !viewerPopulation(op.population).temporary ||
        "Temporary values do not support a changes cursor",
    ),
  ),
  "viewer-delete": Schema.Struct({
    type: Schema.Literal("viewer-delete"),
    ...viewerSelection,
    preview: required(64),
    rows: Schema.Array(
      Schema.Struct({ userId: required(200), revision: required(64) }),
    ).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(20),
      Schema.makeFilter(
        (rows) =>
          new Set(rows.map((row) => row.userId)).size === rows.length ||
          "Each viewer can occur only once",
      ),
    ),
  }).check(Schema.makeFilter(validViewerSelection)),
};
const entry = Schema.Struct({
  userId: required(200),
  login: text(256),
  name: text(256),
  aliases: Schema.optional(
    Schema.mutable(
      Schema.Array(
        Schema.Struct({
          name: text(256),
          login: text(256),
          observedAt: Schema.Number,
        }),
      ),
    ).check(Schema.isMaxLength(4)),
  ),
  revision: text(64),
  exists: Schema.Boolean,
  deleted: Schema.Boolean,
  omitted: Schema.Boolean,
  value: Schema.Union([Schema.Boolean, Schema.Number, Schema.Null, text(1024)]),
});
export const viewerCatalog = {
  "viewer-query": {
    output: Schema.Struct({
      entries: Schema.Array(entry),
      total: Schema.Number,
      rank: Schema.optional(Schema.NullOr(Schema.Number)),
      score: Schema.optional(Schema.NullOr(Schema.Number)),
      ahead: Schema.optional(Schema.Number),
      tied: Schema.optional(Schema.Number),
      preview: text(64),
      nextCursor: Schema.NullOr(cursor),
      changesCursor: cursor,
    }),
    policy: { effect: "read", retry: "safe" } as const,
  },
  "viewer-delete": {
    output: Schema.Struct({
      deleted: Schema.Number,
      conflicts: Schema.Array(required(200)),
    }),
    policy: { effect: "local", retry: "never" } as const,
  },
};
export type ViewerQuery = (typeof viewerOperations)["viewer-query"]["Type"];
export type ViewerDelete = (typeof viewerOperations)["viewer-delete"]["Type"];
export type ViewerEntry = typeof entry.Type;
