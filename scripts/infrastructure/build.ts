import { execFileSync } from "node:child_process";
import {
  AppVersion,
  assertDesktopTarget,
  DesktopFileName,
} from "@stream3/contracts";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { build } from "esbuild";
import { access, mkdir, writeFile, cp, rm } from "node:fs/promises";
import { buildDesktopAssets } from "./desktop-assets.ts";
import { dependencyNotices } from "./dependency-notices.ts";
import { setupMedia } from "../media/media-setup.ts";
import { buildEngine } from "../engine/build.ts";
assertDesktopTarget(process.platform, process.arch);
const engine = await buildEngine();
await rm("dist/engine", { recursive: true, force: true });
await cp(engine, "dist/engine", { recursive: true, verbatimSymlinks: true });
await cp(await setupMedia(), "dist/media", { recursive: true });
await cp("LICENSE", "dist/LICENSE");
await cp("THIRD_PARTY_NOTICES.md", "dist/THIRD_PARTY_NOTICES.md");
await writeFile("dist/DEPENDENCY_NOTICES.txt", await dependencyNotices());
await cp("resources/typescript-LICENSE.txt", "dist/typescript-LICENSE.txt");
await mkdir("dist/server", { recursive: true });
await cp("apps/broadcast/src/media-worker.mjs", "dist/server/media-worker.mjs");
await build({
  entryPoints: {
    main: "apps/server/src/main.ts",
    "live-engine": "apps/live/src/entry.ts",
    "script-worker": "packages/live/src/automation/script-worker.ts",
    "image-worker": "packages/live/src/community/image-worker.ts",
    "credential-worker": "packages/live/src/credential-worker.ts",
    "broadcast-worker": "apps/broadcast/src/worker-main.ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  outdir: "dist/server",
  outExtension: { ".js": ".mjs" },
  banner: {
    js: "import { createRequire as __stream3CreateRequire } from 'node:module'; const require = __stream3CreateRequire(import.meta.url);",
  },
  external: ["bufferutil", "utf-8-validate", "@napi-rs/keyring"],
});
await build({
  entryPoints: ["apps/gateway/src/main.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  outfile: "dist/gateway/main.mjs",
  banner: {
    js: "import { createRequire as __stream3CreateRequire } from 'node:module'; const require = __stream3CreateRequire(import.meta.url);",
  },
  external: ["bufferutil", "utf-8-validate"],
});
await build({
  entryPoints: ["apps/desktop/src/main.ts", "apps/desktop/src/preload.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  outdir: "dist/desktop",
  outExtension: { ".js": ".cjs" },
  external: ["electron"],
});
await build({
  entryPoints: ["apps/live-helper/src/main.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  outfile: "dist/live-helper/main.cjs",
  external: ["electron", "uiohook-napi"],
});
await cp("apps/desktop/src/entry.cjs", "dist/desktop/entry.cjs");
for (const file of [
  "midi.html",
  "midi-preload.cjs",
  "core-preload.cjs",
  "core-prompt.html",
  "core-prompt.js",
  "core-controller.html",
  "core-controller.js",
  "core-voice.html",
  "core-voice.js",
  "core-voice-worklet.js",
  "core-voice-preload.cjs",
  "core-controller-preload.cjs",
  "midi-renderer.js",
  "audio.html",
])
  await cp(`apps/live-helper/${file}`, `dist/live-helper/${file}`);
await buildDesktopAssets("dist/desktop/assets");
await writeFile(
  "dist/package.json",
  JSON.stringify({
    name: "stream3",
    version: AppVersion,
    main: "desktop/entry.cjs",
    desktopName: DesktopFileName,
    description: "stream3",
    homepage: "https://kipp.software",
    author: "stream3",
    license: "AGPL-3.0-or-later",
  }),
);

// Preserve the native credential-store binding beside the detached host.
await rm("dist/node_modules", { recursive: true, force: true });
await mkdir("dist/node_modules/@napi-rs", { recursive: true });
const keyringRequire = createRequire(
  createRequire(import.meta.url).resolve("@napi-rs/keyring"),
);
await cp(
  dirname(createRequire(import.meta.url).resolve("@napi-rs/keyring")),
  "dist/node_modules/@napi-rs/keyring",
  { recursive: true, dereference: true },
);
const nativeName = `@napi-rs/keyring-${process.platform === "darwin" ? "darwin-arm64" : process.platform === "win32" ? "win32-x64-msvc" : "linux-x64-gnu"}`;
await cp(
  dirname(keyringRequire.resolve(nativeName)),
  `dist/node_modules/${nativeName}`,
  {
    recursive: true,
    dereference: true,
  },
);

await cp(
  "packages/live/src/accounts/youtube.proto",
  "dist/server/youtube.proto",
);
await cp(
  "packages/live/src/accounts/youtube-LICENSE.txt",
  "dist/server/youtube-LICENSE.txt",
);

// esbuild banners are outside its symbol analysis. Parse the emitted entrypoints
// so a successful bundle cannot conceal duplicate declarations in installed code.
for (const entry of [
  "server/main.mjs",
  "server/live-engine.mjs",
  "server/credential-worker.mjs",
  "server/image-worker.mjs",
  "server/broadcast-worker.mjs",
  "gateway/main.mjs",
  "live-helper/main.cjs",
])
  execFileSync(process.execPath, ["--check", `dist/${entry}`]);

// Retained Live helpers load the N-API input hook only after explicit configuration.
const inputRequire = createRequire(import.meta.url);
const inputPackage = dirname(inputRequire.resolve("uiohook-napi/package.json"));
const inputDependencyRequire = createRequire(
  inputRequire.resolve("uiohook-napi"),
);
const inputPrebuilds = join(inputPackage, "prebuilds");
const inputTarget = `${process.platform}-${process.arch}`;
await access(join(inputPrebuilds, inputTarget, "uiohook-napi.node"));
for (const [name, directory] of [
  ["uiohook-napi", inputPackage],
  [
    "node-gyp-build",
    dirname(inputDependencyRequire.resolve("node-gyp-build/package.json")),
  ],
]) {
  await cp(directory, `dist/node_modules/${name}`, {
    recursive: true,
    dereference: true,
    filter: (source) =>
      basename(source) !== "node_modules" &&
      (dirname(source) !== inputPrebuilds || basename(source) === inputTarget),
  });
}
await cp(
  "resources/licenses/libuiohook-LGPL-3.0.txt",
  "dist/node_modules/uiohook-napi/LGPL-3.0.txt",
);
await cp(
  "resources/licenses/libuiohook-GPL-3.0.txt",
  "dist/node_modules/uiohook-napi/GPL-3.0.txt",
);
