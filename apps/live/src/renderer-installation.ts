import { createHash, randomUUID } from "node:crypto";
import {
  cp,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { RequestError } from "@stream3/workflows/errors";

type RendererSource =
  | { type: "install"; webRoot: string }
  | { type: "installed" };

/** Installs immutable renderer bytes and resolves the committed local release */
export async function installedRenderer(
  directory: string,
  source: RendererSource,
): Promise<string> {
  const rendererRoot = join(directory, "renderer");
  await mkdir(rendererRoot, { recursive: true, mode: 0o700 });
  const currentRenderer = join(rendererRoot, "current");
  let build: string;
  if (source.type === "install") {
    const index = await readFile(join(source.webRoot, "index.html"));
    build = createHash("sha256").update(index).digest("hex");
    const destination = join(rendererRoot, build);
    try {
      await stat(join(destination, ".complete"));
    } catch {
      const temporary = join(rendererRoot, `${build}.${randomUUID()}.tmp`);
      try {
        await cp(source.webRoot, temporary, { recursive: true });
        await writeFile(join(temporary, ".complete"), "");
        await rename(temporary, destination);
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    }
    const pointer = join(rendererRoot, `${randomUUID()}.tmp`);
    await writeFile(pointer, build, { mode: 0o600 });
    await rename(pointer, currentRenderer);
  } else build = (await readFile(currentRenderer, "utf8")).trim();
  if (!/^[a-f0-9]{64}$/.test(build))
    throw new RequestError("Invalid installed renderer identity", 409);
  const renderer = join(rendererRoot, build);
  await stat(join(renderer, ".complete"));
  return renderer;
}
