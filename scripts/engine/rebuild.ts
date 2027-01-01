/** Standalone native build from the installed source archives. */
import { deepStrictEqual } from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { compileEngine } from "./build.ts";
import { cache, projects, run, source } from "./source.ts";

deepStrictEqual(JSON.parse(await readFile("revisions.json", "utf8")), projects);
if (process.argv[2] === "--unpack") {
  await mkdir(cache, { recursive: true });
  // Never overlay an earlier extraction containing local changes.
  await mkdir(source);
  for (const project of projects)
    run("tar", ["-xzf", resolve(project.name + ".tar.gz")], cache);
  for (const { patch, path } of projects)
    if (patch)
      run(
        "git",
        [
          "apply",
          "--no-index",
          resolve("scripts/engine/patches/" + patch + ".patch"),
        ],
        join(source, path),
        { ...process.env, GIT_CEILING_DIRECTORIES: cache },
      );
  console.log("Unpacked engine sources at", source);
} else if (!process.argv[2]) {
  await compileEngine(resolve("rebuild"));
} else {
  throw new Error("Run with --unpack to extract or no arguments to build.");
}
