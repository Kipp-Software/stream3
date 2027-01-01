import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { copyFile, mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";

type Archive = { file: string; digest: string; url: string };

function github(repository: string, revision: string, digest: string): Archive {
  return {
    file:
      repository.split("/")[1] + "-" + revision.split("/").at(-1) + ".tar.gz",
    digest,
    url: "https://codeload.github.com/" + repository + "/tar.gz/" + revision,
  };
}

// These sources correspond to the pinned codec binaries. The obs-deps
// release contains the platform build recipes, exact revisions and patches.
const desktop = [
  github(
    "obsproject/obs-deps",
    "refs/tags/2026-10-23",
    "5f46d2b7199bc1b26902a8414e0009c587c9abf083e29e075aba0af934008915",
  ),
  github(
    "FFmpeg/FFmpeg",
    "38b88335f99e76ed89ff3c93f877fdefce736c13",
    "2ae7e42343cfffb811d15cfe98b6d005f082595fcdf034d30a4ff90cfed9f9c6",
  ),
  github(
    "mirror/x264",
    "eaa68fad9e5d201d42fde51665f2d137ae96baf0",
    "580f07f08af23768074e5346bdf32c77b68b4d4e614f4998ea869b02fc29714d",
  ),
];

export async function packageDependencySource(
  cache: string,
  destination: string,
) {
  if (process.platform === "linux") return; // Built directly from the packaged sources.
  const directory = join(cache, "archives");
  await mkdir(directory, { recursive: true });
  await mkdir(destination, { recursive: true });
  for (const { file, digest, url } of desktop) {
    const path = join(directory, file);
    if (!existsSync(path)) {
      execFileSync(
        "curl",
        [
          "--fail",
          "--silent",
          "--show-error",
          "--location",
          "--retry",
          "3",
          "--max-time",
          "600",
          url,
          "--output",
          path + ".download",
        ],
        { stdio: "inherit" },
      );
      await rename(path + ".download", path);
    }
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    if (hash.digest("hex") !== digest) {
      await rm(path);
      throw new Error("Unexpected digest for " + file);
    }
    await copyFile(path, join(destination, file));
  }
}
