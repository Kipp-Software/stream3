import { applicationFiles as fs } from "./application-files.ts";
import { join } from "node:path";

/** Logical bytes give a conservative estimate for copies, including sparse files.
 * Preserve relative links in native frameworks and count the targets once. */
export async function applicationBytes(path: string): Promise<bigint> {
  // One limit for the whole tree, even when several nested frameworks are
  // encountered together. Never follow links or count a sparse file as free.
  const pending = [{ path, parents: [] as string[] }];
  let bytes = 0n;
  async function visit({ path, parents }: (typeof pending)[number]) {
    let stat;
    try {
      stat = await fs.lstat(path, { bigint: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    if (!stat.isDirectory()) {
      bytes += stat.size;
      return;
    }
    const real = await fs.realpath(path);
    if (parents.includes(real))
      throw new Error("Application copy contains a directory cycle");
    const ancestors = [...parents, real];
    for (const entry of await fs.readdir(path))
      pending.push({ path: join(path, entry), parents: ancestors });
  }
  while (pending.length) await Promise.all(pending.splice(-32).map(visit));
  return bytes;
}

/** An estimate, not a disk reservation: retain headroom for WAL growth and metadata. */
export async function requireApplicationCapacity(
  directory: string,
  bytes: bigint,
) {
  const { bavail, bsize } = await fs.statfs(directory, { bigint: true });
  const required = bytes + bytes / 5n + 64n * 1024n * 1024n;
  if (bavail * bsize < required)
    throw new Error(
      `Not enough disk space to update stream3 safely. Free at least ${Math.ceil(Number(required) / 1024 / 1024)} MiB for the application and data backup before retrying. The current release has not been replaced.`,
    );
}
