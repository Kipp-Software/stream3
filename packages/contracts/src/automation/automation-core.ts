import { CustomFieldSchema } from "./custom-event";
import {
  connectorOperations,
  connectorDraftOperations,
  connectorCatalog,
  isConnectorOperation,
  connectorOutput,
} from "./automation-connectors";
import { loyaltyOperations, loyaltyCatalog } from "./loyalty";
import {
  snapshotOperations,
  snapshotCatalog,
  emotePageSize,
} from "./automation-snapshots";
import {
  dataOperations,
  dataCatalog,
  dataPreview,
} from "./automation-plugin-data";
export {
  collectionQueryError,
  collectionValueError,
} from "./automation-plugin-data";
export type {
  CollectionModel,
  DataOperation,
  DataCommand,
} from "./automation-plugin-data";
import { viewerOperations, viewerCatalog } from "./automation-viewer-query";
import { youtubeModerationIdentityByteLimit } from "../youtube/youtube-moderation";
export {
  viewerPopulation,
  viewerPopulations,
  viewerUserId,
} from "./automation-viewer-query";
export type {
  ViewerQuery,
  ViewerDelete,
  ViewerEntry,
} from "./automation-viewer-query";
import {
  CommunityRequestDraftInputSchema,
  CommunityRequestInputSchema,
  CommunityRequestOutputSchema,
} from "../community/requests";
import {
  CommunitySettingKeySchema,
  CommunitySettingValuesSchema,
} from "../community/settings";
import {
  storageOperationSchemas,
  storageDraftOperationSchemas,
  storageOperationCatalog,
} from "./automation-storage";
import * as Schema from "effect/Schema";
import { appFileOperations, appFileCatalog } from "./automation-app-files";
import { bindCatalog, catalogSchema } from "./automation-catalog-core";
import {
  AutomationRuntimeFieldsSchema,
  type AutomationRuntimeFields,
} from "./automation-value";
const cooldownSeconds = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: 86400 }),
);
export const AppCooldownSchema = Schema.Struct({
  group: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_-]{0,63}$/u)),
  globalSeconds: cooldownSeconds,
  viewerSeconds: cooldownSeconds,
  viewer: Schema.optional(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)),
  ),
  credits: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 })),
  consume: Schema.Literals(["attempt", "admission", "success"]),
  checkOnly: Schema.optional(Schema.Boolean),
});
export const coreOperationSchemas = {
  ...loyaltyOperations,
  ...snapshotOperations,
  ...connectorOperations,
  ...appFileOperations,
  "app-whisper-session": Schema.Struct({
    type: Schema.Literal("app-whisper-session"),
    appId: CommunitySettingKeySchema,
    state: Schema.Literals(["open", "close", "status", "release", "keep"]),
    userId: Schema.optional(Schema.String.check(Schema.isMaxLength(128))),
  }),
  "app-whisper-code": Schema.Struct({
    type: Schema.Literal("app-whisper-code"),
    appId: CommunitySettingKeySchema,
  }),
  "chat-retained": Schema.Struct({
    type: Schema.Literal("chat-retained"),
    ids: Schema.Array(
      Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
    ).check(Schema.isMinLength(1), Schema.isMaxLength(32)),
  }),
  "delete-message": Schema.Struct({
    type: Schema.Literal("delete-message"),
    platform: Schema.Literals(["twitch", "youtube", "kick"]),
    botId: Schema.optional(
      Schema.NonEmptyString.check(
        Schema.isMaxLength(youtubeModerationIdentityByteLimit),
      ),
    ),
    accountId: Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(youtubeModerationIdentityByteLimit),
    ),
    channelId: Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(youtubeModerationIdentityByteLimit),
    ),
    exemptUserIds: Schema.optional(
      Schema.Array(
        Schema.String.check(
          Schema.isMaxLength(youtubeModerationIdentityByteLimit),
        ),
      ).check(Schema.isMaxLength(100)),
    ),
  }),
  ...storageOperationSchemas,
  ...viewerOperations,
  ...dataOperations,
  "community-action": Schema.Struct({
    type: Schema.Literal("community-action"),
    appId: CommunitySettingKeySchema,
    slot: CommunitySettingKeySchema,
    parameters: AutomationRuntimeFieldsSchema,
    cooldown: Schema.optional(AppCooldownSchema),
  }),
  "community-timer": Schema.Struct({
    type: Schema.Literal("community-timer"),
    appId: CommunitySettingKeySchema,
    slot: CommunitySettingKeySchema,
    state: Schema.Literals(["enabled", "disabled", "toggle"]),
  }),
  "community-request": Schema.Struct({
    type: Schema.Literal("community-request"),
    ...CommunityRequestInputSchema.fields,
  }),
  "community-settings": Schema.Struct({
    type: Schema.Literal("community-settings"),
    appId: Schema.String.check(Schema.isMaxLength(80)),
  }),
  "user-in-group": Schema.Struct({
    type: Schema.Literal("user-in-group"),
    platform: Schema.Literals(["twitch", "youtube", "kick"]),
    userId: Schema.String.check(Schema.isMaxLength(512)),
    groupName: Schema.String.check(Schema.isMaxLength(100)),
  }),
  "user-group-members": Schema.Struct({
    type: Schema.Literal("user-group-members"),
    cursor: Schema.optional(Schema.String.check(Schema.isMaxLength(96))),
    groupName: Schema.String.check(Schema.isMaxLength(100)),
  }),
  "clear-temporary": Schema.Struct({
    type: Schema.Literal("clear-temporary"),
    scope: Schema.Literals(["global", "viewers"]),
  }),
  "emit-event": Schema.Struct({
    type: Schema.Literal("emit-event"),
    name: Schema.String.check(Schema.isMaxLength(100)),
    fields: AutomationRuntimeFieldsSchema,
    contract: Schema.optional(CustomFieldSchema),
    share: Schema.optional(
      Schema.Array(Schema.String.check(Schema.isBetweenLength(1, 100))).check(
        Schema.isBetweenLength(1, 32),
        Schema.isUnique(),
      ),
    ),
  }),
};
/** A custom event carries its name and the emitter's arbitrary runtime fields. */
export function validCustomEventFields({
  name,
  ...fields
}: AutomationRuntimeFields) {
  return (
    typeof name === "string" &&
    !!name.trim() &&
    Schema.is(coreOperationSchemas["emit-event"])({
      type: "emit-event",
      name,
      fields,
    })
  );
}
export const AutomationCoreOperationSchema =
  catalogSchema(coreOperationSchemas);
export const AutomationCoreOperationDraftSchema = catalogSchema({
  ...coreOperationSchemas,
  ...storageDraftOperationSchemas,
  ...connectorDraftOperations,
  "community-request": Schema.Struct({
    type: Schema.Literal("community-request"),
    ...CommunityRequestDraftInputSchema.fields,
  }),
});
export type AutomationCoreOperation = typeof AutomationCoreOperationSchema.Type;
export const coreOperationCatalog = bindCatalog(coreOperationSchemas, {
  ...loyaltyCatalog,
  ...snapshotCatalog,
  ...connectorCatalog,
  ...appFileCatalog,
  "app-whisper-session": {
    output: Schema.Struct({
      open: Schema.Boolean,
      reserved: Schema.Number,
      capacity: Schema.Number,
      pending: Schema.String,
    }),
    policy: { effect: "write", retry: "never" },
  },
  "app-whisper-code": {
    output: Schema.Struct({
      open: Schema.Boolean,
      reserved: Schema.Number,
      accepted: Schema.Boolean,
      delivery: Schema.Literals([
        "closed",
        "duplicate",
        "pending",
        "unconfirmed",
        "rejected",
      ]),
    }),
    policy: { effect: "write", retry: "never" },
  },
  "chat-retained": {
    output: Schema.Struct({
      retained: Schema.Array(Schema.Boolean).check(Schema.isMaxLength(32)),
    }),
    policy: { effect: "read", retry: "safe" },
  },
  "delete-message": {
    output: Schema.Struct({
      status: Schema.Literals([
        "unavailable",
        "exempt",
        "deleted",
        "already-deleted",
        "insufficient-role",
        "rejected",
        "uncertain",
        "pending",
      ]),
    }),
    policy: { effect: "write", retry: "never" },
  },
  ...storageOperationCatalog,
  ...viewerCatalog,
  ...dataCatalog,
  "community-action": {
    output: Schema.Struct({
      runId: Schema.String.check(Schema.isMaxLength(36)),
      accepted: Schema.Boolean,
      limited: Schema.optional(Schema.Boolean),
      pending: Schema.optional(Schema.Boolean),
      remainingSeconds: Schema.optional(Schema.Int),
    }),
    policy: { effect: "local", retry: "never" },
  },
  "community-timer": {
    output: Schema.Struct({ affected: Schema.Int }),
    policy: { effect: "local", retry: "never" },
  },
  "community-request": {
    output: CommunityRequestOutputSchema,
    policy: { effect: "write", retry: "never" },
  },
  "community-settings": {
    output: Schema.Struct({ values: CommunitySettingValuesSchema }),
    policy: { effect: "read", retry: "safe" } as const,
  },
  "user-in-group": {
    output: Schema.Struct({ member: Schema.Boolean }),
    policy: { effect: "read", retry: "safe" },
  },
  "user-group-members": {
    output: Schema.Struct({
      nextCursor: Schema.optional(Schema.String.check(Schema.isMaxLength(96))),
      group_id: Schema.String.check(Schema.isMaxLength(100)),
      group_name: Schema.String.check(Schema.isMaxLength(100)),
      count: Schema.Number.check(
        Schema.isInt(),
        Schema.isBetween({ minimum: 0, maximum: 40 }),
      ),
      members: Schema.Array(
        Schema.Struct({
          platform: Schema.Literals(["twitch", "youtube", "kick"]),
          user_id: Schema.String.check(Schema.isMaxLength(512)),
        }),
      ).check(Schema.isMaxLength(40)),
    }),
    policy: { effect: "read", retry: "safe" } as const,
  },
  "clear-temporary": {
    output: Schema.Struct({ cleared: Schema.Number }),
    policy: { effect: "local", retry: "never" } as const,
  },
  "emit-event": {
    output: Schema.Struct({ accepted: Schema.Number }),
    policy: { effect: "local", retry: "never" } as const,
  },
});

const maxParticipation = {
  watchMinutes: Number.MAX_SAFE_INTEGER,
  messages: Number.MAX_SAFE_INTEGER,
  firstSeenAt: Number.MAX_SAFE_INTEGER,
  lastSeenAt: Number.MAX_SAFE_INTEGER,
  firstChatAt: Number.MAX_SAFE_INTEGER,
  lastChatAt: Number.MAX_SAFE_INTEGER,
};
const maxAttendance = { ...maxParticipation, streamId: "x".repeat(512) };

export function coreExecutionOutput(
  operation: AutomationCoreOperation,
  mode: "capacity" | "preview",
): AutomationRuntimeFields {
  const capacity = mode === "capacity";
  if (isConnectorOperation(operation))
    return connectorOutput(operation, capacity);
  switch (operation.type) {
    case "app-whisper-session":
      return {
        open: false,
        reserved: capacity ? 40 : 0,
        capacity: capacity ? 40 : 0,
        pending: capacity ? "9".repeat(2600) : "",
      };
    case "app-whisper-code":
      return {
        open: false,
        reserved: capacity ? 40 : 0,
        accepted: false,
        delivery: "unconfirmed",
      };
    case "community-action":
      return {
        accepted: false,
        runId: capacity ? "x".repeat(36) : "",
        ...(operation.cooldown || capacity
          ? {
              limited: false,
              pending: false,
              remainingSeconds: capacity ? 4320000 : 0,
            }
          : {}),
      };
    case "community-timer":
      return { affected: capacity ? 1 : 0 };
    case "app-file-processes":
      return {
        items: capacity
          ? Array.from({ length: 40 }, () => ({
              executable: "x".repeat(200),
              folder: "x".repeat(200),
            }))
          : [],
        truncated: false,
      };
    case "app-file-list":
      return {
        names: capacity
          ? Array.from({ length: 20 }, () => "x".repeat(160))
          : [],
        nextCursor: capacity ? "x".repeat(160) : null,
      };
    case "app-file-read":
      return {
        text: capacity ? "x".repeat(10000) : "",
        bytes: capacity ? 65536 : 0,
      };
    case "app-file-write":
      return { bytes: capacity ? 65536 : 0 };
    case "app-sound-play":
      return { found: false, completed: false };
    case "app-image-open":
      return {
        handle: "00000000-0000-0000-0000-000000000000",
        bytes: capacity ? 8388608 : 0,
        width: capacity ? 3840 : 0,
        height: capacity ? 8192 : 0,
        expiresAt: capacity ? Number.MAX_SAFE_INTEGER : 0,
        display: false,
        canUpload: false,
        mime: "image/jpeg",
      };
    case "app-image-discord":
      return { message_id: capacity ? "9".repeat(20) : "", confirmed: false };
    case "app-image-resize":
      return {
        bytes: capacity ? 12582912 : 0,
        width: capacity ? 3840 : 0,
        height: capacity ? 8192 : 0,
      };
    case "community-request":
      return {
        status: 200,
        fields: capacity
          ? Object.fromEntries(
              Array.from({ length: 6 }, (_, i) => [
                `result${i}`,
                "x".repeat(10000),
              ]),
            )
          : {},
      };
    case "emote-catalog":
      return {
        provider: operation.platform,
        catalog: operation.catalog,
        total: capacity ? emotePageSize : 0,
        accountId: "preview",
        revision: "0000000000000000",
        resources: capacity
          ? Array.from({ length: emotePageSize }, (_, i) => ({
              kind: "emote",
              id: String(i),
              name: "x".repeat(100),
              imageUrl:
                "https://cdn.7tv.app/emote/" + "x".repeat(100) + "/4x.webp",
            }))
          : [],
        nextOffset: null,
      };
    case "currency-get":
      return { balance: capacity ? Number.MAX_SAFE_INTEGER : 0 };
    case "currency-spend":
      return {
        balance: capacity ? Number.MAX_SAFE_INTEGER : 0,
        status: "insufficient",
        replayed: false,
      };
    case "audience-stats":
      if (capacity)
        return {
          lifetime: {
            ...maxParticipation,
            streamsAttended: Number.MAX_SAFE_INTEGER,
          },
          currentStream: maxAttendance,
        };
      return {
        lifetime: {
          watchMinutes: 0,
          messages: 0,
          streamsAttended: 0,
          firstSeenAt: null,
          lastSeenAt: null,
          firstChatAt: null,
          lastChatAt: null,
        },
        currentStream: null,
      };
    case "audience-history":
      return {
        entries: capacity
          ? Array.from({ length: operation.limit ?? 20 }, () => ({
              ...maxAttendance,
            }))
          : [],
        nextCursor: capacity ? Number.MAX_SAFE_INTEGER : null,
      };
    case "broadcast-snapshot":
      return {
        provider: operation.platform,
        accountId: "preview",
        revision: "0000000000000000",
        state: "unknown",
        observedAt: null,
        sessionId: null,
        visibility: null,
        audience: null,
        activeChat: null,
      };
    case "chat-retained":
      return { retained: operation.ids.map(() => false) };
    case "delete-message":
      return { status: capacity ? "insufficient-role" : "unavailable" };
    case "viewer-query":
      return {
        entries: capacity
          ? Array.from({ length: operation.limit }, () => ({
              userId: "x".repeat(200),
              login: "x".repeat(256),
              name: "x".repeat(256),
              ...(operation.includeAliases
                ? {
                    aliases: Array.from({ length: 4 }, () => ({
                      login: "x".repeat(256),
                      name: "x".repeat(256),
                      observedAt: Number.MAX_SAFE_INTEGER,
                    })),
                  }
                : {}),
              revision: "x".repeat(64),
              value: "x".repeat(1024),
              exists: true,
              deleted: false,
              omitted: false,
            }))
          : [],
        total: capacity ? 50000 : 0,
        ...(operation.rankUserId
          ? {
              rank: capacity ? 50000 : null,
              score: capacity ? Number.MAX_VALUE : null,
            }
          : {}),
        ...(operation.compareScore !== undefined
          ? { ahead: capacity ? 50000 : 0, tied: capacity ? 50000 : 0 }
          : {}),
        preview: capacity ? "x".repeat(64) : "",
        nextCursor: capacity ? "x".repeat(200) : null,
        changesCursor: capacity ? "x".repeat(200) : "",
      };
    case "viewer-delete":
      return {
        deleted: 0,
        conflicts: capacity ? operation.rows.map(() => "x".repeat(200)) : [],
      };
    case "collection-query":
    case "collection-transaction":
    case "collection-batch":
    case "view-query":
    case "viewer-batch":
    case "audience-query":
      return dataPreview(operation, capacity);
    case "collection-get":
      return {
        entry: capacity
          ? {
              key: operation.key,
              revision: Number.MAX_SAFE_INTEGER,
              value: "x".repeat(2048),
            }
          : null,
      };
    case "collection-list":
      return {
        entries: capacity
          ? Array.from({ length: operation.limit }, () => ({
              key: "x".repeat(100),
              revision: Number.MAX_SAFE_INTEGER,
              value: "x".repeat(2048),
            }))
          : [],
        nextCursor: capacity ? "x".repeat(100) : null,
      };
    case "collection-mutate":
      return {
        revision: capacity ? Number.MAX_SAFE_INTEGER : 1,
        changed: operation.changes.length,
      };
    case "job-schedule":
      return {
        revision: capacity ? Number.MAX_SAFE_INTEGER : 1,
        dueAt: operation.dueAt,
      };
    case "job-cancel":
      return {
        revision: capacity ? Number.MAX_SAFE_INTEGER : 1,
        cancelled: true,
      };
    case "job-list":
      return {
        jobs: capacity
          ? Array.from({ length: operation.limit }, () => ({
              key: "x".repeat(100),
              revision: Number.MAX_SAFE_INTEGER,
              dueAt: Number.MAX_SAFE_INTEGER,
              intervalMs: 31536000000,
              event: "x".repeat(100),
              status: "scheduled",
            }))
          : [],
        nextCursor: capacity ? "x".repeat(100) : null,
      };
    case "community-settings":
      return {
        values: capacity
          ? Object.fromEntries(
              Array.from({ length: 40 }, (_, i) => [
                `setting_${i}`,
                "x".repeat(900),
              ]),
            )
          : {},
      };
    case "user-in-group":
      return { member: false };
    case "user-group-members":
      return {
        group_id: "x".repeat(capacity ? 100 : 1),
        group_name: operation.groupName,
        ...(capacity ? { nextCursor: "x".repeat(96) } : {}),
        count: capacity ? 40 : 0,
        members: capacity
          ? Array.from({ length: 40 }, () => ({
              platform: "twitch",
              user_id: "x".repeat(512),
            }))
          : [],
      };
    case "clear-temporary":
      return { cleared: capacity ? 50000 : 0 };
    case "emit-event":
      return { accepted: capacity ? 4096 : 0 };
  }
}
