import { packageDependencySource } from "./dependency-source.ts";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export const version = "33.0.3";
export const cache = resolve(".stream3/runtime");
export const source = join(cache, "obs");
const buildInputs = [
  "package.json",
  "resources/icon.icns",
  "resources/icon.png",
  "packages/contracts/src/infrastructure/desktop-platform.ts",
  "packages/live/src/engine/layout.ts",
];
export const projects = [
  {
    name: "obs-studio",
    path: ".",
    commit: "f2aa9ce69caa7239ef26660b5889de4f53d9880e",
    patch: "engine",
  },
  {
    name: "obs-browser",
    path: "plugins/obs-browser",
    commit: "08a0ada1d77b7003735823ff07cf1be1fb427ac1",
    patch: "browser",
  },
  {
    name: "libdshowcapture",
    path: "deps/libdshowcapture/src",
    commit: "8878638324393815512f802640b0d5ce940161f1",
  },
  {
    name: "capture-device-support",
    path: "deps/libdshowcapture/src/external/capture-device-support",
    commit: "fe9630974d47f51bf54826e72fb8b654e620aa93",
  },
];

export function run(
  command: string,
  args: string[],
  cwd = source,
  env = process.env,
) {
  execFileSync(command, args, { cwd, env, stdio: "inherit" });
}

function git(directory: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd: directory,
    encoding: "utf8",
  }).trimEnd();
}

function verify(directory: string, commit: string) {
  if (git(directory, "rev-parse", "HEAD") !== commit)
    throw new Error(`Unexpected engine source revision in ${directory}`);
}

// The native checkout is a disposable dependency cache. Update only a known
// patch, preserving any work a developer made in the cache for debugging.
async function preparePatch(directory: string, name?: string) {
  const diff = () =>
    git(
      directory,
      "diff",
      "--no-ext-diff",
      "--ignore-submodules=all",
      "--abbrev=7",
      "HEAD",
    );
  const desired = name
    ? (await readFile(`scripts/engine/patches/${name}.patch`, "utf8"))
        .replaceAll("\r\n", "\n")
        .trimEnd()
    : "";
  const previous = join(cache, `${name}.patch`);
  const current = diff();
  if (current !== desired) {
    if (current) {
      if (
        !name ||
        !existsSync(previous) ||
        current !== (await readFile(previous, "utf8")).trimEnd()
      )
        throw new Error(
          `Local changes in ${directory}. Preserve them and move the engine cache before rebuilding.`,
        );
      run("git", ["apply", "--reverse", previous], directory);
    }
    if (desired)
      run(
        "git",
        ["apply", resolve(`scripts/engine/patches/${name}.patch`)],
        directory,
      );
    if (diff() !== desired)
      throw new Error(`Could not validate engine patch in ${directory}`);
  }
  if (name) await writeFile(previous, desired + "\n");
}

export async function prepareSource() {
  await mkdir(cache, { recursive: true });
  if (!existsSync(source)) {
    run(
      "git",
      [
        "-c",
        "advice.detachedHead=false",
        "clone",
        "--depth",
        "1",
        "--branch",
        version,
        "--config",
        "core.autocrlf=false",
        "https://github.com/obsproject/obs-studio.git",
        source,
      ],
      cache,
    );
  }
  verify(source, projects[0].commit);
  if (
    projects.some((project) => !existsSync(join(source, project.path, ".git")))
  )
    run("git", [
      "-c",
      "core.autocrlf=false",
      "submodule",
      "update",
      "--init",
      "--recursive",
      "--depth",
      "1",
      "--",
      "plugins/obs-browser",
      "deps/libdshowcapture/src",
    ]);
  for (const project of projects) {
    const directory = join(source, project.path);
    verify(directory, project.commit);
    await preparePatch(directory, project.patch);
  }
}

export async function buildId() {
  const digest = createHash("sha256")
    .update(process.platform)
    .update(process.arch);
  for (const root of ["apps/engine", "scripts/engine"]) {
    const files = await readdir(root, { recursive: true, withFileTypes: true });
    const paths = files
      .filter((file) => file.isFile() && !file.name.startsWith("."))
      .map((file) => join(file.parentPath, file.name))
      .sort();
    for (const path of paths) {
      if (path !== join("scripts/engine", "smoke.ts"))
        digest.update(path).update(await readFile(path));
    }
  }
  for (const path of buildInputs)
    digest.update(path).update(await readFile(path));
  return digest.digest("hex");
}

export async function packageSource(destination: string) {
  const root = join(destination, "source");
  await mkdir(root, { recursive: true });
  for (const project of projects) {
    run(
      "git",
      [
        "archive",
        "--format=tar.gz",
        "--prefix=" + (project.path === "." ? "obs/" : `obs/${project.path}/`),
        "--output=" + join(root, project.name + ".tar.gz"),
        project.commit,
      ],
      join(source, project.path),
    );
  }
  await cp(join(source, "COPYING"), join(root, "COPYING"));
  for (const file of buildInputs) await cp(file, join(root, file));
  if (process.platform === "win32")
    await cp(join(cache, "engine.ico"), join(root, "resources/engine.ico"));
  await cp("scripts/engine/README.md", join(root, "README.md"));
  for (const tree of ["apps/engine", "scripts/engine"])
    await cp(tree, join(root, tree), { recursive: true });
  await writeFile(
    join(root, "revisions.json"),
    JSON.stringify(projects, null, 2),
  );
  await packageDependencySource(cache, join(root, "dependencies"));
  const deps = join(source, ".deps");
  for (const name of await readdir(deps)) {
    const subdir = join(deps, name);
    if (
      name.startsWith("obs-deps-") &&
      !name.startsWith("obs-deps-qt") &&
      existsSync(join(subdir, "licenses"))
    )
      await cp(join(subdir, "licenses"), join(root, "licenses", name), {
        recursive: true,
      });
    if (name.startsWith("cef_binary_"))
      for (const file of ["LICENSE.txt", "CREDITS.html"])
        if (existsSync(join(subdir, file)))
          await cp(join(subdir, file), join(root, "licenses", "cef", file));
  }
  if (process.platform === "linux")
    for (const file of [
      "ffmpeg-8.0.4.tar.xz",
      "x264.tar.gz",
      "libvpx-1.17.0.tar.gz",
      "nv-codec-headers.tar.gz",
      "mbedtls-3.6.8.tar.bz2",
    ])
      await cp(join(deps, file), join(root, file));
}
