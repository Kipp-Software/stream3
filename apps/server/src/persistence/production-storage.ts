import { engineLockOwner } from "@stream3/live/engine/ownership";
import { processExists } from "@stream3/live/installation";
import { lstatSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const root = "live/engine";
const images = root + "/images/";
const profile = ["production.ini", "scenes.json", "scenes.json.bak"].map(
  (file) => root + "/" + file,
);
const imageName = /^([a-f0-9]{64})\.(?:png|jpeg|gif|webp)$/u;

export function productionImageDigest(path: string) {
  return path.startsWith(images)
    ? imageName.exec(path.slice(images.length))?.[1]
    : undefined;
}

/** Service credentials, temporary uploads, recordings and browser state are outside this inventory. */
export function isProductionFile(path: string) {
  return profile.includes(path) || productionImageDigest(path) !== undefined;
}

/** Inspect each segment, including parents outside the retained subtrees.
 * A link to another installation must never be followed during restore. */
function inspect(path: string, directory: boolean) {
  const stat = lstatSync(resolve(path), { throwIfNoEntry: false });
  if (!stat) return false;
  if (stat.isSymbolicLink())
    throw new Error("Production data symlinks are not supported");
  if (directory ? !stat.isDirectory() : !stat.isFile())
    throw new Error("Unsupported production data file");
  return true;
}

export function assertEngineStopped(liveDirectory: string) {
  const directory = join(liveDirectory, "engine");
  if (!inspect(directory, true)) return;
  const lock = join(directory, "engine.lock");
  const control = join(directory, "control.json");
  const stopped =
    "Stop the production engine before maintenance. Reconnect Live and shut down stream3.";
  if (
    inspect(lock, false) &&
    engineLockOwner(readFileSync(lock, "utf8")) !== undefined
  )
    throw new Error(stopped);
  if (!inspect(control, false)) return;
  // The lock covers startup and teardown, including periods with no descriptor.
  // Where a descriptor is present, independently verify its owner without exposing credentials.
  let pid: unknown;
  try {
    pid = JSON.parse(readFileSync(control, "utf8")).pid;
  } catch {
    throw new Error("Cannot verify stopped production engine");
  }
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid < 2)
    throw new Error("Cannot verify stopped production engine");
  if (processExists(pid)) throw new Error(stopped);
}

/** Enumerate only profile data. Never walk browser caches, media directories or arbitrary plugin trees. */
export function productionFiles(directory: string) {
  const files: string[] = [];
  const children = (path: string) => {
    const folder = join(directory, path);
    return inspect(folder, true) ? readdirSync(folder) : [];
  };
  const retain = (path: string) => {
    if (isProductionFile(path) && inspect(join(directory, path), false))
      files.push(path);
  };
  if (
    !inspect(join(directory, "live"), true) ||
    !inspect(join(directory, root), true)
  )
    return files;
  for (const path of profile) retain(path);
  for (const name of children(images)) retain(images + name);
  return files;
}

/** Scene lists are mutable. Merge-only restores would resurrect subsequently created scenes. */
export function pruneProductionFiles(directory: string, retained: object) {
  for (const path of productionFiles(directory))
    if (!Object.hasOwn(retained, path)) rmSync(join(directory, path));
}
