import { DatabaseSync } from "node:sqlite";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { RequestError } from "@stream3/workflows/errors";

/** A rollback-journal SQLite read lock is shared by all running owners. Offline
 * maintenance takes an exclusive lock. This file contains no application data;
 * OS file locks disappear on process death and cannot become stale PID locks. */
export function installationLease(
  liveDirectory: string,
  mode: "owner" | "maintenance",
) {
  mkdirSync(liveDirectory, { recursive: true, mode: 0o700 });
  const path = join(liveDirectory, ".owner-lock.sqlite");
  const db = new DatabaseSync(path);
  try {
    chmodSync(path, 0o600);
    db.exec("PRAGMA busy_timeout=0");
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='lease'").get())
      db.exec("CREATE TABLE IF NOT EXISTS lease(id INTEGER PRIMARY KEY)");
    db.exec(mode === "owner" ? "BEGIN" : "BEGIN EXCLUSIVE");
    db.prepare("SELECT id FROM lease").all();
    if (
      mode === "owner" &&
      existsSync(join(liveDirectory, "restore-in-progress.json"))
    )
      throw new RequestError(
        "Installation restore was interrupted. Recover the installation before starting.",
        409,
      );
    let released = false;
    return {
      [Symbol.dispose]() {
        if (released) return;
        released = true;
        db.close();
      },
    };
  } catch (error) {
    db.close();
    if ([5, 6].includes((error as { errcode?: number }).errcode ?? 0))
      throw new RequestError(
        mode === "owner"
          ? "Installation maintenance is in progress"
          : "Stop Studio, Live and the broadcast executor before installation maintenance",
        409,
      );
    throw error;
  }
}
