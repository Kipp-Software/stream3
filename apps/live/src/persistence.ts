import { liveStorageVersion } from "@stream3/live/installation";
import { identifyStorage } from "@stream3/live/storage";
import { widgetSql } from "@stream3/live/overlay-widgets";
import { communityExtensionsSql } from "@stream3/live/community/extensions-schema";
import { communityResourcesSql } from "../../../packages/live/src/community/resources-schema.ts";
import { valueUsageSql } from "../../../packages/live/src/automation/value-capacity.ts";
import { automationStorageSql } from "../../../packages/live/src/automation/storage-schema.ts";
import { developerEventRoute } from "../../../packages/live/src/developer/schema.ts";
import { pointsSchemaSql } from "../../../packages/live/src/automation/points-schema.ts";
import { audienceSchemaSql } from "../../../packages/live/src/audience-schema.ts";
import { loyaltySchemaSql } from "../../../packages/live/src/loyalty-schema.ts";
import { coreProcessSchemaSql } from "../../../packages/live/src/automation/core-processes-schema.ts";
import { randomUUID } from "node:crypto";
import * as Effect from "effect/Effect";
import { eq, sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { DatabaseConnection } from "@stream3/workflows/database";
import { RequestError } from "@stream3/workflows/errors";
import type {
  Asset,
  PublicationActivation,
  PublicationReceipt,
} from "@stream3/contracts";

export const liveIdentity = sqliteTable("live_identity", {
  id: integer().primaryKey(),
  hostId: text("host_id").notNull(),
  schemaVersion: integer("schema_version").notNull(),
});
export const liveProcess = sqliteTable("live_process", {
  id: integer().primaryKey(),
  pid: integer().notNull(),
});
export const liveAssets = sqliteTable("live_assets", {
  id: text().primaryKey(),
  hash: text().notNull(),
  metadata: text({ mode: "json" }).$type<Asset>().notNull(),
});
// The selected target can become unavailable. Never silently fall back to
// another production after removal or reuse of a WebSocket address.
export const automationShowSource = sqliteTable("automation_show_source", {
  id: integer().primaryKey(),
  connectionId: text("connection_id").notNull(),
});
export const obsStudioConnections = sqliteTable("obs_studio_connections", {
  id: text().primaryKey(),
  name: text().notNull(),
  address: text().notNull().unique(),
});
export const livePublications = sqliteTable("live_publications", {
  overlayId: text("overlay_id").primaryKey(),
  generation: integer().notNull(),
  operationId: text("operation_id").notNull(),
  publication: text({ mode: "json" }).$type<
    PublicationActivation["publication"]
  >(),
});
export const publicationReceipts = sqliteTable("publication_receipts", {
  operationId: text("operation_id").primaryKey(),
  contentHash: text("content_hash").notNull(),
  receipt: text({ mode: "json" }).$type<PublicationReceipt>().notNull(),
});

/** One unresolved external preparation per overlay; success replaces it with a receipt. */
export const publicationPreparations = sqliteTable("publication_preparations", {
  overlayId: text("overlay_id").primaryKey(),
  operationId: text("operation_id").notNull().unique(),
  contentHash: text("content_hash").notNull(),
  attempt: integer().notNull(),
  outcome: text({ mode: "json" })
    .$type<
      | { status: "inspecting" | "started" | "released" }
      | { status: "failed" | "rejected"; message: string }
    >()
    .notNull(),
});

// Chat admission must not count the entire retained population on every input.
// The grouping key is immutable. Expiry, cascades and rollbacks update the same counter.
function intakeCounters(name: "automation_input" | "observed_user") {
  const { table, group, keys } =
    name === "observed_user"
      ? {
          table: "observed_known_users",
          group: "platform",
          keys: ["twitch", "kick", "youtube", "joysticktv"],
        }
      : {
          table: "automation_input_receipts",
          group: "kind",
          keys: ["chat", "durable"],
        };
  return [
    `CREATE TABLE IF NOT EXISTS ${name}_totals(${group} TEXT PRIMARY KEY,n INTEGER NOT NULL)`,
    ...keys.map(
      (key) =>
        `INSERT INTO ${name}_totals SELECT '${key}',(SELECT count(*) FROM ${table} WHERE ${group}='${key}') WHERE NOT EXISTS(SELECT 1 FROM ${name}_totals WHERE ${group}='${key}')`,
    ),
    `CREATE TRIGGER IF NOT EXISTS ${name}_insert AFTER INSERT ON ${table} BEGIN INSERT INTO ${name}_totals VALUES(NEW.${group},1) ON CONFLICT(${group}) DO UPDATE SET n=n+1; END`,
    `CREATE TRIGGER IF NOT EXISTS ${name}_delete AFTER DELETE ON ${table} BEGIN UPDATE ${name}_totals SET n=n-1 WHERE ${group}=OLD.${group}; END`,
  ];
}

/** Fresh live schema. This owner never reads or migrates studio storage. */
export const initializeLive = (hostId: string, directory?: string) =>
  Effect.gen(function* () {
    const db = yield* DatabaseConnection;
    yield* db.transaction(() =>
      Effect.gen(function* () {
        yield* identifyStorage(db, "live", directory);
        yield* db.run(
          sql.raw(
            "CREATE TABLE IF NOT EXISTS live_identity(id INTEGER PRIMARY KEY CHECK(id=1), host_id TEXT NOT NULL, schema_version INTEGER NOT NULL)",
          ),
        );
        const identity = yield* db
          .select()
          .from(liveIdentity)
          .where(eq(liveIdentity.id, 1))
          .get();
        if (
          identity &&
          (identity.hostId !== hostId ||
            identity.schemaVersion !== liveStorageVersion)
        )
          return yield* Effect.fail(
            new RequestError(
              "Live database identity or schema does not match",
              409,
            ),
          );
        if (!identity)
          yield* db
            .insert(liveIdentity)
            .values({ id: 1, hostId, schemaVersion: liveStorageVersion });
        for (const statement of [
          widgetSql,
          "CREATE TABLE IF NOT EXISTS developer_event_state(id INTEGER PRIMARY KEY,epoch TEXT NOT NULL,head INTEGER NOT NULL,floor INTEGER NOT NULL,bytes INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS developer_events(sequence INTEGER PRIMARY KEY,created_at INTEGER NOT NULL,bytes INTEGER NOT NULL,event TEXT NOT NULL)",
          "DROP INDEX IF EXISTS developer_events_delivery",
          `CREATE INDEX IF NOT EXISTS developer_event_routes ON developer_events(${developerEventRoute},sequence,json_extract(event, '$.data.key'))`,
          "CREATE INDEX IF NOT EXISTS developer_events_age ON developer_events(created_at)",
          "CREATE TABLE IF NOT EXISTS developer_stream_observations(sequence INTEGER PRIMARY KEY,account_id TEXT NOT NULL,event TEXT NOT NULL,observed_at INTEGER NOT NULL,facts TEXT NOT NULL,UNIQUE(account_id,event))",
          "CREATE INDEX IF NOT EXISTS developer_events_identity ON developer_events(json_extract(event, '$.id'))",
          "CREATE TABLE IF NOT EXISTS developer_settings(id INTEGER PRIMARY KEY,json TEXT NOT NULL)",
          'CREATE TABLE IF NOT EXISTS developer_grants(id TEXT PRIMARY KEY,name TEXT NOT NULL,hash TEXT NOT NULL UNIQUE,action_ids TEXT NOT NULL,transport TEXT NOT NULL,expires_at INTEGER NOT NULL,created_at INTEGER NOT NULL,events TEXT NOT NULL DEFAULT \'{"actionIds":[],"variables":[]}\',access TEXT NOT NULL DEFAULT \'{"variables":[],"operations":[]}\')',
          "CREATE TABLE IF NOT EXISTS developer_receipts(principal TEXT NOT NULL,request_id TEXT NOT NULL,fingerprint TEXT NOT NULL,run_id TEXT,accepted_at INTEGER NOT NULL,PRIMARY KEY(principal,request_id))",
          "CREATE INDEX IF NOT EXISTS developer_receipts_age ON developer_receipts(accepted_at)",
          "CREATE TABLE IF NOT EXISTS developer_companions(grant_id TEXT PRIMARY KEY,installation_id TEXT NOT NULL UNIQUE,feeds TEXT NOT NULL,start_sequence INTEGER NOT NULL,last_seen_at INTEGER,test_requested_at INTEGER,test_passed_at INTEGER,acknowledged INTEGER NOT NULL DEFAULT 0,expired INTEGER NOT NULL DEFAULT 0,exhausted INTEGER NOT NULL DEFAULT 0,ack_id TEXT,ack_lease TEXT)",
          "CREATE TABLE IF NOT EXISTS companion_commands(sequence INTEGER PRIMARY KEY,grant_id TEXT NOT NULL,id TEXT NOT NULL UNIQUE,feed TEXT NOT NULL,payload TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,attempt INTEGER NOT NULL DEFAULT 0,lease TEXT,lease_until INTEGER NOT NULL DEFAULT 0)",
          "CREATE INDEX IF NOT EXISTS companion_head ON companion_commands(grant_id,sequence)",
          "CREATE TRIGGER IF NOT EXISTS developer_companion_revoke AFTER DELETE ON developer_grants BEGIN DELETE FROM companion_commands WHERE grant_id=OLD.id; DELETE FROM developer_companions WHERE grant_id=OLD.id; END",
          "CREATE TABLE IF NOT EXISTS automation_deployment(id INTEGER PRIMARY KEY CHECK(id=1),request TEXT NOT NULL,receipt TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS automation_midi(id INTEGER PRIMARY KEY,revision INTEGER NOT NULL,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS elgato_deck_settings(id INTEGER PRIMARY KEY,revision INTEGER NOT NULL,enabled INTEGER NOT NULL,mcp INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS elgato_studio_configuration(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS elgato_camera_hub_configuration(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS elgato_wave_link_configuration(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS wave_link_3_configuration(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,configuration TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS elgato_control_center_devices(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS core_desktop_watches(id TEXT PRIMARY KEY,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS core_desktop_inputs(id TEXT PRIMARY KEY,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS core_voice_commands(id TEXT PRIMARY KEY,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS automation_controls(id TEXT PRIMARY KEY,name TEXT NOT NULL,hash TEXT NOT NULL UNIQUE,action_ids TEXT NOT NULL,created_at INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS automation_hotkeys(automation_id TEXT PRIMARY KEY,accelerator TEXT NOT NULL UNIQUE)",
          "CREATE TABLE IF NOT EXISTS automation_device_grants(device_id TEXT PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,action_ids TEXT NOT NULL)",
          'CREATE TABLE IF NOT EXISTS twitch_gift_batches(receiver TEXT NOT NULL,origin TEXT NOT NULL,"batchId" TEXT NOT NULL,total INTEGER NOT NULL,tier TEXT NOT NULL,"actorId" TEXT,anonymous INTEGER NOT NULL,received INTEGER NOT NULL,conflicted INTEGER NOT NULL,PRIMARY KEY(receiver,origin,"batchId"))',
          'CREATE TABLE IF NOT EXISTS twitch_gift_batch_recipients(receiver TEXT NOT NULL,origin TEXT NOT NULL,"batchId" TEXT NOT NULL,recipients TEXT NOT NULL,"overLimit" INTEGER NOT NULL,conflicted INTEGER NOT NULL,completed INTEGER NOT NULL,PRIMARY KEY(receiver,origin,"batchId"))',
          'CREATE INDEX IF NOT EXISTS twitch_gift_batches_age ON twitch_gift_batches(received,receiver,origin,"batchId")',
          "CREATE TABLE IF NOT EXISTS custom_event_sequence(slot INTEGER PRIMARY KEY CHECK(slot=1),sequence INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS external_messages(id TEXT PRIMARY KEY,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS activities(id TEXT PRIMARY KEY,created TEXT NOT NULL,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS retired_chat_activities(id TEXT PRIMARY KEY REFERENCES activities(id) ON DELETE CASCADE)",
          "CREATE TABLE IF NOT EXISTS metric_sources(id TEXT PRIMARY KEY,json TEXT NOT NULL,kick_metadata TEXT)",
          "CREATE TABLE IF NOT EXISTS metrics(key TEXT PRIMARY KEY,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS variables(id INTEGER PRIMARY KEY,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS metric_receipts(source TEXT NOT NULL,id TEXT NOT NULL,received INTEGER NOT NULL,fingerprint TEXT,PRIMARY KEY(source,id))",
          "CREATE INDEX IF NOT EXISTS bridge_message_age ON metric_receipts(received) WHERE fingerprint GLOB 'bridge-message:*'",
          "CREATE INDEX IF NOT EXISTS bridge_message_source_age ON metric_receipts(source,received) WHERE fingerprint GLOB 'bridge-message:*'",
          "CREATE INDEX IF NOT EXISTS bridge_notice_source_age ON metric_receipts(source,received) WHERE fingerprint GLOB 'bridge-notice:*'",
          "CREATE INDEX IF NOT EXISTS metric_receipt_age ON metric_receipts(received)",
          'CREATE TABLE IF NOT EXISTS youtube_gift_observations(id TEXT PRIMARY KEY,"accountId" TEXT NOT NULL,"liveChatId" TEXT NOT NULL,"messageId" TEXT NOT NULL,"publishedAt" INTEGER NOT NULL,"authorId" TEXT,canonical INTEGER NOT NULL)',
          'CREATE TABLE IF NOT EXISTS youtube_gift_versions(id TEXT PRIMARY KEY,"giftId" TEXT NOT NULL,"publishedAt" INTEGER NOT NULL,fingerprint TEXT NOT NULL)',
          'CREATE TABLE IF NOT EXISTS youtube_broadcast_accounts("accountId" TEXT PRIMARY KEY,json TEXT NOT NULL)',
          'CREATE TABLE IF NOT EXISTS youtube_broadcast_frames(id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,"receivedAt" INTEGER NOT NULL)',
          'CREATE TABLE IF NOT EXISTS youtube_poll_observations(id TEXT PRIMARY KEY,terminal INTEGER NOT NULL,"lastObservedAt" INTEGER NOT NULL,json TEXT NOT NULL)',
          'CREATE TABLE IF NOT EXISTS youtube_poll_deliveries(id TEXT PRIMARY KEY,"pollId" TEXT NOT NULL,"observedAt" INTEGER NOT NULL,fingerprint TEXT NOT NULL)',
          "CREATE TABLE IF NOT EXISTS metric_events(source TEXT NOT NULL,id TEXT NOT NULL,type TEXT NOT NULL,json TEXT NOT NULL,received INTEGER NOT NULL,PRIMARY KEY(source,id))",
          "CREATE TABLE IF NOT EXISTS latest_custom_events(source TEXT PRIMARY KEY REFERENCES metric_sources(id) ON DELETE CASCADE,id TEXT NOT NULL,type TEXT NOT NULL,json TEXT NOT NULL,received INTEGER NOT NULL)",
          `INSERT OR IGNORE INTO latest_custom_events(source,id,type,json,received)
           SELECT source,id,type,json,received FROM (
             SELECT e.*,row_number() OVER(PARTITION BY source ORDER BY received DESC,e.rowid DESC) AS position
             FROM metric_events e JOIN metric_sources s ON s.id=e.source WHERE json_extract(s.json,'$.kind')='custom'
           ) WHERE position=1`,
          "CREATE TABLE IF NOT EXISTS alert_thresholds(identity TEXT PRIMARY KEY,above INTEGER NOT NULL,fired INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS automation_definitions(id TEXT PRIMARY KEY,json TEXT NOT NULL,deployed TEXT)",
          `CREATE TABLE IF NOT EXISTS automation_first_words_accounts(provider TEXT NOT NULL,"accountId" TEXT NOT NULL,epoch TEXT NOT NULL,"startedAt" INTEGER NOT NULL,"resetAt" INTEGER,"ruleRevision" TEXT NOT NULL DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))),2) || '-8' || substr(lower(hex(randomblob(2))),2) || '-' || lower(hex(randomblob(6)))),"resetAfterHours" INTEGER,"viewerCount" INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(provider,"accountId"))`,
          'CREATE TABLE IF NOT EXISTS automation_first_words_lifecycle(id INTEGER PRIMARY KEY CHECK(id=1),"runId" TEXT,state TEXT NOT NULL,"stoppedAt" INTEGER,startup TEXT)',
          'CREATE TABLE IF NOT EXISTS automation_first_words_seen(provider TEXT NOT NULL,"accountId" TEXT NOT NULL,epoch TEXT NOT NULL,"userId" TEXT NOT NULL,PRIMARY KEY(provider,"accountId",epoch,"userId")) WITHOUT ROWID',
          'CREATE TRIGGER IF NOT EXISTS first_words_viewer_insert AFTER INSERT ON automation_first_words_seen BEGIN UPDATE automation_first_words_accounts SET "viewerCount"="viewerCount"+1 WHERE provider=NEW.provider AND "accountId"=NEW."accountId" AND epoch=NEW.epoch; END',
          'CREATE TABLE IF NOT EXISTS twitch_hype_train_observations("accountId" TEXT NOT NULL,"trainId" TEXT NOT NULL,"highWater" INTEGER NOT NULL,terminal INTEGER NOT NULL,"retainedAt" INTEGER NOT NULL,PRIMARY KEY("accountId","trainId"))',
          'CREATE TABLE IF NOT EXISTS twitch_channel_metadata_state(id INTEGER PRIMARY KEY CHECK(id=1),"accountId" TEXT NOT NULL,epoch TEXT NOT NULL,title TEXT NOT NULL,"categoryId" TEXT NOT NULL,"categoryName" TEXT NOT NULL,"boxArt" TEXT NOT NULL)',
          'CREATE TABLE IF NOT EXISTS twitch_hype_train_generation(id INTEGER PRIMARY KEY CHECK(id=1),"accountId" TEXT NOT NULL,generation TEXT NOT NULL)',
          'CREATE TABLE IF NOT EXISTS twitch_chat_settings_state(id INTEGER PRIMARY KEY CHECK(id=1),"accountId" TEXT NOT NULL,epoch TEXT NOT NULL,snapshot TEXT NOT NULL)',
          "CREATE TABLE IF NOT EXISTS automation_input_receipts(source TEXT NOT NULL,id TEXT NOT NULL,fingerprint TEXT NOT NULL,received INTEGER NOT NULL,kind TEXT NOT NULL DEFAULT 'durable',PRIMARY KEY(source,id))",
          ...intakeCounters("automation_input"),
          "CREATE TABLE IF NOT EXISTS automation_event_intents(sequence INTEGER PRIMARY KEY AUTOINCREMENT,bytes INTEGER NOT NULL,payload TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS automation_runs(id TEXT PRIMARY KEY,status TEXT NOT NULL,queue TEXT NOT NULL,created INTEGER NOT NULL,json TEXT NOT NULL,progress TEXT NOT NULL DEFAULT '{}')",
          "CREATE INDEX IF NOT EXISTS automation_runs_dispatch ON automation_runs(status,created)",
          "CREATE INDEX IF NOT EXISTS automation_runs_queue_status ON automation_runs(queue,status,created)",
          "CREATE INDEX IF NOT EXISTS automation_runs_mode_dispatch ON automation_runs(json_extract(json,'$.dryRun'),status,created)",
          'CREATE TABLE IF NOT EXISTS automation_run_steps(run_id TEXT NOT NULL REFERENCES automation_runs(id) ON DELETE CASCADE,"index" INTEGER NOT NULL,json TEXT NOT NULL,PRIMARY KEY(run_id,"index"))',
          "CREATE TABLE IF NOT EXISTS automation_quotes(id INTEGER PRIMARY KEY AUTOINCREMENT,text TEXT NOT NULL,author TEXT NOT NULL,revision INTEGER NOT NULL,created_at INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS automation_quote_metadata(quote_id INTEGER PRIMARY KEY REFERENCES automation_quotes(id) ON DELETE CASCADE,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS automation_admissions(id TEXT PRIMARY KEY,at INTEGER NOT NULL,automation_id TEXT NOT NULL,input_id TEXT NOT NULL,source TEXT NOT NULL,reason TEXT NOT NULL,run_id TEXT)",
          "CREATE TABLE IF NOT EXISTS automation_receipts(id TEXT PRIMARY KEY,created INTEGER NOT NULL,run_id TEXT)",
          "CREATE TABLE IF NOT EXISTS automation_queues(name TEXT PRIMARY KEY,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS automation_command_counters(action_id TEXT NOT NULL REFERENCES automation_definitions(id) ON DELETE CASCADE, trigger_id TEXT NOT NULL, provider TEXT NOT NULL, user_id TEXT NOT NULL, total INTEGER NOT NULL CHECK(total BETWEEN 1 AND 9007199254740991),PRIMARY KEY(action_id,trigger_id,provider,user_id))",
          "CREATE INDEX IF NOT EXISTS automation_command_viewer ON automation_command_counters(provider,user_id)",
          "CREATE TABLE IF NOT EXISTS automation_core_overrides(action_id TEXT PRIMARY KEY REFERENCES automation_definitions(id) ON DELETE CASCADE,revision INTEGER NOT NULL,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS automation_core_queue_order(run_id TEXT PRIMARY KEY REFERENCES automation_runs(id) ON DELETE CASCADE,rank INTEGER NOT NULL,forced INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS core_websocket_configurations(id TEXT PRIMARY KEY,json TEXT NOT NULL)",
          coreProcessSchemaSql,
          ...pointsSchemaSql,
          ...audienceSchemaSql,
          ...loyaltySchemaSql,
          ...automationStorageSql,
          ...communityResourcesSql,
          communityExtensionsSql,
          "CREATE TABLE IF NOT EXISTS automation_broadcast (slot INTEGER PRIMARY KEY, id TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS automation_values(scope TEXT NOT NULL,key TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(scope,key))",
          "CREATE TABLE IF NOT EXISTS automation_value_versions(scope TEXT NOT NULL,key TEXT NOT NULL,mutation_id TEXT NOT NULL,writer TEXT,PRIMARY KEY(scope,key))",
          ...valueUsageSql,
          "CREATE TRIGGER IF NOT EXISTS forget_value_version AFTER DELETE ON automation_values BEGIN DELETE FROM automation_value_versions WHERE scope=OLD.scope AND key=OLD.key; END",
          "CREATE TABLE IF NOT EXISTS automation_show_modes(id TEXT PRIMARY KEY,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS automation_signals(id TEXT PRIMARY KEY,name TEXT NOT NULL,correlation TEXT NOT NULL,created INTEGER NOT NULL,expires INTEGER NOT NULL,fields TEXT NOT NULL,bytes INTEGER NOT NULL,consumed_by TEXT)",
          "CREATE INDEX IF NOT EXISTS automation_signals_mailbox ON automation_signals(name,correlation,expires,consumed_by,created)",
          "CREATE TABLE IF NOT EXISTS automation_clocks(id TEXT PRIMARY KEY,time INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS audio_assets(id TEXT PRIMARY KEY,name TEXT NOT NULL,mime TEXT NOT NULL,bytes INTEGER NOT NULL,hash TEXT NOT NULL UNIQUE)",
          "CREATE TABLE IF NOT EXISTS archived_audio_assets(id TEXT PRIMARY KEY REFERENCES audio_assets(id) ON DELETE CASCADE)",
          "CREATE TABLE IF NOT EXISTS commands(id TEXT PRIMARY KEY,owner TEXT NOT NULL DEFAULT 'host',fingerprint TEXT NOT NULL,status TEXT NOT NULL,result TEXT NOT NULL,created INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS streamlabs_wheel_connection(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,name TEXT NOT NULL,revision INTEGER NOT NULL,secret_ref TEXT,expires_at INTEGER,authorized INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS integration_connections(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,enabled INTEGER NOT NULL,revision INTEGER NOT NULL,secret_ref TEXT)",
          "CREATE TABLE IF NOT EXISTS discord_connection_names(connection_id TEXT PRIMARY KEY REFERENCES integration_connections(id) ON DELETE CASCADE,name TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS joystick_counts(metric TEXT PRIMARY KEY,channel_id TEXT NOT NULL,value INTEGER NOT NULL,observed_at INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS joystick_tip_counters(channel_id TEXT NOT NULL,match_by TEXT NOT NULL,item_key TEXT NOT NULL,viewer TEXT NOT NULL,total INTEGER NOT NULL CHECK(total BETWEEN 1 AND 9007199254740991),tokens INTEGER NOT NULL CHECK(tokens BETWEEN 0 AND 9007199254740991),PRIMARY KEY(channel_id,match_by,item_key,viewer))",
          "CREATE TABLE IF NOT EXISTS discord_revision_sequence(slot INTEGER PRIMARY KEY CHECK(slot=1),revision INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS twitch_upcoming_ads(id INTEGER PRIMARY KEY CHECK(id=1),checkpoint TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS twitch_operational_intake(id INTEGER PRIMARY KEY CHECK(id=1),marker TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS twitch_reward_counters(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,provider TEXT NOT NULL DEFAULT 'twitch',account_id TEXT NOT NULL,reward_id TEXT NOT NULL,persist_total INTEGER NOT NULL,persist_users INTEGER NOT NULL,total_epoch INTEGER NOT NULL,user_epoch INTEGER NOT NULL,total INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS twitch_reward_policies(account_id TEXT NOT NULL,reward_id TEXT NOT NULL,policy TEXT NOT NULL,PRIMARY KEY(account_id,reward_id))",
          "CREATE TABLE IF NOT EXISTS reward_counter_observations(provider TEXT NOT NULL,account_id TEXT NOT NULL,redemption_id TEXT NOT NULL,reward_id TEXT NOT NULL,user_id TEXT NOT NULL,counter INTEGER NOT NULL,user_counter INTEGER NOT NULL,received INTEGER NOT NULL,PRIMARY KEY(provider,account_id,redemption_id))",
          "CREATE INDEX IF NOT EXISTS reward_counter_observations_received ON reward_counter_observations(received)",
          "CREATE TABLE IF NOT EXISTS twitch_reward_counter_users(counter_id TEXT NOT NULL REFERENCES twitch_reward_counters(id) ON DELETE CASCADE,epoch INTEGER NOT NULL,user_id TEXT NOT NULL,count INTEGER NOT NULL)",
          "CREATE UNIQUE INDEX IF NOT EXISTS twitch_reward_counter_users_identity ON twitch_reward_counter_users(counter_id,epoch,user_id)",
          'CREATE TABLE IF NOT EXISTS kick_follow_seen("accountId" TEXT NOT NULL,"userId" TEXT NOT NULL,epoch TEXT NOT NULL,PRIMARY KEY("accountId","userId"))',
          "CREATE TABLE IF NOT EXISTS observed_user_accounts(platform TEXT NOT NULL,account_id TEXT NOT NULL,epoch TEXT NOT NULL,PRIMARY KEY(platform,account_id))",
          "CREATE TABLE IF NOT EXISTS twitch_participation(account_id TEXT PRIMARY KEY,boundary INTEGER NOT NULL,online INTEGER NOT NULL,total INTEGER NOT NULL DEFAULT 0,overflow INTEGER NOT NULL DEFAULT 0)",
          "CREATE TABLE IF NOT EXISTS twitch_participants(account_id TEXT NOT NULL REFERENCES twitch_participation(account_id) ON DELETE CASCADE,user_id TEXT NOT NULL,PRIMARY KEY(account_id,user_id))",
          "CREATE TABLE IF NOT EXISTS twitch_latest_subscribers(account_id TEXT PRIMARY KEY,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS twitch_sub_counters(account_id TEXT PRIMARY KEY,json TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS twitch_pyramid_accounts(account_id TEXT PRIMARY KEY,json TEXT NOT NULL,attempt TEXT)",
          "CREATE TABLE IF NOT EXISTS twitch_pyramid_users(account_id TEXT NOT NULL REFERENCES twitch_pyramid_accounts(account_id),user_id TEXT NOT NULL,successes INTEGER NOT NULL,broken INTEGER NOT NULL,PRIMARY KEY(account_id,user_id))",
          'CREATE TABLE IF NOT EXISTS youtube_subscriber_accounts("accountId" TEXT PRIMARY KEY,json TEXT NOT NULL)',
          "CREATE TABLE IF NOT EXISTS observed_known_users(platform TEXT NOT NULL,account_id TEXT NOT NULL,user_id TEXT NOT NULL,login TEXT,name TEXT,last_active_at INTEGER NOT NULL,previous_active_at INTEGER,role INTEGER,is_subscribed INTEGER,CHECK(platform NOT IN ('kick','twitch') OR (login IS NOT NULL AND name IS NOT NULL)),PRIMARY KEY(platform,account_id,user_id),FOREIGN KEY(platform,account_id) REFERENCES observed_user_accounts(platform,account_id) ON DELETE CASCADE)",
          "CREATE INDEX IF NOT EXISTS observed_known_recent ON observed_known_users(platform,account_id,last_active_at)",
          ...intakeCounters("observed_user"),
          "CREATE TABLE IF NOT EXISTS observed_viewer_aliases(platform TEXT NOT NULL,account_id TEXT NOT NULL,user_id TEXT NOT NULL,observed_at INTEGER NOT NULL,login TEXT,name TEXT,PRIMARY KEY(platform,account_id,user_id,observed_at),FOREIGN KEY(platform,account_id,user_id) REFERENCES observed_known_users(platform,account_id,user_id) ON DELETE CASCADE)",
          `CREATE TRIGGER IF NOT EXISTS remember_viewer_alias AFTER UPDATE OF login,name ON observed_known_users
            WHEN (old.login IS NOT new.login OR old.name IS NOT new.name) AND (old.login IS NOT NULL OR old.name IS NOT NULL) AND new.last_active_at > old.last_active_at
            BEGIN
             INSERT INTO observed_viewer_aliases VALUES(old.platform,old.account_id,old.user_id,old.last_active_at,old.login,old.name);
             DELETE FROM observed_viewer_aliases WHERE platform=old.platform AND account_id=old.account_id AND user_id=old.user_id AND observed_at IN (
              SELECT observed_at FROM observed_viewer_aliases WHERE platform=old.platform AND account_id=old.account_id AND user_id=old.user_id ORDER BY observed_at DESC LIMIT -1 OFFSET 4
             );
            END`,
          "CREATE TABLE IF NOT EXISTS user_groups(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,name TEXT NOT NULL)",
          "CREATE UNIQUE INDEX IF NOT EXISTS user_groups_name ON user_groups(name)",
          "CREATE TABLE IF NOT EXISTS user_group_members(group_id TEXT NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,platform TEXT NOT NULL,user_id TEXT NOT NULL,PRIMARY KEY(group_id,platform,user_id))",
          "CREATE TABLE IF NOT EXISTS user_group_epochs(group_id TEXT PRIMARY KEY REFERENCES user_groups(id) ON DELETE CASCADE, version INTEGER NOT NULL)",
          "CREATE TRIGGER IF NOT EXISTS user_group_insert AFTER INSERT ON user_group_members BEGIN INSERT INTO user_group_epochs VALUES (NEW.group_id,1) ON CONFLICT(group_id) DO UPDATE SET version=version+1; END",
          "CREATE TRIGGER IF NOT EXISTS user_group_delete AFTER DELETE ON user_group_members WHEN EXISTS(SELECT 1 FROM user_groups WHERE id=OLD.group_id) BEGIN INSERT INTO user_group_epochs VALUES (OLD.group_id,1) ON CONFLICT(group_id) DO UPDATE SET version=version+1; END",
          "CREATE INDEX IF NOT EXISTS user_group_members_platform_user ON user_group_members(platform,user_id,group_id)",
          "CREATE TABLE IF NOT EXISTS twitch_reward_groups(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,provider TEXT NOT NULL DEFAULT 'twitch',account_id TEXT NOT NULL,client_id TEXT NOT NULL,name TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS twitch_reward_group_members(group_id TEXT NOT NULL REFERENCES twitch_reward_groups(id) ON DELETE CASCADE,provider TEXT NOT NULL DEFAULT 'twitch',account_id TEXT NOT NULL,client_id TEXT NOT NULL,reward_id TEXT NOT NULL,position INTEGER NOT NULL)",
          "CREATE UNIQUE INDEX IF NOT EXISTS twitch_reward_group_members_position ON twitch_reward_group_members(group_id,position)",
          "CREATE TABLE IF NOT EXISTS twitch_reward_baselines(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,schema_version INTEGER NOT NULL,provenance TEXT NOT NULL,captured_at INTEGER NOT NULL,account_id TEXT NOT NULL,client_id TEXT NOT NULL,reward_id TEXT NOT NULL,settings TEXT NOT NULL)",
          "CREATE UNIQUE INDEX IF NOT EXISTS twitch_reward_baselines_identity ON twitch_reward_baselines(account_id,client_id,reward_id)",
          "CREATE TABLE IF NOT EXISTS twitch_moderator_restorations(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,account_id TEXT NOT NULL,target_id TEXT NOT NULL,target_login TEXT,duration INTEGER NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,timeout_created_at INTEGER,ends_at INTEGER,next_check_at INTEGER,phase TEXT NOT NULL,reason_code TEXT,uncertain_stage TEXT,attempt_id TEXT,superseded_by TEXT)",
          "CREATE UNIQUE INDEX IF NOT EXISTS twitch_moderator_restorations_current ON twitch_moderator_restorations(account_id,target_id) WHERE phase NOT IN ('restored','failed','superseded','abandoned')",
          "CREATE INDEX IF NOT EXISTS twitch_moderator_restorations_due ON twitch_moderator_restorations(phase,next_check_at)",
          "CREATE TABLE IF NOT EXISTS automation_show_source(id INTEGER PRIMARY KEY CHECK(id=1),connection_id TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS obs_studio_connections(id TEXT PRIMARY KEY,name TEXT NOT NULL,address TEXT NOT NULL UNIQUE)",
          "CREATE TABLE IF NOT EXISTS obs_automation_intake(id INTEGER PRIMARY KEY CHECK(id=1),marker TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,name TEXT NOT NULL,hash TEXT NOT NULL UNIQUE,created TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS remote_configuration(id INTEGER PRIMARY KEY CHECK(id=1),host_name TEXT NOT NULL,enabled INTEGER NOT NULL,test_entitlement INTEGER NOT NULL)",
          "INSERT OR IGNORE INTO remote_configuration(id,host_name,enabled,test_entitlement) VALUES(1,'stream3',0,0)",
          "CREATE TABLE IF NOT EXISTS community_plugins(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,json TEXT)",
          "CREATE TABLE IF NOT EXISTS plugin_revision(id INTEGER PRIMARY KEY,value INTEGER NOT NULL)",
          "INSERT OR IGNORE INTO plugin_revision(id,value) VALUES(1,0)",
          "CREATE TABLE IF NOT EXISTS plugin_webhooks(id TEXT PRIMARY KEY,plugin_id TEXT NOT NULL,source_id TEXT NOT NULL,provider TEXT NOT NULL,revision INTEGER NOT NULL,enabled INTEGER NOT NULL,secret_ref TEXT,updated_at INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS alert_playback_control(id INTEGER PRIMARY KEY,paused_at INTEGER,cleared_through INTEGER NOT NULL DEFAULT 0)",
          "INSERT OR IGNORE INTO alert_playback_control(id) VALUES(1)",
          "CREATE TABLE IF NOT EXISTS alert_deliveries(sequence INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,overlay_id TEXT NOT NULL,layer_id TEXT NOT NULL,payload TEXT NOT NULL,bytes INTEGER NOT NULL,started_at INTEGER)",
          "CREATE INDEX IF NOT EXISTS alert_deliveries_lane ON alert_deliveries(overlay_id,layer_id,sequence)",
          "CREATE TABLE IF NOT EXISTS alert_delivery_history(sequence INTEGER PRIMARY KEY,id TEXT NOT NULL,overlay_id TEXT NOT NULL,layer_id TEXT NOT NULL,outcome TEXT NOT NULL,finished_at INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS live_process(id INTEGER PRIMARY KEY CHECK(id=1), pid INTEGER NOT NULL)",
          "CREATE TABLE IF NOT EXISTS live_assets(id TEXT PRIMARY KEY, hash TEXT NOT NULL, metadata TEXT NOT NULL)",
          "CREATE TABLE IF NOT EXISTS live_publications(overlay_id TEXT PRIMARY KEY, generation INTEGER NOT NULL, operation_id TEXT NOT NULL, publication TEXT)",
          "CREATE TABLE IF NOT EXISTS publication_preparations(overlay_id TEXT PRIMARY KEY,operation_id TEXT NOT NULL,content_hash TEXT NOT NULL,attempt INTEGER NOT NULL,outcome TEXT NOT NULL)",
          "CREATE UNIQUE INDEX IF NOT EXISTS publication_preparations_operation ON publication_preparations(operation_id)",
          "CREATE TABLE IF NOT EXISTS publication_receipts(operation_id TEXT PRIMARY KEY, content_hash TEXT NOT NULL, receipt TEXT NOT NULL)",
          "CREATE UNIQUE INDEX IF NOT EXISTS twitch_reward_groups_name ON twitch_reward_groups(provider,account_id,client_id,name)",
          "CREATE UNIQUE INDEX IF NOT EXISTS twitch_reward_group_members_identity ON twitch_reward_group_members(provider,account_id,client_id,reward_id)",
          "CREATE UNIQUE INDEX IF NOT EXISTS twitch_reward_counters_identity ON twitch_reward_counters(provider,account_id,reward_id)",
          "CREATE INDEX IF NOT EXISTS automation_input_receipts_kind_received ON automation_input_receipts(kind,received)",
        ])
          yield* db.run(sql.raw(statement));
        yield* db.run(
          sql`INSERT OR IGNORE INTO developer_event_state VALUES(1,${randomUUID()},0,0,0)`,
        );
      }),
    );
  });

/** The live database arbitrates a single process without consulting studio. */
export const claimLiveProcess = Effect.gen(function* () {
  const db = yield* DatabaseConnection;
  yield* Effect.acquireRelease(
    db.transaction(() =>
      Effect.gen(function* () {
        const owner = yield* db
          .select()
          .from(liveProcess)
          .where(eq(liveProcess.id, 1))
          .get();
        if (owner) {
          let alive = true;
          try {
            process.kill(owner.pid, 0);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ESRCH")
              alive = false;
          }
          if (alive)
            return yield* Effect.fail(
              new RequestError(
                "A live engine already owns this installation",
                409,
              ),
            );
        }
        yield* db
          .insert(liveProcess)
          .values({ id: 1, pid: process.pid })
          .onConflictDoUpdate({
            target: liveProcess.id,
            set: { pid: process.pid },
          });
      }),
    ),
    () =>
      db
        .delete(liveProcess)
        .where(eq(liveProcess.pid, process.pid))
        .pipe(Effect.orDie),
  );
});
