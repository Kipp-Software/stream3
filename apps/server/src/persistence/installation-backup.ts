import {
  assertEngineStopped,
  isProductionFile,
  productionFiles,
  productionImageDigest,
  pruneProductionFiles,
} from "./production-storage.ts";
import { applicationBytes } from "../application-capacity.ts";
import {
  managedAssetId,
  twitchModeratorRestorationTerminalPhases,
  type AlertPresentation,
  type PublicationActivation,
} from "@stream3/contracts";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { installationLease } from "@stream3/live/installation-lease";
import {
  parseInstallation,
  liveStorageVersion,
  processExists,
} from "@stream3/live/installation";
import { broadcastStorageVersion } from "@stream3/live/broadcast/storage";
import { storageIds } from "@stream3/live/storage";
import { studioStorageVersion } from "./studio-storage.ts";

const databaseIds = {
  "studio.sqlite": storageIds.studio,
  "live/live.sqlite": storageIds.live,
  "live/broadcast.sqlite": storageIds.broadcast,
};
const databases = Object.keys(databaseIds) as (keyof typeof databaseIds)[];
const trees = [
  "assets",
  "live/assets",
  "live/community-assets",
  "live/renderer",
] as const;
const metadata = "live/installation.json";
/** Use the same payload ownership as backupInstallation; include live WAL growth. */
export async function installationBackupBytes(directory: string) {
  let bytes = 0n;
  for (const path of [
    ...databases.flatMap((path) => [path, `${path}-wal`, `${path}-shm`]),
    metadata,
    ...trees,
    ...productionFiles(directory),
  ])
    bytes += await applicationBytes(join(directory, path));
  return bytes;
}
const digest = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
const allowed = (path: string) =>
  !path
    .split("/")
    .some(
      (part) => !part || part === "." || part === ".." || part.includes("\\"),
    ) &&
  ([...databases, metadata].includes(path) ||
    isProductionFile(path) ||
    trees.some((tree) => path.startsWith(`${tree}/`)));

const backupFormatVersion = 1;
type Manifest = {
  version: typeof backupFormatVersion;
  hostId: string;
  createdAt: string;
  credentials: "system-vault-references-only";
  files: Record<string, { sha256: string; bytes: number }>;
};

/** The maintenance caller must suspend OS supervision before stopping owners.
 * Checking descriptors and the durable Live claim also catches a surviving owner
 * when its HTTP descriptor is missing. This function never signals processes. */
export function assertInstallationStopped(
  directory: string,
  options: { damagedCurrent?: boolean } = {},
) {
  assertEngineStopped(join(directory, "live"));
  for (const path of [
    "connection.json",
    "live/connection.json",
    "live/broadcast-control.json",
  ]) {
    const file = join(directory, path);
    if (!existsSync(file)) continue;
    let value: unknown;
    try {
      value = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      throw new Error("Cannot verify stopped owner: " + path);
    }
    if (
      !value ||
      typeof value !== "object" ||
      !("pid" in value) ||
      typeof value.pid !== "number" ||
      !Number.isSafeInteger(value.pid) ||
      value.pid < 2
    )
      throw new Error(`Cannot verify stopped owner: ${path}`);
    if (processExists(value.pid))
      throw new Error(
        `Stop the installation owner before maintenance: ${path}`,
      );
  }
  const path = join(directory, "live/live.sqlite");
  if (existsSync(path) && !options.damagedCurrent) {
    using db = new DatabaseSync(path, { readOnly: true });
    for (const row of db.prepare("SELECT pid FROM live_process").all()) {
      if (typeof row.pid !== "number" || row.pid < 2 || processExists(row.pid))
        throw new Error("Stop the Live storage owner before maintenance");
    }
  }
}

function validateStorage(directory: string) {
  const identities: string[] = [];
  const assets: [string, string][] = [];
  for (const path of databases) {
    using db = new DatabaseSync(join(directory, path), { readOnly: true });
    if (
      db.prepare("PRAGMA application_id").get()?.application_id !==
      databaseIds[path]
    )
      throw new Error("Incompatible backup database: " + path);
    if (
      db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
      db.prepare("PRAGMA foreign_key_check").all().length
    )
      throw new Error(`Damaged installation database: ${path}`);
    if (path === "studio.sqlite") {
      if (
        db.prepare("SELECT version FROM studio_schema WHERE id=1").get()
          ?.version !== studioStorageVersion
      )
        throw new Error("Incompatible Studio backup schema");
      identities.push(
        JSON.parse(
          String(db.prepare("SELECT json FROM state WHERE id=1").get()?.json),
        ).hostId,
      );
      for (const row of db.prepare("SELECT hash FROM design_assets").all())
        assets.push(["assets", String(row.hash)]);
    } else {
      const table =
        path === "live/live.sqlite" ? "live_identity" : "broadcast_identity";
      const row = db
        .prepare(`SELECT host_id,schema_version FROM ${table} WHERE id=1`)
        .get();
      if (
        row?.schema_version !==
        (path === "live/live.sqlite"
          ? liveStorageVersion
          : broadcastStorageVersion)
      )
        throw new Error(`Incompatible backup schema: ${path}`);
      identities.push(String(row.host_id));
      if (path === "live/live.sqlite") {
        // Validate the current restore projections before replacing any installation files.
        for (const query of [
          "SELECT runId,state,stoppedAt,startup FROM automation_first_words_lifecycle LIMIT 0",
          "SELECT ruleRevision,resetAfterHours FROM automation_first_words_accounts LIMIT 0",
          "SELECT batchId FROM twitch_gift_batches LIMIT 0",
          "SELECT batchId FROM twitch_gift_batch_recipients LIMIT 0",
          "SELECT revision,updated_at,next_check_at,uncertain_stage,phase,reason_code FROM twitch_moderator_restorations LIMIT 0",
          "SELECT events,access FROM developer_grants LIMIT 0",
          "SELECT principal FROM developer_receipts LIMIT 0",
          "SELECT json FROM developer_settings LIMIT 0",
          "SELECT event FROM developer_events LIMIT 0",
          "SELECT epoch,head,floor,bytes FROM developer_event_state LIMIT 0",
          "SELECT status,json FROM community_asset_blobs LIMIT 0",
        ])
          db.prepare(query).all();
      }
      if (path === "live/live.sqlite")
        for (const table of ["live_assets", "audio_assets"])
          for (const row of db.prepare(`SELECT hash FROM ${table}`).all())
            assets.push(["live/assets", String(row.hash)]);
      if (path === "live/live.sqlite")
        for (const row of db
          .prepare("SELECT hash FROM community_asset_blobs")
          .all())
          assets.push(["live/community-assets", String(row.hash)]);
    }
  }
  const installation = parseInstallation(
    readFileSync(join(directory, metadata), "utf8"),
  );
  if (
    !identities[0] ||
    identities.some((id) => id !== identities[0]) ||
    installation.hostId !== identities[0] ||
    !installation.controlToken
  )
    throw new Error("Installation backup identities do not agree");
  for (const [tree, hash] of assets) {
    if (
      !/^[a-f0-9]{64}$/.test(hash) ||
      !existsSync(join(directory, tree, hash)) ||
      digest(join(directory, tree, hash)) !== hash
    )
      throw new Error("Installation backup is missing a referenced asset");
  }
  const pointer = join(directory, "live/renderer/current");
  if (existsSync(pointer)) {
    const build = readFileSync(pointer, "utf8").trim();
    if (
      !/^[a-f0-9]{64}$/.test(build) ||
      !existsSync(join(directory, "live/renderer", build, "index.html"))
    )
      throw new Error("Installation backup renderer is incomplete");
  }
  return identities[0];
}

/** Verify the exact payload before restore. Paths are allowlisted, symlinks are
 * rejected, and no database from an unverified bundle is opened for writing. */
export function validateInstallationBackup(directory: string) {
  const value: unknown = JSON.parse(
    readFileSync(join(directory, "manifest.json"), "utf8"),
  );
  if (
    !value ||
    typeof value !== "object" ||
    !("version" in value) ||
    value.version !== backupFormatVersion ||
    !("files" in value) ||
    !value.files ||
    typeof value.files !== "object" ||
    Array.isArray(value.files)
  )
    throw new Error("Invalid installation backup manifest");
  const manifest = value as Manifest;
  const inventory = (path: string) => {
    const entry = lstatSync(join(directory, path));
    if (entry.isSymbolicLink())
      throw new Error("Backup symlinks are not supported");
    if (entry.isDirectory()) {
      for (const child of readdirSync(join(directory, path)))
        inventory(path ? `${path}/${child}` : child);
    } else if (path !== "manifest.json" && !Object.hasOwn(manifest.files, path))
      throw new Error(`Unlisted installation backup file: ${path}`);
  };
  inventory("");
  for (const required of [...databases, metadata])
    if (!Object.hasOwn(manifest.files, required))
      throw new Error(`Incomplete installation backup: ${required}`);
  for (const [path, entry] of Object.entries(manifest.files)) {
    if (
      !allowed(path) ||
      !entry ||
      typeof entry !== "object" ||
      !/^[a-f0-9]{64}$/.test(entry.sha256)
    )
      throw new Error("Invalid installation backup file entry");
    let parent = directory;
    for (const part of path.split("/")) {
      parent = join(parent, part);
      if (lstatSync(parent).isSymbolicLink())
        throw new Error("Backup symlinks are not supported");
    }
    const file = join(directory, path);
    const stat = lstatSync(file);
    if (
      !stat.isFile() ||
      stat.size !== entry.bytes ||
      (productionImageDigest(path) ?? entry.sha256) !== entry.sha256 ||
      digest(file) !== entry.sha256
    )
      throw new Error(`Installation backup checksum mismatch: ${path}`);
  }
  if (
    validateStorage(directory) !== manifest.hostId ||
    manifest.credentials !== "system-vault-references-only"
  )
    throw new Error("Invalid installation backup identity");
  return manifest;
}

/** Candidate inspection never opens or validates the current installation. */
export function inspectInstallationBackup(directory: string) {
  const manifest = validateInstallationBackup(directory);
  using studio = new DatabaseSync(join(directory, "studio.sqlite"), {
    readOnly: true,
  });
  using live = new DatabaseSync(join(directory, "live/live.sqlite"), {
    readOnly: true,
  });
  const count = (db: DatabaseSync, table: string) =>
    Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n ?? 0);
  return {
    hostId: manifest.hostId,
    createdAt: manifest.createdAt,
    backupFormatVersion: manifest.version,
    schema: "validated-current-baseline" as const,
    operation: "replacement" as const,
    counts: {
      designs: count(studio, "overlay_documents"),
      automations: count(live, "automation_definitions"),
      publications: count(live, "live_publications"),
      managedAssets:
        count(studio, "design_assets") +
        count(live, "live_assets") +
        count(live, "audio_assets") +
        Object.keys(manifest.files).filter(productionImageDigest).length,
    },
    assetCoverage:
      "Includes managed assets, production scenes and profiles, and the retained renderer. Excludes recordings, external media, browser caches and system-vault secrets.",
  };
}

// Windows mode bits do not restrict the ACL. Supply a protected, inheritable
// DACL when creating each backup tree, before writing any payload into it.
function createBackupDirectory(directory: string) {
  if (process.platform !== "win32") {
    mkdirSync(directory, { mode: 0o700 });
    return;
  }
  const script = `
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'
$path = $env:STREAM3_PRIVATE_BACKUP_DIRECTORY
if ([IO.Directory]::Exists($path)) { throw 'Backup directory already exists' }
$acl = New-Object Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true, $false)
$user = [Security.Principal.WindowsIdentity]::GetCurrent().User
$system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
foreach ($sid in @($user, $system)) {
  $rule = [Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
  $acl.AddAccessRule($rule)
}
$null = [IO.Directory]::CreateDirectory($path, $acl)
`;
  execFileSync(
    join(
      process.env.SystemRoot || "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    ),
    [
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(script, "utf16le").toString("base64"),
    ],
    {
      env: {
        ...process.env,
        STREAM3_PRIVATE_BACKUP_DIRECTORY: resolve(directory),
      },
      windowsHide: true,
      timeout: 15000,
    },
  );
}

/** Raw preservation is not advertised as a valid backup. It retains damaged bytes
 * and WAL files without opening SQLite. Only used while holding the exclusive lease. */
function preserveDamagedInstallation(directory: string, destination: string) {
  createBackupDirectory(destination);
  const files: Manifest["files"] = {};
  const copy = (path: string) => {
    const source = join(directory, path);
    const stat = lstatSync(source);
    if (stat.isSymbolicLink())
      throw new Error("Installation data symlinks are not supported");
    if (stat.isDirectory()) {
      mkdirSync(join(destination, path), { recursive: true, mode: 0o700 });
      for (const child of readdirSync(source)) copy(`${path}/${child}`);
    } else {
      if (!stat.isFile()) throw new Error("Unsupported installation data file");
      mkdirSync(dirname(join(destination, path)), {
        recursive: true,
        mode: 0o700,
      });
      copyFileSync(source, join(destination, path));
      chmodSync(join(destination, path), 0o600);
      files[path] = {
        bytes: stat.size,
        sha256: digest(join(destination, path)),
      };
    }
  };
  for (const path of [
    ...databases.flatMap((path) => [path, `${path}-wal`, `${path}-shm`]),
    metadata,
    ...trees,
    ...productionFiles(directory),
  ])
    if (existsSync(join(directory, path))) copy(path);
  writeFileSync(
    join(destination, "damaged-preservation.json"),
    JSON.stringify({ files }),
    { mode: 0o600 },
  );
  return destination;
}

function restoreDamagedPreservation(directory: string, source: string) {
  if (lstatSync(source).isSymbolicLink())
    throw new Error("Preservation symlinks are not supported");
  const value = JSON.parse(
    readFileSync(join(source, "damaged-preservation.json"), "utf8"),
  );
  if (
    !value.files ||
    typeof value.files !== "object" ||
    Array.isArray(value.files) ||
    !Object.hasOwn(value.files, metadata)
  )
    throw new Error("Invalid damaged preservation inventory");
  for (const [path, entry] of Object.entries(value.files) as [
    string,
    { bytes: number; sha256: string },
  ][]) {
    if (!(
      allowed(path) ||
      databases.some((db) => path === `${db}-wal` || path === `${db}-shm`)
    ))
      throw new Error("Invalid damaged preservation path");
    let parent = source;
    for (const part of path.split("/")) {
      parent = join(parent, part);
      if (lstatSync(parent).isSymbolicLink())
        throw new Error("Preservation symlinks are not supported");
    }
    if (
      !entry ||
      typeof entry !== "object" ||
      !lstatSync(join(source, path)).isFile() ||
      !Number.isSafeInteger(entry.bytes) ||
      entry.bytes < 0 ||
      !/^[a-f0-9]{64}$/.test(entry.sha256) ||
      lstatSync(join(source, path)).size !== entry.bytes ||
      digest(join(source, path)) !== entry.sha256
    )
      throw new Error("Invalid damaged preservation file");
  }
  pruneProductionFiles(directory, value.files);
  for (const path of databases)
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(join(directory, path + suffix), { force: true });
  for (const tree of trees)
    rmSync(join(directory, tree), { recursive: true, force: true });
  rmSync(join(directory, metadata), { force: true });
  for (const path of Object.keys(value.files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true, mode: 0o700 });
    copyFileSync(join(source, path), join(directory, path));
    chmodSync(join(directory, path), 0o600);
  }
}

/** Coherent offline snapshot of all three owners. There is deliberately no
 * online fallback: the caller must complete explicit installation maintenance. */
export function backupInstallation(directory: string, destination: string) {
  using lease = installationLease(join(directory, "live"), "maintenance");
  void lease;
  if (existsSync(join(directory, "live/restore-in-progress.json")))
    throw new Error("Recover the interrupted restore before backing up");
  return captureInstallation(directory, destination);
}

function captureInstallation(directory: string, destination: string) {
  if (resolve(destination) === resolve(directory))
    throw new Error("Backup must have a separate destination");
  assertInstallationStopped(directory);
  const hostId = validateStorage(directory);
  const temporary = `${resolve(destination)}.${randomUUID()}.tmp`;
  if (existsSync(destination))
    throw new Error("Backup destination already exists");
  createBackupDirectory(temporary);
  const manifest: Manifest = {
    version: backupFormatVersion,
    hostId,
    createdAt: new Date().toISOString(),
    credentials: "system-vault-references-only",
    files: {},
  };
  const record = (path: string) => {
    const file = join(temporary, path);
    chmodSync(file, 0o600);
    manifest.files[path] = {
      sha256: digest(file),
      bytes: lstatSync(file).size,
    };
  };
  const copy = (path: string) => {
    const source = join(directory, path);
    const stat = lstatSync(source);
    if (stat.isSymbolicLink())
      throw new Error("Installation data symlinks are not supported");
    if (stat.isDirectory()) {
      mkdirSync(join(temporary, path), { recursive: true, mode: 0o700 });
      for (const child of readdirSync(source)) copy(`${path}/${child}`);
    } else {
      if (!stat.isFile()) throw new Error("Unsupported installation data file");
      mkdirSync(dirname(join(temporary, path)), {
        recursive: true,
        mode: 0o700,
      });
      copyFileSync(source, join(temporary, path));
      record(path);
    }
  };
  try {
    for (const path of databases) {
      mkdirSync(dirname(join(temporary, path)), {
        recursive: true,
        mode: 0o700,
      });
      using db = new DatabaseSync(join(directory, path), { readOnly: true });
      db.prepare("VACUUM INTO ?").run(join(temporary, path));
      record(path);
    }
    copy(metadata);
    for (const tree of trees) if (existsSync(join(directory, tree))) copy(tree);
    for (const path of productionFiles(directory)) copy(path);
    writeFileSync(
      join(temporary, "manifest.json"),
      JSON.stringify(manifest, null, 2),
      { mode: 0o600 },
    );
    assertInstallationStopped(directory);
    validateInstallationBackup(temporary);
    renameSync(temporary, destination);
    return destination;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

const restoreMessage =
  "Interrupted by installation restore; external outcome is unknown. Not replayed.";

/** Restored database timestamps cannot prove how long this installation was closed. */
function invalidateFirstWordsProof(db: DatabaseSync) {
  db.prepare(
    "INSERT INTO automation_first_words_lifecycle(id,runId,state,stoppedAt,startup) VALUES(1,NULL,'restored',NULL,NULL) ON CONFLICT(id) DO UPDATE SET runId=NULL,state='restored',stoppedAt=NULL,startup=NULL",
  ).run();
}
/** Restored partial batches cannot prove that a completion was not already emitted. */
function invalidateTwitchGiftProof(db: DatabaseSync) {
  for (const table of ["twitch_gift_batch_recipients", "twitch_gift_batches"])
    db.prepare(`DELETE FROM ${table}`).run();
}

/** A restored queue can contain effects already shown after the snapshot.
 * Release those debits once, leaving confirmed purchases and activity intact. */
function refundRestoredEffects(db: DatabaseSync) {
  db.exec(`INSERT INTO loyalty_wallets(owner,viewer,delta)
    SELECT owner,viewer,sum(amount) FROM loyalty_receipts WHERE pending=1 GROUP BY owner,viewer
    ON CONFLICT(owner,viewer) DO UPDATE SET delta=delta+excluded.delta;
    UPDATE loyalty_receipts SET pending=0,status='refunded',origin=NULL WHERE pending=1`);
}

/** An old backup can resurrect a promotion already performed after the snapshot. */
function holdRestoredModeratorWork(db: DatabaseSync, now: number) {
  db.prepare(`UPDATE twitch_moderator_restorations SET
    revision=revision+1,updated_at=?,next_check_at=NULL,
    uncertain_stage=CASE phase WHEN 'demoting' THEN 'demotion' WHEN 'timing-out' THEN 'timeout' WHEN 'restoring' THEN 'restoration' ELSE uncertain_stage END,
    phase='needs-attention',reason_code='restored-backup'
    WHERE phase NOT IN (${twitchModeratorRestorationTerminalPhases.map(() => "?").join(",")})`).run(
    now,
    ...twitchModeratorRestorationTerminalPhases,
  );
}

/** A point-in-time restore cannot safely replay accepted side effects. Preserve
 * terminal receipts and the original bundle, and explicitly interrupt saved work. */
function interruptRestoredWork(directory: string) {
  const now = Date.now();
  for (const path of ["live/live.sqlite", "live/broadcast.sqlite"]) {
    using db = new DatabaseSync(join(directory, path));
    db.prepare(
      "UPDATE commands SET status='interrupted',result=? WHERE status='pending'",
    ).run(JSON.stringify({ error: restoreMessage }));
    if (path === "live/broadcast.sqlite") {
      db.prepare("UPDATE broadcast_identity SET generation=? WHERE id=1").run(
        randomUUID(),
      );
      continue;
    }
    const runs = db
      .prepare(
        "SELECT id,progress FROM automation_runs WHERE status IN ('queued','running','waiting')",
      )
      .all();
    for (const run of runs) {
      db.prepare(
        "UPDATE automation_runs SET status='interrupted',progress=? WHERE id=?",
      ).run(
        JSON.stringify({
          ...JSON.parse(String(run.progress)),
          error: restoreMessage,
          updatedAt: now,
          finishedAt: now,
          checkpoint: null,
        }),
        run.id,
      );
      for (const row of db
        .prepare('SELECT "index",json FROM automation_run_steps WHERE run_id=?')
        .all(run.id)) {
        const step = JSON.parse(String(row.json));
        if (!["planned", "running", "waiting"].includes(step.status)) continue;
        db.prepare(
          'UPDATE automation_run_steps SET json=? WHERE run_id=? AND "index"=?',
        ).run(
          JSON.stringify({
            ...step,
            status: step.status === "planned" ? "cancelled" : "unknown",
            message: restoreMessage,
            finishedAt: now,
          }),
          run.id,
          row.index,
        );
      }
    }
    const intents = db
      .prepare("SELECT payload FROM automation_event_intents")
      .all();
    for (const row of intents) {
      const intent = JSON.parse(String(row.payload));
      db.prepare(
        "INSERT INTO automation_admissions VALUES(?,?,?,?,?,?,NULL)",
      ).run(
        randomUUID(),
        now,
        intent.definition.id,
        intent.input.id,
        intent.input.source,
        "interrupted by installation restore",
      );
    }
    invalidateFirstWordsProof(db);
    invalidateTwitchGiftProof(db);
    holdRestoredModeratorWork(db, now);
    refundRestoredEffects(db);
    const alerts = db
      .prepare("SELECT count(*) AS n FROM alert_deliveries")
      .get()?.n;
    db.prepare(
      "INSERT OR REPLACE INTO alert_delivery_history SELECT sequence,id,overlay_id,layer_id,'interrupted',? FROM alert_deliveries",
    ).run(now);
    db.exec(
      "DELETE FROM alert_deliveries; DELETE FROM automation_event_intents; DELETE FROM live_process; DELETE FROM automation_device_grants; DELETE FROM devices; DELETE FROM automation_controls; UPDATE remote_configuration SET enabled=0",
    );
    db.exec(
      "DELETE FROM developer_grants; DELETE FROM developer_receipts; DELETE FROM developer_settings; DELETE FROM developer_events; DELETE FROM developer_stream_observations",
    );
    db.prepare(
      "UPDATE developer_event_state SET epoch=?,head=0,floor=0,bytes=0 WHERE id=1",
    ).run(randomUUID());
    const activity = {
      id: randomUUID(),
      type: "system",
      name: "Installation restored",
      detail: `${runs.length} runs, ${intents.length} queued automation events and ${String(alerts)} alerts interrupted. Phones and control tokens revoked. Original work retained in the backup.`,
      createdAt: new Date(now).toISOString(),
      test: false,
    };
    db.prepare("INSERT INTO activities VALUES(?,?,?)").run(
      activity.id,
      activity.createdAt,
      JSON.stringify(activity),
    );
  }
  {
    using db = new DatabaseSync(join(directory, "studio.sqlite"));
    db.prepare(
      "UPDATE publication_requests SET status='failed',error=? WHERE status='pending'",
    ).run(restoreMessage);
    for (const row of db
      .prepare("SELECT id,json FROM automation_deployment_request")
      .all()) {
      const value = JSON.parse(String(row.json));
      if (value.status === "pending")
        db.prepare(
          "UPDATE automation_deployment_request SET json=? WHERE id=?",
        ).run(
          JSON.stringify({
            status: "failed",
            request: value.request,
            error: restoreMessage,
          }),
          row.id,
        );
    }
  }
  const path = join(directory, metadata);
  const identity = parseInstallation(readFileSync(path, "utf8"));
  writeFileSync(
    path,
    JSON.stringify({ ...identity, controlToken: randomUUID() }),
    { mode: 0o600 },
  );
}

function installPayload(directory: string, source: string, manifest: Manifest) {
  pruneProductionFiles(directory, manifest.files);
  // Immutable content can be merged; unrelated current assets remain recoverable.
  // Every replacement is atomic, and the restore marker guards the whole set.
  for (const path of Object.keys(manifest.files)) {
    const destination = join(directory, path);
    mkdirSync(dirname(destination), { recursive: true, mode: 0o700 });
    const temporary = `${destination}.${randomUUID()}.restore`;
    try {
      copyFileSync(join(source, path), temporary);
      chmodSync(temporary, 0o600);
      if (databases.includes(path as (typeof databases)[number]))
        for (const suffix of ["-wal", "-shm"])
          rmSync(destination + suffix, { force: true });
      renameSync(temporary, destination);
    } finally {
      rmSync(temporary, { force: true });
    }
  }
}

function recoverRestore(directory: string) {
  const marker = join(directory, "live/restore-in-progress.json");
  if (!existsSync(marker)) return;
  const value = JSON.parse(readFileSync(marker, "utf8"));
  if (
    typeof value.previous !== "string" ||
    basename(value.previous) !== value.previous ||
    !/^before-restore-[a-f0-9-]+$/.test(value.previous)
  )
    throw new Error("Invalid restore recovery marker");
  const previous = join(directory, "backups", value.previous);
  if (value.kind === "damaged-current") {
    restoreDamagedPreservation(directory, previous);
    rmSync(marker);
    return;
  }
  const manifest = validateInstallationBackup(previous);
  installPayload(directory, previous, manifest);
  {
    using db = new DatabaseSync(join(directory, "live/live.sqlite"));
    invalidateFirstWordsProof(db);
    invalidateTwitchGiftProof(db);
  }
  rmSync(marker);
}

/** Explicit rollback after process death during restore. The marker blocks all
 * owners until every original file has been put back successfully. */
export function recoverInstallationRestore(directory: string) {
  using lease = installationLease(join(directory, "live"), "maintenance");
  void lease;
  const marker = join(directory, "live/restore-in-progress.json");
  const damagedCurrent =
    existsSync(marker) &&
    JSON.parse(readFileSync(marker, "utf8")).kind === "damaged-current";
  assertInstallationStopped(directory, { damagedCurrent });
  recoverRestore(directory);
}

export function restoreInstallation(
  directory: string,
  source: string,
  options: { mode?: "normal" | "damaged-current" } = {},
) {
  using lease = installationLease(join(directory, "live"), "maintenance");
  void lease;
  assertInstallationStopped(directory, {
    damagedCurrent: options.mode === "damaged-current",
  });
  recoverRestore(directory);
  const manifest = validateInstallationBackup(source);
  const currentIdentity =
    options.mode === "damaged-current"
      ? parseInstallation(
          readFileSync(join(directory, metadata), "utf8"),
          directory,
        ).hostId
      : validateStorage(directory);
  if (!currentIdentity || manifest.hostId !== currentIdentity)
    throw new Error("This backup belongs to another installation");
  const backups = join(directory, "backups");
  mkdirSync(backups, { recursive: true, mode: 0o700 });
  const previousName = `before-restore-${randomUUID()}`;
  const previous =
    options.mode === "damaged-current"
      ? preserveDamagedInstallation(directory, join(backups, previousName))
      : captureInstallation(directory, join(backups, previousName));
  const candidate = join(backups, `.restore-${randomUUID()}`);
  const marker = join(directory, "live/restore-in-progress.json");
  try {
    createBackupDirectory(candidate);
    installPayload(candidate, source, manifest);
    copyFileSync(
      join(source, "manifest.json"),
      join(candidate, "manifest.json"),
    );
    validateInstallationBackup(candidate);
    interruptRestoredWork(candidate);
    assertInstallationStopped(directory, {
      damagedCurrent: options.mode === "damaged-current",
    });
    writeFileSync(
      marker,
      JSON.stringify({
        previous: previousName,
        kind: options.mode ?? "normal",
      }),
      {
        mode: 0o600,
      },
    );
    installPayload(directory, candidate, manifest);
    validateStorage(directory);
    rmSync(marker);
    return { previous };
  } catch (error) {
    recoverRestore(directory);
    throw error;
  } finally {
    rmSync(candidate, { recursive: true, force: true });
  }
}

/** Offline collection shares the installation lease with the snapshot. Runtime
 * owners never race file deletion, and the complete pre-collection state remains
 * recoverable. Unacknowledged Studio transfers re-upload their immutable blobs. */
export function compactInstallation(directory: string, destination: string) {
  using lease = installationLease(join(directory, "live"), "maintenance");
  void lease;
  if (existsSync(join(directory, "live/restore-in-progress.json")))
    throw new Error("Recover the interrupted restore before maintenance");
  const backup = captureInstallation(directory, destination);
  const retainedIds = new Set<string>();
  const retainedHashes = new Set<string>();
  let assetRecords = 0;
  {
    using db = new DatabaseSync(join(directory, "live/live.sqlite"));
    for (const row of db
      .prepare(
        "SELECT publication FROM live_publications WHERE publication IS NOT NULL",
      )
      .all()) {
      const publication = JSON.parse(
        String(row.publication),
      ) as PublicationActivation["publication"];
      for (const asset of publication?.assets ?? []) retainedIds.add(asset.id);
    }
    for (const row of db
      .prepare("SELECT payload FROM alert_deliveries")
      .all()) {
      const presentation = JSON.parse(String(row.payload)) as AlertPresentation;
      const image = managedAssetId(presentation.layer.source);
      if (image) retainedIds.add(image);
      if (presentation.layer.fontAsset)
        retainedIds.add(presentation.layer.fontAsset);
    }
    // Sound assets are a user-owned, bounded library (64 entries / 128 MiB).
    // Keeping that library also covers deployed plans, pinned runs and intents.
    for (const row of db.prepare("SELECT hash FROM audio_assets").all())
      retainedHashes.add(String(row.hash));
    const assets = db.prepare("SELECT id,hash FROM live_assets").all();
    const knownIds = new Set(assets.map((row) => String(row.id)));
    for (const id of retainedIds)
      if (!knownIds.has(id))
        throw new Error("Retained live content is missing its asset record");
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const row of assets) {
        if (retainedIds.has(String(row.id)))
          retainedHashes.add(String(row.hash));
        else {
          db.prepare("DELETE FROM live_assets WHERE id=?").run(row.id);
          assetRecords++;
        }
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  let assetFiles = 0;
  const assets = join(directory, "live/assets");
  if (existsSync(assets))
    for (const name of readdirSync(assets)) {
      // Unknown files are user data, not candidates for inferred deletion.
      if (
        (!/^[a-f0-9]{64}$/.test(name) &&
          !/^[a-f0-9]{64}\.[a-f0-9-]{36}\.tmp$/.test(name)) ||
        retainedHashes.has(name)
      )
        continue;
      const path = join(assets, name);
      if (!lstatSync(path).isFile()) continue;
      rmSync(path);
      assetFiles++;
    }
  let rendererBuilds = 0;
  const renderer = join(directory, "live/renderer");
  if (existsSync(join(renderer, "current"))) {
    const current = readFileSync(join(renderer, "current"), "utf8").trim();
    for (const name of readdirSync(renderer)) {
      if (
        name === current ||
        !/^[a-f0-9]{64}(?:\.[a-f0-9-]{36}\.tmp)?$/.test(name)
      )
        continue;
      const path = join(renderer, name);
      if (!lstatSync(path).isDirectory()) continue;
      rmSync(path, { recursive: true });
      rendererBuilds++;
    }
  }
  validateStorage(directory);
  return { backup, assetRecords, assetFiles, rendererBuilds };
}
