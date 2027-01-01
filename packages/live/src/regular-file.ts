import { constants, open } from "node:fs/promises";
import { RequestError } from "@stream3/workflows/errors";

/** Open without waiting for a FIFO peer, then validate the actual descriptor.
 * The caller owns the returned handle. Never pass O_TRUNC: validate before truncating. */
export async function openRegularFile(
  path: string,
  flags = constants.O_RDONLY,
) {
  const file = await open(path, flags | constants.O_NONBLOCK);
  try {
    if (!(await file.stat()).isFile())
      throw new RequestError("Choose a regular file");
    return file;
  } catch (error) {
    await file.close();
    throw error;
  }
}
