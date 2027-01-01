import { createHash } from "node:crypto";
import { readFile, writeFile, chmod, rename } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { setupSourceFfmpeg } from "./ffmpeg-source.ts";

const binaries: Record<string, string> = {
  "linux-x64":
    "bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa",
  "win32-x64":
    "8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77",
};
export async function setupFfmpeg(directory: string) {
  if (process.platform === "darwin") return setupSourceFfmpeg(directory);
  const platform = `${process.platform}-${process.arch}`;
  const binary = join(
    directory,
    process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
  );
  try {
    if (
      createHash("sha256")
        .update(await readFile(binary))
        .digest("hex") ===
      (await readFile(join(directory, "ffmpeg.sha256"), "utf8"))
    )
      return;
  } catch {
    /* Install the verified archive. */
  }
  const download = async (name: string) => {
    const response = await fetch(
      `https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/${name}`,
      { signal: AbortSignal.timeout(120000) },
    );
    if (!response.ok)
      throw new Error(`FFmpeg download failed (${response.status})`);
    return Buffer.from(await response.arrayBuffer());
  };
  const compressed = await download(`ffmpeg-${platform}.gz`);
  if (
    createHash("sha256").update(compressed).digest("hex") !== binaries[platform]
  )
    throw new Error("FFmpeg checksum did not match");
  const bytes = gunzipSync(compressed, { maxOutputLength: 200_000_000 });
  await writeFile(`${binary}.tmp`, bytes);
  await chmod(`${binary}.tmp`, 0o755);
  await rename(`${binary}.tmp`, binary);
  for (const name of ["LICENSE", "README"])
    await writeFile(
      join(directory, `FFmpeg.${name}`),
      await download(`${platform}.${name}`),
    );
  await writeFile(
    join(directory, "ffmpeg.sha256"),
    createHash("sha256").update(bytes).digest("hex"),
  );
}
