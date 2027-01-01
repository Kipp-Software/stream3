import * as Schema from "effect/Schema";
import type { AutomationRuntimeFields } from "./automation-value";
import { catalogSchema, defineCatalog } from "./automation-catalog-core";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const receiptId = text(512).check(
  Schema.makeFilter(
    (value) =>
      !Array.from(value).some(
        (character) =>
          character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      ) || "Use a receipt ID without control characters.",
  ),
);
const definition = { definition: text(100) };
const userId = text(200).check(
  Schema.makeFilter(
    (value) =>
      (new TextEncoder().encode(value).byteLength <= 200 &&
        !Array.from(value).some(
          (character) =>
            character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
        )) ||
      "Use a user ID up to 200 UTF-8 bytes without control characters.",
  ),
);
const user = {
  platform: Schema.Literals(["twitch", "youtube", "kick"]),
  userId,
};
const amount = { amount: text(100) };
const group = { groupName: text(100) };
const multipliers = { useMultipliers: Schema.Boolean };
const selected = {
  ...definition,
  platform: user.platform,
  userIds: Schema.Array(userId).check(Schema.isMaxLength(40)),
};
const delta = {
  ...selected,
  ...amount,
  ...multipliers,
  transactionId: receiptId,
};
const comparison = Schema.Literals(["above", "below", "at-least", "at-most"]);
const payoutKey = { ...definition, platform: user.platform, jobId: text(128) };
const payoutPlan = {
  ...payoutKey,
  ...amount,
  ...multipliers,
  mode: Schema.Literals(["review", "run"]),
};
const currency = {
  appId: text(80),
  platform: user.platform,
  accountId: text(200),
  currency: text(80),
};
const earningRule = Schema.Literals(["watch-time", "chat"]);
export const AutomationPointsOperationSchemas = defineCatalog({
  definitions: Schema.Struct({ type: Schema.Literal("definitions") }),
  rank: Schema.Struct({ type: Schema.Literal("rank"), ...definition, ...user }),
  cutoff: Schema.Struct({
    type: Schema.Literal("cutoff"),
    ...definition,
    platform: user.platform,
    cutoff: text(100),
    comparison,
    cursor: text(2048),
    limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 40 })),
  }),
  selected: Schema.Struct({ type: Schema.Literal("selected"), ...selected }),
  "preview-bulk": Schema.Struct({
    type: Schema.Literal("preview-bulk"),
    ...delta,
  }),
  "update-bulk": Schema.Struct({
    type: Schema.Literal("update-bulk"),
    ...delta,
    preview: text(128),
  }),
  "award-audience": Schema.Struct({
    type: Schema.Literal("award-audience"),
    ...payoutPlan,
    accountId: text(200),
    snapshot: text(36),
  }),
  "award-cutoff": Schema.Struct({
    type: Schema.Literal("award-cutoff"),
    ...payoutPlan,
    cutoff: text(100),
    comparison,
  }),
  "payout-job": Schema.Struct({
    type: Schema.Literal("payout-job"),
    ...payoutKey,
  }),
  "review-remaining": Schema.Struct({
    type: Schema.Literal("review-remaining"),
    ...payoutKey,
    preview: text(64),
  }),
  "commit-payout": Schema.Struct({
    type: Schema.Literal("commit-payout"),
    ...payoutKey,
    preview: text(64),
  }),
  "cancel-payout": Schema.Struct({
    type: Schema.Literal("cancel-payout"),
    ...payoutKey,
    preview: text(64),
  }),
  "payout-rules": Schema.Struct({
    type: Schema.Literal("payout-rules"),
    ...currency,
  }),
  "payout-state": Schema.Struct({
    type: Schema.Literal("payout-state"),
    ...currency,
    rule: earningRule,
    enabled: Schema.Boolean,
    expectedRevision: text(128),
  }),
  "definition-save": Schema.Struct({
    type: Schema.Literal("definition-save"),
    ...definition,
    initialBalance: text(100),
  }),
  "definition-get": Schema.Struct({
    type: Schema.Literal("definition-get"),
    ...definition,
  }),
  "definition-reset": Schema.Struct({
    type: Schema.Literal("definition-reset"),
    ...definition,
  }),
  "award-all": Schema.Struct({
    type: Schema.Literal("award-all"),
    ...definition,
    ...amount,
    ...multipliers,
  }),
  "award-group": Schema.Struct({
    type: Schema.Literal("award-group"),
    ...definition,
    ...group,
    ...amount,
    ...multipliers,
  }),
  "group-multiplier-get": Schema.Struct({
    type: Schema.Literal("group-multiplier-get"),
    ...definition,
    ...group,
  }),
  "group-multiplier-set": Schema.Struct({
    type: Schema.Literal("group-multiplier-set"),
    ...definition,
    ...group,
    multiplier: text(100),
  }),
  "group-multiplier-remove": Schema.Struct({
    type: Schema.Literal("group-multiplier-remove"),
    ...definition,
    ...group,
  }),
  receipts: Schema.Struct({
    type: Schema.Literal("receipts"),
    ...definition,
    ...user,
    limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 })),
    cursor: text(1024),
  }),
  leaderboard: Schema.Struct({
    type: Schema.Literal("leaderboard"),
    ...definition,
    offset: text(100),
    limit: Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 1, maximum: 100 }),
    ),
  }),
  get: Schema.Struct({ type: Schema.Literal("get"), ...definition, ...user }),
  check: Schema.Struct({
    type: Schema.Literal("check"),
    ...definition,
    ...user,
    ...amount,
  }),
  set: Schema.Struct({
    type: Schema.Literal("set"),
    ...definition,
    ...user,
    ...amount,
  }),
  award: Schema.Struct({
    type: Schema.Literal("award"),
    ...definition,
    ...user,
    ...amount,
    ...multipliers,
  }),
  "award-once": Schema.Struct({
    type: Schema.Literal("award-once"),
    ...definition,
    ...user,
    ...amount,
    ...multipliers,
    awardId: receiptId,
    stream: Schema.optional(
      Schema.Struct({
        id: text(200).check(Schema.isMinLength(1)),
        maximum: Schema.Int.check(
          Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
        ),
        tier: Schema.optional(
          Schema.Struct({
            groupName: text(100).check(Schema.isMinLength(1)),
            multiplier: Schema.Number.check(
              Schema.isBetween({ minimum: 0, maximum: 1000 }),
            ),
          }),
        ),
      }),
    ),
  }),
  update: Schema.Struct({
    type: Schema.Literal("update"),
    ...definition,
    ...user,
    ...amount,
    ...multipliers,
  }),
  reserve: Schema.Struct({
    type: Schema.Literal("reserve"),
    ...definition,
    ...user,
    ...amount,
    appId: text(80).check(Schema.isMinLength(1)),
    transactionId: receiptId,
  }),
  settle: Schema.Struct({
    type: Schema.Literal("settle"),
    ...definition,
    ...user,
    appId: text(80).check(Schema.isMinLength(1)),
    transactionId: receiptId,
    decision: Schema.Literals(["commit", "refund"]),
  }),
  "spend-once": Schema.Struct({
    type: Schema.Literal("spend-once"),
    ...definition,
    ...user,
    ...amount,
    spendId: receiptId,
  }),
  spend: Schema.Struct({
    type: Schema.Literal("spend"),
    ...definition,
    ...user,
    ...amount,
  }),
  reset: Schema.Struct({
    type: Schema.Literal("reset"),
    ...definition,
    ...user,
  }),
  delete: Schema.Struct({
    type: Schema.Literal("delete"),
    ...definition,
    ...user,
  }),
  "user-multiplier-get": Schema.Struct({
    type: Schema.Literal("user-multiplier-get"),
    ...definition,
    ...user,
  }),
  "user-multiplier-set": Schema.Struct({
    type: Schema.Literal("user-multiplier-set"),
    ...definition,
    ...user,
    multiplier: text(100),
  }),
  transfer: Schema.Struct({
    type: Schema.Literal("transfer"),
    ...definition,
    ...user,
    ...amount,
    targetPlatform: user.platform,
    targetUserId: userId,
  }),
});
export const AutomationPointsOperationSchema = catalogSchema(
  AutomationPointsOperationSchemas,
);
export type AutomationPointsOperation =
  typeof AutomationPointsOperationSchema.Type;
export type AutomationPointsKind = AutomationPointsOperation["type"];
export const pointsOperationLabels: Record<AutomationPointsKind, string> = {
  definitions: "List points definitions",
  rank: "Get viewer points and rank",
  cutoff: "Find balances by cutoff",
  selected: "Read selected balances",
  "preview-bulk": "Preview selected points update",
  "update-bulk": "Apply selected points update",
  "award-audience": "Award points to an audience snapshot",
  "award-cutoff": "Award points by balance cutoff",
  "payout-job": "Inspect a points payout",
  "review-remaining": "Review unpaid viewers after a payout conflict",
  "commit-payout": "Start a reviewed points payout",
  "cancel-payout": "Cancel a points payout",
  "payout-rules": "Read currency payout rules",
  "payout-state": "Set currency payout rule",
  "definition-save": "Create or update points definition",
  "definition-get": "Get points definition",
  "definition-reset": "Reset points definition",
  "award-all": "Award points to all",
  "award-group": "Award points to group",
  "group-multiplier-get": "Get group multiplier",
  "group-multiplier-set": "Set group multiplier",
  "group-multiplier-remove": "Remove group multiplier",
  receipts: "Find viewer receipts",
  leaderboard: "Get points leaderboard",
  get: "Get points",
  check: "Check points",
  set: "Set points",
  award: "Award points",
  "award-once": "Award points once",
  update: "Update points",
  spend: "Spend points",
  reserve: "Reserve points",
  settle: "Commit or refund reserved points",
  "spend-once": "Spend points once",
  reset: "Reset user points",
  delete: "Delete user points",
  "user-multiplier-get": "Get user multiplier",
  "user-multiplier-set": "Set user multiplier",
  transfer: "Transfer points",
};
export function newPointsOperation(
  type: AutomationPointsKind,
): AutomationPointsOperation {
  const base = { definition: "Points" };
  const viewer = { platform: "twitch" as const, userId: "{{userId}}" };
  const selection = {
    ...base,
    platform: viewer.platform,
    userIds: [viewer.userId],
  };
  const bulk = {
    ...selection,
    amount: "1",
    useMultipliers: false,
    transactionId: "",
  };
  const payout = { ...base, platform: viewer.platform, jobId: "" };
  const plan = {
    ...payout,
    amount: "1",
    useMultipliers: false,
    mode: "review" as const,
  };
  const wallet = {
    platform: viewer.platform,
    currency: "",
    accountId: "",
    appId: "",
  };
  switch (type) {
    case "definitions":
      return { type };
    case "rank":
      return { type, ...base, ...viewer };
    case "cutoff":
      return {
        type,
        ...base,
        platform: viewer.platform,
        cutoff: "0",
        comparison: "at-least",
        cursor: "",
        limit: 20,
      };
    case "selected":
      return { type, ...selection };
    case "preview-bulk":
      return { type, ...bulk };
    case "update-bulk":
      return { type, ...bulk, preview: "" };
    case "award-audience":
      return { type, ...plan, accountId: "", snapshot: "" };
    case "award-cutoff":
      return { type, ...plan, cutoff: "0", comparison: "at-least" };
    case "payout-job":
      return { type, ...payout };
    case "review-remaining":
    case "commit-payout":
    case "cancel-payout":
      return { type, ...payout, preview: "" };
    case "payout-rules":
      return { type, ...wallet };
    case "payout-state":
      return {
        type,
        ...wallet,
        rule: "chat",
        enabled: false,
        expectedRevision: "",
      };
    case "definition-save":
      return { type, ...base, initialBalance: "0" };
    case "definition-get":
    case "definition-reset":
      return { type, ...base };
    case "award-all":
      return { type, ...base, amount: "1", useMultipliers: false };
    case "award-group":
      return {
        type,
        ...base,
        groupName: "",
        amount: "1",
        useMultipliers: false,
      };
    case "group-multiplier-get":
    case "group-multiplier-remove":
      return { type, ...base, groupName: "" };
    case "group-multiplier-set":
      return { type, ...base, groupName: "", multiplier: "1" };
    case "receipts":
      return { type, ...base, ...viewer, limit: 10, cursor: "" };
    case "leaderboard":
      return { type, ...base, limit: 10, offset: "0" };
    case "get":
    case "reset":
    case "delete":
    case "user-multiplier-get":
      return { type, ...base, ...viewer };
    case "check":
    case "set":
    case "spend":
      return { type, ...base, ...viewer, amount: "1" };
    case "reserve":
      return {
        type,
        ...base,
        ...viewer,
        appId: "example.app",
        transactionId: "",
        amount: "1",
      };
    case "settle":
      return {
        type,
        ...base,
        ...viewer,
        appId: "example.app",
        transactionId: "",
        decision: "refund",
      };
    case "spend-once":
      return { type, ...base, ...viewer, amount: "1", spendId: "" };
    case "award-once":
      return {
        type,
        ...base,
        ...viewer,
        amount: "1",
        useMultipliers: false,
        awardId: "",
      };
    case "award":
    case "update":
      return { type, ...base, ...viewer, amount: "1", useMultipliers: false };
    case "user-multiplier-set":
      return { type, ...base, ...viewer, multiplier: "1" };
    case "transfer":
      return {
        type,
        ...base,
        ...viewer,
        amount: "1",
        targetPlatform: "twitch",
        targetUserId: "",
      };
  }
}

const balanceResult = {
  definition: Schema.String,
  platform: user.platform,
  user_id: Schema.String,
  points: Schema.Number,
};
const balanceSchema = Schema.Struct(balanceResult);
const definitionResult = Schema.Struct({
  definition: Schema.String,
  initial_balance: Schema.Number,
  revision: Schema.Number,
});
const affectedResult = Schema.Struct({
  definition: Schema.String,
  affected: Schema.Number,
});
const groupResult = Schema.Struct({
  definition: Schema.String,
  group_name: Schema.String,
  multiplier: Schema.Number,
});
const reservationResult = Schema.Struct({
  ...balanceResult,
  transaction_id: Schema.String,
  amount: Schema.Number,
  status: Schema.Literals([
    "reserved",
    "committed",
    "refunded",
    "insufficient",
  ]),
  replayed: Schema.Boolean,
});
const balanceRow = Schema.Struct({
  userId: Schema.String,
  points: Schema.Number,
});
const balancesPage = {
  definition: Schema.String,
  platform: user.platform,
  users: Schema.Array(balanceRow),
  userIds: Schema.Array(Schema.String),
};
const payoutResult = Schema.Struct({
  ...currency,
  revision: Schema.String,
  currencyEnabled: Schema.Boolean,
  rules: Schema.Array(
    Schema.Struct({
      rule: earningRule,
      enabled: Schema.Boolean,
      points: Schema.Number,
      minutes: Schema.Number,
      liveOnly: Schema.Boolean,
      excludeCommands: Schema.Boolean,
    }),
  ),
});
const bulkResult = Schema.Struct({
  definition: Schema.String,
  platform: user.platform,
  transactionId: Schema.String,
  preview: Schema.String,
  affected: Schema.Number,
  replayed: Schema.Boolean,
  changes: Schema.Array(
    Schema.Struct({
      userId: Schema.String,
      before: Schema.Number,
      amount: Schema.Number,
      after: Schema.Number,
    }),
  ),
});
const payoutProgress = Schema.Struct({
  ...payoutKey,
  preview: Schema.String,
  status: Schema.Literals([
    "review",
    "running",
    "completed",
    "cancelled",
    "conflict",
  ]),
  total: Schema.Number,
  applied: Schema.Number,
  amount: Schema.Number,
  useMultipliers: Schema.Boolean,
  plannedPoints: Schema.String,
  appliedPoints: Schema.String,
  conflicts: Schema.Number,
  asOf: Schema.Number,
  failure: Schema.NullOr(Schema.String),
  transactionId: Schema.NullOr(Schema.String),
});
const pointsOutputs = {
  "award-audience": payoutProgress,
  "award-cutoff": payoutProgress,
  "payout-job": payoutProgress,
  "review-remaining": payoutProgress,
  "commit-payout": payoutProgress,
  "cancel-payout": payoutProgress,
  definitions: Schema.Struct({ definitions: Schema.Array(definitionResult) }),
  rank: Schema.Struct({
    ...balanceResult,
    rank: Schema.NullOr(Schema.Number),
    total: Schema.Number,
  }),
  cutoff: Schema.Struct({
    ...balancesPage,
    nextCursor: Schema.NullOr(Schema.String),
  }),
  selected: Schema.Struct(balancesPage),
  "preview-bulk": bulkResult,
  "update-bulk": bulkResult,
  "payout-rules": payoutResult,
  "payout-state": payoutResult,
  reserve: reservationResult,
  settle: reservationResult,
  "definition-save": definitionResult,
  "definition-get": definitionResult,
  "definition-reset": affectedResult,
  "award-all": affectedResult,
  "award-group": affectedResult,
  "group-multiplier-get": groupResult,
  "group-multiplier-set": groupResult,
  "group-multiplier-remove": groupResult,
  receipts: Schema.Struct({
    receipts: Schema.Array(
      Schema.Struct({
        kind: Schema.Literals(["award", "spend", "hold", "bulk"]),
        id: Schema.String,
        status: Schema.String,
        amount: Schema.Number,
        points: Schema.Number,
        appId: Schema.String,
      }),
    ),
    nextCursor: Schema.NullOr(Schema.String),
  }),
  leaderboard: Schema.Struct({
    definition: Schema.String,
    count: Schema.Number,
    users: Schema.Array(
      Schema.Struct({
        ...balanceResult,
        definition: Schema.optional(Schema.String),
        rank: Schema.Number,
      }),
    ).check(Schema.isMaxLength(100)),
  }),
  get: balanceSchema,
  check: Schema.Struct({ ...balanceResult, sufficient: Schema.Boolean }),
  set: balanceSchema,
  award: balanceSchema,
  "award-once": Schema.Struct({
    ...balanceResult,
    award_id: Schema.String,
    awarded_amount: Schema.Number,
    replayed: Schema.Boolean,
  }),
  update: balanceSchema,
  spend: Schema.Struct({ ...balanceResult, spent: Schema.Boolean }),
  "spend-once": Schema.Struct({
    ...balanceResult,
    spent: Schema.Boolean,
    spend_id: Schema.String,
    spent_amount: Schema.Number,
    replayed: Schema.Boolean,
  }),
  reset: balanceSchema,
  delete: Schema.Struct({ ...balanceResult, deleted: Schema.Boolean }),
  "user-multiplier-get": Schema.Struct({
    ...balanceResult,
    multiplier: Schema.Number,
  }),
  "user-multiplier-set": Schema.Struct({
    ...balanceResult,
    multiplier: Schema.Number,
  }),
  transfer: Schema.Struct({
    ...balanceResult,
    target_points: Schema.Number,
    transferred: Schema.Boolean,
  }),
} satisfies Record<AutomationPointsKind, Schema.Top>;
const pointsReads = new Set<AutomationPointsKind>([
  "definitions",
  "rank",
  "cutoff",
  "selected",
  "preview-bulk",
  "payout-job",
  "payout-rules",
  "definition-get",
  "group-multiplier-get",
  "leaderboard",
  "receipts",
  "get",
  "check",
  "user-multiplier-get",
]);
export const pointsActionCatalog = Object.fromEntries(
  Object.entries(AutomationPointsOperationSchemas).map(([key, input]) => {
    const type = key as AutomationPointsKind;
    return [
      type,
      {
        input,
        output: pointsOutputs[type],
        label: pointsOperationLabels[type],
        create: () => newPointsOperation(type),
        policy: pointsReads.has(type)
          ? { effect: "read", retry: "safe" }
          : { effect: "write", retry: "never" },
      },
    ];
  }),
) as {
  [K in AutomationPointsKind]: {
    input: (typeof AutomationPointsOperationSchemas)[K];
    output: (typeof pointsOutputs)[K];
    label: string;
    create: () => Extract<AutomationPointsOperation, { type: K }>;
    policy: { effect: "read" | "write"; retry: "safe" | "never" };
  };
};

/** Drafts retain unfinished input; published operations require selected targets. */
export function automationPointsOperationSchema(draft: boolean) {
  return draft
    ? AutomationPointsOperationSchema
    : AutomationPointsOperationSchema.check(
        Schema.makeFilter((operation) => {
          if ("definition" in operation && !operation.definition.trim())
            return "Enter a points definition name.";
          if (
            "userIds" in operation &&
            (!operation.userIds.length ||
              operation.userIds.some((id) => !id.trim() || id !== id.trim()) ||
              new Set(operation.userIds).size !== operation.userIds.length)
          )
            return "Choose 1 to 40 distinct, exact viewer IDs.";
          for (const field of [
            "cutoff",
            "jobId",
            "snapshot",
            "accountId",
            "currency",
            "expectedRevision",
            "preview",
            "userId",
            "targetUserId",
            "groupName",
            "amount",
            "initialBalance",
            "multiplier",
            "offset",
            "awardId",
            "spendId",
            "transactionId",
            "appId",
          ] as const) {
            if (
              field in operation &&
              !String(operation[field as keyof typeof operation]).trim()
            )
              return `Enter ${field}.`;
          }
          return true;
        }),
      );
}

/** Reserve worst-case encoded result space before a points mutation commits. */
export function pointsExecutionOutput(
  operation: AutomationPointsOperation,
  mode: "capacity" | "preview",
): AutomationRuntimeFields {
  const capacity = mode === "capacity";
  const text = (max: number, example: string) =>
    capacity ? "\u0000".repeat(max) : example;
  const number = capacity ? Number.MAX_SAFE_INTEGER : 10;
  const definition = text(100, "Points");
  const balance = {
    definition,
    platform:
      operation.type === "leaderboard"
        ? "youtube"
        : "platform" in operation
          ? operation.platform
          : "twitch",
    user_id: capacity ? "\\".repeat(200) : "123",
    points: number,
  };
  const recipients = (count: number) =>
    Array.from({ length: capacity ? count : Math.min(count, 2) }, (_, i) =>
      capacity ? balance.user_id : String(i + 1),
    );
  switch (operation.type) {
    case "definitions":
      return {
        definitions: Array.from({ length: capacity ? 64 : 1 }, () => ({
          definition,
          initial_balance: number,
          revision: number,
        })),
      };
    case "rank":
      return { ...balance, rank: number, total: number };
    case "selected":
    case "cutoff": {
      const userIds = recipients(
        operation.type === "selected"
          ? operation.userIds.length
          : operation.limit,
      );
      const users = userIds.map((userId) => ({ userId, points: number }));
      return {
        definition,
        platform: operation.platform,
        users,
        userIds,
        ...(operation.type === "cutoff"
          ? { nextCursor: capacity ? "x".repeat(2048) : null }
          : {}),
      };
    }
    case "preview-bulk":
    case "update-bulk": {
      const changes = recipients(operation.userIds.length).map((userId) => ({
        userId,
        before: number,
        amount: capacity ? -number : 1,
        after: capacity ? number : number + 1,
      }));
      return {
        definition,
        platform: operation.platform,
        transactionId: capacity ? "\\".repeat(512) : "round-1",
        preview: "a".repeat(64),
        affected: changes.length,
        replayed: false,
        changes,
      };
    }
    case "award-audience":
    case "award-cutoff":
    case "payout-job":
    case "review-remaining":
    case "commit-payout":
    case "cancel-payout":
      return {
        definition,
        platform: operation.platform,
        jobId: text(128, "show-1"),
        preview: "x".repeat(64),
        status: capacity ? "completed" : "review",
        total: capacity ? 10000 : 2,
        applied: capacity ? 10000 : 0,
        amount: number,
        useMultipliers: false,
        appliedPoints: capacity ? "9".repeat(24) : "0",
        conflicts: capacity ? number : 0,
        plannedPoints: capacity ? "9".repeat(24) : "20",
        asOf: number,
        failure: capacity ? text(256, "") : null,
        transactionId: capacity ? text(96, "") : null,
      };
    case "payout-rules":
    case "payout-state":
      return {
        platform: operation.platform,
        appId: text(80, "example.currency"),
        accountId: text(200, "123"),
        currency: text(80, "stars"),
        revision: "x".repeat(36),
        currencyEnabled: false,
        rules: ["chat", "watch-time"].map((rule) => ({
          rule,
          enabled: false,
          points: number,
          minutes: number,
          liveOnly: false,
          excludeCommands: false,
        })),
      };
    case "definition-save":
    case "definition-get":
      return { definition, initial_balance: number, revision: number };
    case "definition-reset":
    case "award-all":
    case "award-group":
      return { definition, affected: capacity ? 10000 : 2 };
    case "group-multiplier-get":
    case "group-multiplier-set":
    case "group-multiplier-remove":
      return {
        definition,
        group_name: text(100, "Regulars"),
        multiplier: capacity ? 0.0000010000000000000002 : 2,
      };
    case "receipts":
      return {
        receipts: capacity
          ? Array.from({ length: operation.limit }, () => ({
              kind: "award",
              id: "x".repeat(512),
              status: "insufficient",
              amount: number,
              points: number,
              appId: "x".repeat(80),
            }))
          : [],
        nextCursor: capacity ? "x".repeat(1024) : null,
      };
    case "leaderboard":
      return {
        definition,
        count: operation.limit,
        users: Array.from(
          { length: capacity ? operation.limit : Math.min(operation.limit, 2) },
          (_, index) => ({
            rank: capacity ? 10000 : index + 1,
            platform: "youtube",
            user_id: capacity ? "\\".repeat(200) : String(index + 1),
            points: number,
          }),
        ),
      };
    case "reserve":
    case "settle":
      return {
        ...balance,
        transaction_id: text(512, "order:1"),
        amount: number,
        status: "insufficient",
        replayed: false,
      };
    case "spend-once":
      return {
        ...balance,
        spent: false,
        spend_id: text(512, "purchase:1:user:123"),
        spent_amount: number,
        replayed: false,
      };
    case "award-once":
      return {
        ...balance,
        award_id: text(512, "round:1:user:123"),
        awarded_amount: number,
        replayed: false,
      };
    case "check":
      return { ...balance, sufficient: false };
    case "spend":
      return { ...balance, spent: false };
    case "delete":
      return { ...balance, deleted: false };
    case "transfer":
      return { ...balance, target_points: number, transferred: false };
    case "user-multiplier-get":
    case "user-multiplier-set":
      return {
        ...balance,
        multiplier: capacity ? 0.0000010000000000000002 : 2,
      };
    case "get":
    case "set":
    case "award":
    case "update":
    case "reset":
      return balance;
  }
}
