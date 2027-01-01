import * as Schema from "effect/Schema";
import { readFile, writeFile, rename, mkdir, link, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { RequestError } from "@stream3/workflows/errors";

/** Maintenance must prove the show idle. Only a confirmed shutdown may end it. */
export const LiveStopRequestSchema = Schema.Struct({
  intent: Schema.Literals(["maintenance", "shutdown"]),
});
export type LiveStopRequest = typeof LiveStopRequestSchema.Type;

export const liveStorageVersion = 1;
export function incompatibleInstallation(directory?: string) {
  const location = directory ? " at " + directory : "";
  return new RequestError(
    "This installation uses an incompatible storage format. " +
      "Shut down stream3 and Live with the previous version. Move the entire Studio data folder" +
      location +
      " to a safe location, then restart stream3 to create a new installation.",
    409,
  );
}

const installationMetadata = Schema.Struct({
  hostId: Schema.NonEmptyString,
  controlToken: Schema.NonEmptyString,
  port: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 65535 })),
});
export const LiveInstallationSchema = Schema.Struct({
  ...installationMetadata.fields,
  production: Schema.Literal("libobs"),
  storageVersion: Schema.Literal(liveStorageVersion),
});
export const LiveDescriptorSchema = Schema.Struct({
  hostId: Schema.String,
  pid: Schema.Int.check(Schema.isGreaterThan(1)),
  port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 })),
});
export function parseInstallation(file: string, directory?: string) {
  // A parser error can quote part of the control token. Keep the same fixed
  // diagnostic at startup and during offline validation, recovery and restore.
  let value: unknown;
  try {
    value = JSON.parse(file);
  } catch {
    throw new RequestError("Invalid Live installation metadata.", 409);
  }
  if (
    Schema.is(installationMetadata)(value) &&
    !Schema.is(LiveInstallationSchema)(value)
  )
    throw incompatibleInstallation(directory);
  const parsed = Schema.decodeUnknownOption(LiveInstallationSchema)(value);
  if (parsed._tag === "None")
    throw new RequestError("Invalid Live installation metadata.", 409);
  return parsed.value;
}

export async function readInstallation(directory: string) {
  return parseInstallation(
    await readFile(join(directory, "installation.json"), "utf8"),
    dirname(directory),
  );
}

export async function assertProductionInstallation(directory: string) {
  try {
    await readInstallation(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export async function initializeInstallation(
  directory: string,
  hostId: string,
  port: number,
) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, `${randomUUID()}.tmp`);
  try {
    await writeFile(
      temporary,
      JSON.stringify({
        production: "libobs",
        storageVersion: liveStorageVersion,
        hostId,
        port,
        controlToken: randomBytes(32).toString("base64url"),
      }),
      { mode: 0o600 },
    );
    try {
      await link(temporary, join(directory, "installation.json"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  } finally {
    await rm(temporary, { force: true });
  }
  const installation = await readInstallation(directory);
  if (installation.hostId !== hostId)
    throw new RequestError("Live installation belongs to another studio", 409);
  return installation;
}
export async function writeDescriptor(
  directory: string,
  descriptor: Schema.Schema.Type<typeof LiveDescriptorSchema>,
) {
  const temporary = join(directory, `${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify(descriptor), { mode: 0o600 });
    await rename(temporary, join(directory, "connection.json"));
  } finally {
    await rm(temporary, { force: true });
  }
}
export async function readDescriptor(directory: string) {
  try {
    return Schema.decodeUnknownSync(LiveDescriptorSchema)(
      JSON.parse(await readFile(join(directory, "connection.json"), "utf8")),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
export function processExists(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}
