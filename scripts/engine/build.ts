import { assertDesktopTarget } from "../../packages/contracts/src/infrastructure/desktop-platform.ts";
import { existsSync } from "node:fs";
import {
  cp,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  engineFiles,
  engineLayout,
} from "../../packages/live/src/engine/layout.ts";
import {
  buildId,
  cache,
  packageSource,
  prepareSource,
  run,
  source,
  version,
} from "./source.ts";

const mac = process.platform === "darwin";
const windows = process.platform === "win32";
const linux = process.platform === "linux";
const destination = resolve(".stream3/engine");
const build = join(
  source,
  mac ? "build_macos" : windows ? "build_x64" : "build_ubuntu",
);
const nativeTests = process.env.STREAM3_TEST_ENGINE === "1";
const libraries = join(source, ".deps/linux");
const env = {
  ...process.env,
  ...(linux
    ? {
        // GNU ld must resolve FFmpeg's indirect dependencies while linking the
        // upstream test tools. The staged runtime uses relative RPATHs instead.
        LD_LIBRARY_PATH: [join(libraries, "lib"), process.env.LD_LIBRARY_PATH]
          .filter(Boolean)
          .join(":"),
        PKG_CONFIG_PATH: [
          join(libraries, "lib/pkgconfig"),
          process.env.PKG_CONFIG_PATH,
        ]
          .filter(Boolean)
          .join(":"),
      }
    : {}),
};
const cmake = (...args: string[]) => run("cmake", args, source, env);
const parallel = ["--parallel", String(Math.min(8, availableParallelism()))];

async function configure() {
  if (linux) run("bash", [resolve("scripts/engine/linux-dependencies.sh")]);
  if (windows && existsSync("resources/engine.ico")) {
    await cp("resources/engine.ico", join(cache, "engine.ico"));
  } else if (windows) {
    const { default: sharp } = await import("sharp");
    const pixels = await sharp("resources/icon.png")
      .resize(256, 256)
      .png()
      .toBuffer();
    // A single 256px PNG entry from the same product icon as the desktop.
    const header = Buffer.from([
      0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 32, 0, 0, 0, 0, 0, 22, 0, 0, 0,
    ]);
    header.writeUInt32LE(pixels.length, 14);
    await writeFile(join(cache, "engine.ico"), Buffer.concat([header, pixels]));
  }
  const target = mac
    ? [
        "--preset",
        "macos",
        "-DCMAKE_OSX_ARCHITECTURES=arm64",
        "-DOBS_CODESIGN_IDENTITY=-",
        "-DSPARKLE_APPCAST_URL=",
        "-DSPARKLE_PUBLIC_KEY=",
      ]
    : windows
      ? [
          "--preset",
          "windows-x64",
          "-DCMAKE_INSTALL_DEFAULT_COMPONENT_NAME=Runtime",
          "-DSTREAM3_ICON_FILE=" +
            join(cache, "engine.ico").replaceAll("\\", "/"),
        ]
      : [
          "--preset",
          "ubuntu",
          "-DCMAKE_INSTALL_LIBDIR=lib",
          "-DCMAKE_BUILD_TYPE=Release",
          "-DENABLE_RELOCATABLE=ON",
          "-DENABLE_BROWSER=ON",
          "-DENABLE_WAYLAND=ON",
          "-DENABLE_NEW_MPEGTS_OUTPUT=OFF",
          "-DCEF_ROOT_DIR=" +
            join(source, ".deps/cef_binary_7871_linux_x86_64"),
          "-DCMAKE_PREFIX_PATH=" + libraries,
        ];
  cmake(
    ...target,
    "-DOBS_VERSION_OVERRIDE=" + version,
    "-DSTREAM3_ENGINE_SOURCE=" + resolve("apps/engine"),
    "-DENABLE_FRONTEND=OFF",
    "-DENABLE_SCRIPTING=OFF",
    "-DENABLE_BROWSER_PANELS=OFF",
    "-DENABLE_VIRTUALCAM=OFF",
    "-DENABLE_AJA=OFF",
    "-DENABLE_DECKLINK=OFF",
    "-DENABLE_VLC=OFF",
    "-DENABLE_VST=OFF",
    "-DENABLE_WEBRTC=OFF",
    "-DENABLE_WHATSNEW=OFF",
    "-DENABLE_SERVICE_UPDATES=OFF",
    ...(windows ? ["-DENABLE_COMPAT_UPDATES=OFF"] : []),
    "-DHAS_INTERPROCEDURAL_OPTIMIZATION=OFF",
    "-DSTREAM3_NODE_EXECUTABLE=" + process.execPath.replaceAll("\\", "/"),
    "-DSTREAM3_TEST_ENCODER_PROPERTIES=" + (nativeTests ? "ON" : "OFF"),
    "-DSTREAM3_TEST_IMAGE_STORE=" + (nativeTests ? "ON" : "OFF"),
  );
}

function verifyNative() {
  cmake(
    "--build",
    build,
    "--config",
    "Release",
    "--target",
    "encoder-properties-test",
    "scenes-properties-test",
    ...(mac ? ["capture-preview-test"] : []),
    "image-store-test",
    "image-store-protocol-cli",
    ...parallel,
  );
  const tests = join(build, "stream3-engine");
  const testEnv: NodeJS.ProcessEnv = { ...env };
  if (windows)
    testEnv.PATH = [
      join(build, "rundir/Release/bin/64bit"),
      process.env.PATH,
    ].join(";");
  if (linux)
    testEnv.LD_LIBRARY_PATH = [
      join(build, "rundir/Release/lib"),
      join(libraries, "lib"),
    ].join(":");
  run(
    "ctest",
    [
      "--test-dir",
      tests,
      "-C",
      "Release",
      "--output-on-failure",
      "--no-tests=error",
    ],
    source,
    testEnv,
  );
}

async function stageRuntime(path: string) {
  if (mac) {
    await cp(
      join(build, "stream3-engine/Release/Stream3Engine.app"),
      join(path, "Stream3Engine.app"),
      { recursive: true, verbatimSymlinks: true },
    );
    run("codesign", [
      "--verify",
      "--deep",
      "--strict",
      join(path, "Stream3Engine.app"),
    ]);
    return;
  }
  cmake(
    "--install",
    build,
    "--config",
    "Release",
    "--component",
    "Runtime",
    "--prefix",
    path,
  );
  if (linux) run("bash", [resolve("scripts/engine/stage-linux.sh"), path]);
  if (windows)
    for (const file of await readdir(path, { recursive: true }))
      if (file.toLowerCase().endsWith(".pdb")) await rm(join(path, file));
}

// libobs can stop discovery at the first missing core module, even one
// unrelated to a requested feature. Check the exact CMake-generated list.
async function verifyCoreModules(staging: string) {
  const registry = await readFile(
    join(build, "libobs/obs-core-modules.c"),
    "utf8",
  );
  const count = Number(
    /obs_core_modules_count\s*=\s*(\d+)/.exec(registry)?.[1],
  );
  const modules = Array.from(
    registry.matchAll(/^\s*"([\w.-]+)",?\s*$/gm),
    (match) => match[1]!,
  );
  if (!count || modules.length !== count)
    throw new Error("Could not read the libobs core module registry");
  const layout = engineLayout(process.platform);
  const missing = modules
    .map(layout.module)
    .filter((file) => !existsSync(join(staging, file)));
  if (missing.length)
    throw new Error("Missing libobs core modules: " + missing.join(", "));
}

/** The distributed source tree uses this same compiler and staging path. */
export async function compileEngine(staging: string) {
  assertDesktopTarget(process.platform, process.arch);
  await configure();
  // Xcode does not prune disabled modules from incremental builds.
  if (mac)
    await rm(join(build, "stream3-engine/Release/Stream3Engine.app"), {
      recursive: true,
      force: true,
    });
  // Windows and Linux also need dynamically loaded graphics backends and
  // capture helpers that are not direct dependencies of the engine target.
  cmake(
    "--build",
    build,
    ...(mac ? ["--target", "stream3-engine"] : []),
    "--config",
    "Release",
    ...parallel,
  );
  if (nativeTests) verifyNative();
  await mkdir(staging);
  await stageRuntime(staging);
  await verifyCoreModules(staging);
  // Check every platform's actual payload, including automatic dependency
  // copies from Xcode and Visual Studio, before adding upstream archives.
  for (const path of await readdir(staging, { recursive: true })) {
    const name = path.split(/[\\/]/).at(-1)!;
    if (
      /^(?:obs(?:32|64)?\.exe|obs-studio(?:\.app)?|obs-websocket.*|stream3-bridge.*|(?:lib)?obs-frontend-api.*|(?:lib)?Qt[56]?(?:Core|Gui|Widgets).*)$/i.test(
        name,
      )
    )
      throw new Error(
        "Unexpected OBS frontend dependency in engine payload: " + path,
      );
  }
}

/** The app and its retained Live release carry the same native engine.
 * Development and smoke tests share a build, never a user's running profile. */
export async function buildEngine() {
  assertDesktopTarget(process.platform, process.arch);
  const id = await buildId();
  const stamp = join(cache, "engine.id");
  const required = engineFiles(process.platform);
  const installed = (path: string) =>
    required.every((file) => existsSync(join(path, file)));
  if (
    !nativeTests &&
    (await readFile(stamp, "utf8").catch(() => "")) === id &&
    installed(destination)
  )
    return destination;
  await prepareSource();
  const staging = join(cache, "install");
  await rm(staging, { recursive: true, force: true });
  await compileEngine(staging);
  await packageSource(staging);
  if (!installed(staging))
    throw new Error(
      "Incomplete production engine build. Missing " +
        required.filter((file) => !existsSync(join(staging, file))).join(", "),
    );
  await rm(destination, { recursive: true, force: true });
  await rename(staging, destination);
  await writeFile(stamp, id);
  return destination;
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  console.log("Production engine built at", await buildEngine());
