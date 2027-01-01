import { assertDesktopTarget } from "@stream3/contracts";
import { createHash } from "node:crypto";
import {
  mkdir,
  readFile,
  writeFile,
  chmod,
  rm,
  rename,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setupFfmpeg } from "./ffmpeg-setup.ts";

export const mediaVersion = "1.21.1";
const archives: Record<string, { file: string; sha256: string }> = {
  "darwin-arm64": {
    file: "darwin_arm64.tar.gz",
    sha256: "25e20ed41611f1f3103b8359585210b29b11b69fa0d9e11bd11b92f7bbcb42ef",
  },
  "linux-x64": {
    file: "linux_amd64.tar.gz",
    sha256: "653abc672a3e693f8d3b2717752492fdcfb8072291ec108d03d3dd857411b0ee",
  },
  "win32-x64": {
    file: "windows_amd64.zip",
    sha256: "faa97974861eb75a68b5aa326c78e7e7a6f670b5ef191bace78e715130381f23",
  },
};
export async function setupMedia() {
  assertDesktopTarget(process.platform, process.arch);
  const platform = `${process.platform}-${process.arch}`;
  const archive = archives[platform];
  if (!archive) throw new Error(`Media relay is not packaged for ${platform}`);
  const directory = resolve(".stream3/media", `${mediaVersion}-${platform}`);
  const binary = join(
    directory,
    process.platform === "win32" ? "mediamtx.exe" : "mediamtx",
  );
  let installed = false;
  try {
    const expected = await readFile(join(directory, "binary.sha256"), "utf8");
    if (
      createHash("sha256")
        .update(await readFile(binary))
        .digest("hex") === expected
    )
      installed = true;
  } catch {
    /* Install the pinned, verified archive below. */
  }
  if (installed) {
    await setupFfmpeg(directory);
    return directory;
  }
  const temporary = `${directory}-${process.pid}.tmp`;
  await mkdir(temporary, { recursive: true });
  try {
    const response = await fetch(
      `https://github.com/bluenviron/mediamtx/releases/download/v${mediaVersion}/mediamtx_v${mediaVersion}_${archive.file}`,
      { signal: AbortSignal.timeout(120000) },
    );
    if (!response.ok)
      throw new Error(`Media relay download failed (${response.status})`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (createHash("sha256").update(bytes).digest("hex") !== archive.sha256)
      throw new Error("Media relay checksum did not match");
    const downloaded = join(temporary, archive.file);
    await writeFile(downloaded, bytes);
    await promisify(execFile)("tar", ["-xf", downloaded, "-C", temporary]);
    await rm(downloaded);
    const name = process.platform === "win32" ? "mediamtx.exe" : "mediamtx";
    await chmod(join(temporary, name), 0o755);
    await writeFile(
      join(temporary, "binary.sha256"),
      createHash("sha256")
        .update(await readFile(join(temporary, name)))
        .digest("hex"),
    );
    await rm(directory, { recursive: true, force: true });
    await rename(temporary, directory);
    await setupFfmpeg(directory);
    return directory;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
if (process.argv[1]?.endsWith("media-setup.ts"))
  console.log(await setupMedia());
