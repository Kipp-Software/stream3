import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import { writeFile, link, rm, mkdir, copyFile, rename } from "node:fs/promises";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { RequestError } from "@stream3/workflows/errors";

const execute = promisify(execFile);
const label = (directory: string) =>
  `app.stream3.live.${createHash("sha256").update(resolve(directory)).digest("hex").slice(0, 24)}`;
const target = (directory: string) =>
  `gui/${process.getuid!()}/${label(directory)}`;
const xml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
export async function liveServiceRegistered(
  directory: string,
  signal: AbortSignal,
) {
  try {
    // Never return launchctl's output: it includes the service environment.
    await execute("/bin/launchctl", ["print", target(directory)], { signal });
    return true;
  } catch (error) {
    if ((error as { code?: number }).code === 113) return false;
    throw error;
  }
}

/** launchd, rather than Studio, parents live execution. An existing registration
 * is immutable until explicit maintenance; reconnecting never restarts it. */
export async function startLiveService(
  options: {
    directory: string;
    login?: boolean;
    executable: string;
    args: readonly string[];
    environment: Readonly<Record<string, string>>;
  },
  signal: AbortSignal,
) {
  if (process.platform !== "darwin")
    throw new RequestError("This service supervisor requires macOS", 503);
  signal.throwIfAborted();
  const { directory } = options;
  if (!(await liveServiceRegistered(directory, signal))) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const plist = join(directory, "live-agent.plist");
    const temporary = join(directory, `${randomUUID()}.plist`);
    const source = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label(directory)}</string>
<key>ProgramArguments</key><array>${[options.executable, ...options.args].map((arg) => `<string>${xml(arg)}</string>`).join("")}</array>
<key>EnvironmentVariables</key><dict>${Object.entries(options.environment)
      .map(
        ([key, value]) =>
          `<key>${xml(key)}</key><string>${xml(value)}</string>`,
      )
      .join("")}</dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ThrottleInterval</key><integer>5</integer>
<key>ProcessType</key><string>Interactive</string>
</dict></plist>`;
    try {
      await writeFile(temporary, source, { mode: 0o600 });
      try {
        await link(temporary, plist);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    } finally {
      await rm(temporary, { force: true });
    }
    try {
      await execute(
        "/bin/launchctl",
        ["bootstrap", `gui/${process.getuid!()}`, plist],
        { signal },
      );
    } catch (error) {
      // Concurrent launchers may race to register the same immutable service.
      if (!(await liveServiceRegistered(directory, signal))) throw error;
    }
  }
  if (options.login) {
    const agents = join(homedir(), "Library", "LaunchAgents");
    await mkdir(agents, { recursive: true, mode: 0o700 });
    const temporary = join(agents, `${label(directory)}.${randomUUID()}.tmp`);
    try {
      await copyFile(join(directory, "live-agent.plist"), temporary);
      await rename(temporary, join(agents, `${label(directory)}.plist`));
    } finally {
      await rm(temporary, { force: true });
    }
  }
  // No -k: adopting Studio must never terminate an existing show.
  await execute("/bin/launchctl", ["kickstart", target(directory)], { signal });
}

/** Maintenance/test cleanup only. Studio disposal must never call this. */
export async function removeLiveService(
  directory: string,
  signal: AbortSignal,
) {
  if (await liveServiceRegistered(directory, signal))
    await execute("/bin/launchctl", ["bootout", "--wait", target(directory)], {
      signal,
    });
  await rm(join(directory, "live-agent.plist"), { force: true });
  await rm(
    join(homedir(), "Library", "LaunchAgents", `${label(directory)}.plist`),
    { force: true },
  );
}
