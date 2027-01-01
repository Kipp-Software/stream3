import { assertProductionInstallation } from "@stream3/live/installation";
import { engineFiles } from "@stream3/live/engine/layout";
import {
  applicationBytes,
  requireApplicationCapacity,
} from "./application-capacity.ts";
import { writeApplicationState } from "./application-state.ts";
import * as Schema from "effect/Schema";
import { constants, existsSync } from "node:fs";
import {
  backupInstallation,
  installationBackupBytes,
  assertInstallationStopped,
} from "./persistence/installation-backup.ts";
import { applicationFiles } from "./application-files.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  join,
  relative,
  isAbsolute,
  dirname,
  basename,
  win32,
} from "node:path";
import { randomUUID } from "node:crypto";
import { installationLease } from "@stream3/live/installation-lease";
import { liveServiceRegistered } from "./live-supervisor.ts";

const { cp, mkdir, readFile, rm, access, readdir } = applicationFiles;

export type ApplicationRelease = {
  version: string;
  executable: string;
  entry: string;
  webRoot: string;
  activation: "starting" | "ready";
};
type ReleaseOptions = {
  directory: string;
  version: string;
  application: string;
  executableRelative: string;
  resourcesRelative: string;
  builtApp?: string;
  nixStore?: true;
};
const ReleaseSelection = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-f0-9-]{36}$/)),
  activation: Schema.optional(Schema.Literals(["starting", "ready"])),
  previous: Schema.optional(
    Schema.String.check(Schema.isPattern(/^[a-f0-9-]{36}$/)),
  ),
});
type Selection = { id: string; previous?: string; release: ApplicationRelease };
async function selectedRelease(
  directory: string,
): Promise<Selection | undefined> {
  let selected: Schema.Schema.Type<typeof ReleaseSelection>;
  try {
    selected = Schema.decodeUnknownSync(ReleaseSelection)(
      JSON.parse(await readFile(join(directory, "release.json"), "utf8")),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  const { id, previous } = selected;
  // A retained selection without readiness evidence must be confirmed on startup.
  const activation = selected.activation ?? "starting";
  const root = join(directory, "releases", id);
  const metadata = JSON.parse(
    await readFile(join(root, "release.json"), "utf8"),
  );
  const paths = {} as Omit<ApplicationRelease, "version" | "activation">;
  for (const key of ["executable", "entry", "webRoot"] as const) {
    const path = metadata[key];
    if (
      typeof path !== "string" ||
      isAbsolute(path) ||
      relative(root, join(root, path)).startsWith("..")
    )
      throw new Error("Invalid application release path");
    paths[key] = join(root, path);
    await access(paths[key]);
  }
  const version = await packageVersion(
    join(dirname(paths.entry), "..", "package.json"),
  );
  return { id, previous, release: { ...paths, version, activation } };
}
async function packageVersion(path: string) {
  const { version } = JSON.parse(await readFile(path, "utf8"));
  if (typeof version !== "string" || !version)
    throw new Error("Application package has no version");
  return version;
}

/** Runtime processes can only consume the release chosen by the desktop/startup
 * boundary. They cannot independently upgrade or adopt a different package. */
export async function applicationRelease(directory: string, version: string) {
  const selected = await selectedRelease(directory);
  if (!selected || selected.release.version !== version)
    throw new Error(
      "Application release is not ready. Open stream3 to finish the update.",
    );
  return selected.release;
}

/** Before the installer stops any owner, budget a complete retained runtime and backup.
 * The installed candidate is checked again during startup before it is copied. */
export async function preflightApplicationUpdate(
  options: Pick<
    ReleaseOptions,
    "directory" | "application" | "builtApp" | "nixStore"
  >,
) {
  await mkdir(options.directory, { recursive: true, mode: 0o700 });
  await assertProductionInstallation(options.directory);
  const bytes =
    (options.nixStore ? 0n : await applicationBytes(options.application)) +
    (options.builtApp ? await applicationBytes(options.builtApp) : 0n) +
    (await installationBackupBytes(dirname(options.directory)));
  await requireApplicationCapacity(options.directory, bytes);
}

/** Startup confirmation, never an automatic database rollback. A failed start
 * retains its selection, prior bundle and snapshot for explicit recovery. */
export async function confirmApplicationRelease(
  directory: string,
  version: string,
) {
  using activation = installationLease(
    join(directory, "activation"),
    "maintenance",
  );
  void activation;
  const selected = await selectedRelease(directory);
  if (!selected || selected.release.version !== version)
    throw new Error("Cannot confirm another application release");
  if (selected.release.activation === "starting")
    await writeApplicationState(join(directory, "release.json"), {
      id: selected.id,
      activation: "ready",
      previous: selected.previous,
    });
}

/** Copy and validate the whole candidate before interrupting anything. The one
 * activation callback retires idle owners; this boundary snapshots data. Only then can the
 * selection change under the installation lease. A failed candidate never changes
 * the selection, renderer or user data; one previous complete release is retained. */
export async function prepareApplicationRelease(
  options: ReleaseOptions,
  activate: () => Promise<void>,
): Promise<ApplicationRelease> {
  // Separate from owner leases: an update may wait while the old show runs.
  using activation = installationLease(
    join(options.directory, "activation"),
    "maintenance",
  );
  void activation;
  await assertProductionInstallation(options.directory);
  const existing = await selectedRelease(options.directory);
  if (
    existing?.release.version === options.version &&
    (!options.nixStore ||
      (await applicationFiles.realpath(existing.release.executable)) ===
        join(options.application, options.executableRelative))
  )
    return existing.release;
  if (
    [options.executableRelative, options.resourcesRelative].some(
      (path) => isAbsolute(path) || path.split(/[\\/]/).includes(".."),
    )
  )
    throw new Error("Invalid runtime executable path");
  await preflightApplicationUpdate(options);
  const id = randomUUID();
  const root = join(options.directory, "releases", id);
  const selection = join(options.directory, "release.json");
  await mkdir(root, { recursive: true, mode: 0o700 });
  const previous =
    existing?.release.activation === "ready"
      ? existing.id
      : (existing?.previous ?? existing?.id);
  let selectionStarted = false;
  try {
    const runtimeName = options.resourcesRelative.startsWith("Contents/")
      ? "runtime.app"
      : "runtime";
    const application = join(root, runtimeName);
    if (options.nixStore) {
      // The release owns this indirect GC root until pruning removes its directory.
      // A file copy would still refer to the original store libraries and loader.
      await promisify(execFile)("nix-store", [
        "--realise",
        options.application,
        "--add-root",
        application,
      ]);
    } else if (process.platform === "darwin") {
      // Copy the signed app as a single tree. The system copier preserves
      // framework links and metadata and tries APFS clones where supported.
      await promisify(execFile)("/bin/cp", [
        "-cRp",
        options.application,
        application,
      ]);
    } else {
      await cp(options.application, application, {
        recursive: true,
        mode: constants.COPYFILE_FICLONE,
        verbatimSymlinks: true,
      });
    }
    const app = join(application, options.resourcesRelative, "app");
    if (options.builtApp)
      await cp(options.builtApp, app, {
        recursive: true,
        mode: constants.COPYFILE_FICLONE,
        verbatimSymlinks: true,
      });
    for (const path of [
      "desktop/entry.cjs",
      "desktop/main.cjs",
      "desktop/preload.cjs",
      "server/main.mjs",
      "server/live-engine.mjs",
      "server/credential-worker.mjs",
      "server/image-worker.mjs",
      "server/broadcast-worker.mjs",
      "server/media-worker.mjs",
      "live-helper/main.cjs",
      "web/index.html",
      "package.json",
      "media",
      "node_modules/@napi-rs/keyring",
      ...engineFiles(process.platform).map((file) => join("engine", file)),
    ])
      await access(join(app, path));
    if ((await packageVersion(join(app, "package.json"))) !== options.version)
      throw new Error(
        "Candidate package does not match the installed application version",
      );
    const metadata: Omit<ApplicationRelease, "version" | "activation"> = {
      executable: join(runtimeName, options.executableRelative),
      entry: join(
        runtimeName,
        options.resourcesRelative,
        "app",
        "server",
        "live-engine.mjs",
      ),
      webRoot: join(runtimeName, options.resourcesRelative, "app", "web"),
    };
    await access(join(root, metadata.executable));
    await writeApplicationState(join(root, "release.json"), metadata);
    // Recheck backup capacity after staging, while the old owners are still running.
    await requireApplicationCapacity(
      options.directory,
      await installationBackupBytes(dirname(options.directory)),
    );
    if (existing) {
      await activate();
      const studio = dirname(options.directory);
      // A retained first-run bundle can exist before any user databases do.
      if (existsSync(join(studio, "studio.sqlite"))) {
        const backups = join(studio, "backups");
        await mkdir(backups, { recursive: true });
        backupInstallation(
          studio,
          join(backups, `before-update-${randomUUID()}`),
        );
      }
    }
    using lease = installationLease(options.directory, "maintenance");
    void lease;
    assertInstallationStopped(dirname(options.directory));
    if (
      await liveServiceRegistered(options.directory, AbortSignal.timeout(5000))
    )
      throw new Error(
        "Application owners must retire before activating a release",
      );
    selectionStarted = true;
    await writeApplicationState(selection, {
      id,
      activation: "starting",
      ...(previous ? { previous } : {}),
    });
    // Cleanup is after the atomic selection and never removes its predecessor.
    for (const retained of await readdir(join(options.directory, "releases")))
      if (
        /^[a-f0-9-]{36}$/.test(retained) &&
        retained !== id &&
        retained !== previous
      )
        await rm(join(options.directory, "releases", retained), {
          recursive: true,
          force: true,
        });
    return (await selectedRelease(options.directory))!.release;
  } finally {
    // A rename can succeed before its durability acknowledgement fails. Never
    // remove bytes that the selection may already reference after that point.
    if (!selectionStarted) await rm(root, { recursive: true, force: true });
  }
}

/** Only the executable shipped by the Nix package has this immutable layout. */
export function nixDesktopPackage(executable: string) {
  return /^(\/nix\/store\/[a-z0-9]{32}-stream3-[^/]+)\/libexec\/stream3\/stream3$/.exec(
    executable,
  )?.[1];
}

/** Electron layouts differ, but every platform retains the whole distribution. */
export function applicationRuntimeLayout(
  executable: string,
  platform = process.platform,
) {
  if (platform === "darwin") {
    const boundary = executable.lastIndexOf(".app/");
    if (boundary < 0)
      throw new Error("Live requires a complete Electron application bundle");
    return {
      application: executable.slice(0, boundary + 4),
      executableRelative: executable.slice(boundary + 5),
      resourcesRelative: "Contents/Resources",
    };
  }
  const nixPackage = platform === "linux" && nixDesktopPackage(executable);
  if (nixPackage)
    return {
      application: nixPackage,
      executableRelative: "bin/stream3",
      resourcesRelative: "libexec/stream3/resources",
      nixStore: true as const,
    };
  if (platform === "win32" || platform === "linux")
    return {
      application:
        platform === "win32" ? win32.dirname(executable) : dirname(executable),
      executableRelative:
        platform === "win32"
          ? win32.basename(executable)
          : basename(executable),
      resourcesRelative: "resources",
    };
  throw new Error("Unsupported Live platform");
}
