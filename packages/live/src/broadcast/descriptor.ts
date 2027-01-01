import * as Schema from "effect/Schema";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DescriptorSchema } from "./control-protocol.ts";

export const descriptorPath = (directory: string) =>
  join(directory, "broadcast-control.json");
export function processExists(pid: number) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}
export async function readDescriptor(directory: string) {
  try {
    return Schema.decodeUnknownSync(DescriptorSchema)(
      JSON.parse(await readFile(descriptorPath(directory), "utf8")),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
