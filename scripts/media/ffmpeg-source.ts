import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const run = promisify(execFile);
const sources = [
  {
    name: "ffmpeg-7.1.2.tar.xz",
    directory: "ffmpeg-7.1.2",
    url: "https://ffmpeg.org/releases/ffmpeg-7.1.2.tar.xz",
    sha256: "089bc60fb59d6aecc5d994ff530fd0dcb3ee39aa55867849a2bbc4e555f9c304",
  },
  {
    name: "x264.tar.gz",
    directory: "x264-31e19f92f00c7003fa115047ce50978bc98c3a0d",
    url: "https://codeload.github.com/mirror/x264/tar.gz/31e19f92f00c7003fa115047ce50978bc98c3a0d",
    sha256: "d053c9d86988d6bc78237ca5205865c5ddf99c98ef4cd9927eec8f6d388f6dd9",
  },
];
const buildVersion = "7.1.2-x264-31e19f9-macos13.5-v3";
/** Rebuildable GPL encoder with no nonfree components or third-party dynamic libraries. */
export async function setupSourceFfmpeg(directory: string) {
  directory = resolve(directory);
  const binary = join(directory, "ffmpeg");
  const marker = join(directory, "ffmpeg-source.json");
  try {
    const saved = JSON.parse(await readFile(marker, "utf8"));
    if (
      saved.version === buildVersion &&
      saved.sha256 ===
        createHash("sha256")
          .update(await readFile(binary))
          .digest("hex")
    )
      return;
  } catch {
    /* Build the pinned sources. */
  }
  try {
    await run("pkg-config", ["--version"]);
  } catch {
    throw new Error(
      "Building the macOS encoder requires Xcode Command Line Tools, make, pkg-config, and nasm (brew install pkgconf nasm).",
    );
  }
  const workspace = join(directory, "ffmpeg-build");
  const sourceDirectory = join(directory, "source");
  await mkdir(workspace, { recursive: true });
  await mkdir(sourceDirectory, { recursive: true });
  console.log(
    "Building the local vertical encoder from pinned FFmpeg and x264 sources…",
  );
  try {
    for (const source of sources) {
      const archive = join(sourceDirectory, source.name);
      let bytes: Buffer;
      try {
        bytes = await readFile(archive);
      } catch {
        const response = await fetch(source.url, {
          signal: AbortSignal.timeout(120000),
        });
        if (!response.ok)
          throw new Error(`Source download failed (${response.status})`);
        bytes = Buffer.from(await response.arrayBuffer());
      }
      if (createHash("sha256").update(bytes).digest("hex") !== source.sha256)
        throw new Error(`Checksum did not match for ${source.name}`);
      await writeFile(archive, bytes);
      await run("tar", ["xf", archive, "-C", workspace]);
    }
    const prefix = join(workspace, "local");
    const x264 = join(workspace, sources[1].directory);
    const ffmpeg = join(workspace, sources[0].directory);
    const command = async (
      cwd: string,
      executable: string,
      args: string[],
      env = process.env,
    ) => {
      try {
        await run(executable, args, { cwd, env, maxBuffer: 16_000_000 });
      } catch (error) {
        throw new Error(
          `Encoder build failed: ${executable}: ${(error as Error).message.slice(-4000)}`,
        );
      }
    };
    const x264Args = [
      `--prefix=${prefix}`,
      "--enable-static",
      "--enable-pic",
      "--disable-cli",
      "--disable-opencl",
      "--extra-cflags=-mmacosx-version-min=13.5",
      "--extra-ldflags=-mmacosx-version-min=13.5",
    ];
    await command(x264, "./configure", x264Args);
    await command(x264, "make", ["-j4"]);
    await command(x264, "make", ["install"]);
    const configure = [
      "--disable-autodetect",
      "--disable-doc",
      "--disable-debug",
      "--disable-shared",
      "--enable-static",
      "--enable-gpl",
      "--enable-libx264",
      "--enable-zlib",
      "--disable-everything",
      "--disable-ffplay",
      "--disable-ffprobe",
      "--enable-ffmpeg",
      `--extra-cflags=-I${prefix}/include -mmacosx-version-min=13.5`,
      `--extra-ldflags=-L${prefix}/lib -mmacosx-version-min=13.5`,
      "--enable-protocol=file,pipe,tcp,udp,rtmp,rtp",
      "--enable-demuxer=rtsp,rtp,flv,mov,wav",
      "--enable-muxer=flv,image2pipe,mp4",
      "--enable-decoder=h264,aac,pcm_s16le,png,wrapped_avframe",
      "--enable-encoder=libx264,aac,png",
      "--enable-parser=h264,aac",
      "--enable-indev=lavfi",
      "--enable-filter=color,drawbox,sine,split,crop,scale,pad,overlay,setsar,fps,format,setpts,asetpts,aresample,anull,null",
      "--enable-bsf=aac_adtstoasc,h264_mp4toannexb,extract_extradata",
    ];
    await command(ffmpeg, "./configure", configure, {
      ...process.env,
      PKG_CONFIG_PATH: join(prefix, "lib/pkgconfig"),
    });
    await command(ffmpeg, "make", ["-j4"]);
    await cp(join(ffmpeg, "ffmpeg"), binary);
    await cp(
      join(ffmpeg, "COPYING.GPLv2"),
      join(directory, "FFmpeg.COPYING.GPLv2"),
    );
    await cp(join(ffmpeg, "LICENSE.md"), join(directory, "FFmpeg.LICENSE"));
    await cp(join(ffmpeg, "README.md"), join(directory, "FFmpeg.README"));
    await cp(join(x264, "COPYING"), join(directory, "x264.COPYING"));
    await writeFile(
      join(sourceDirectory, "build.json"),
      JSON.stringify({ sources, x264Args, configure }, null, 2),
    );
    await cp(
      "scripts/media/ffmpeg-source.ts",
      join(sourceDirectory, "ffmpeg-source.ts"),
    );
    await writeFile(
      marker,
      JSON.stringify({
        version: buildVersion,
        sha256: createHash("sha256")
          .update(await readFile(binary))
          .digest("hex"),
      }),
    );
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}
