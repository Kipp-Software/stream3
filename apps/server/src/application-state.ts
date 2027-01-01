import * as Schema from "effect/Schema";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

/** Release metadata is replaced in its own directory and flushed before handoff.
 * Windows journals the rename; it does not permit flushing directory handles. */
async function syncDirectory(directory: string) {
  if (process.platform === "win32") return;
  const handle = await open(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
export async function writeApplicationState(path: string, value: unknown) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    const handle = await open(temporary, "wx", 0o600);
    try {
      await handle.writeFile(JSON.stringify(value));
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, path);
    await syncDirectory(dirname(path));
  } finally {
    await rm(temporary, { force: true });
  }
}
const Version = Schema.String.check(Schema.isMinLength(1));
const InstallAttempt = Schema.Struct({
  id: Schema.String,
  sourceVersion: Version,
  targetVersion: Version,
});
const installPath = (directory: string) =>
  join(directory, "install-attempt.json");
export async function recordInstallAttempt(
  directory: string,
  sourceVersion: string,
  targetVersion: string,
) {
  const attempt = Schema.decodeUnknownSync(InstallAttempt)({
    id: randomUUID(),
    sourceVersion,
    targetVersion,
  });
  await writeApplicationState(installPath(directory), attempt);
}
export async function readInstallOutcome(
  directory: string,
  currentVersion: string,
) {
  let value: unknown;
  try {
    value = JSON.parse(await readFile(installPath(directory), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return { status: "none" } as const;
    throw error;
  }
  const attempt = Schema.decodeUnknownSync(InstallAttempt)(value);
  return {
    status:
      attempt.targetVersion === currentVersion ? "pending" : "not-applied",
    attempt,
  } as const;
}
/** Call only after this release's services and desktop renderer started successfully.
 * A matching version on disk alone is not evidence of a successful update. */
export async function confirmInstalledApplication(
  directory: string,
  version: string,
) {
  const outcome = await readInstallOutcome(directory, version);
  if (outcome.status === "pending") {
    await rm(installPath(directory));
    await syncDirectory(directory);
  }
  return outcome;
}
