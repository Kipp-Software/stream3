import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  writeFile,
  rm,
  symlink,
  link,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import * as launchd from "./live-launchd.ts";

import { existsSync } from "node:fs";

const execute = promisify(execFile);
export type LiveServiceOptions = {
  directory: string;
  login?: boolean;
  executable: string;
  args: readonly string[];
  environment: Readonly<Record<string, string>>;
};
export const liveServiceName = (directory: string) =>
  `app.stream3.live.${createHash("sha256").update(resolve(directory)).digest("hex").slice(0, 24)}`;

// systemd parses these itself, without a shell. Escape specifiers and argument
// quotes; ExecStart disables environment expansion, including literal dollars.
const unitString = (value: string) => {
  if (/[\0\r\n]/.test(value)) throw new Error("Invalid service argument");
  return `"${value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("%", "%%")}"`;
};
export function linuxLiveUnit(options: LiveServiceOptions) {
  return `[Unit]
Description=stream3 Live
PartOf=graphical-session.target
After=graphical-session-pre.target

[Service]
Type=exec
ExecStart=:${[options.executable, ...options.args].map(unitString).join(" ")}
${Object.entries(options.environment)
  .map(([key, value]) => {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key))
      throw new Error("Invalid environment key");
    return `Environment=${unitString(`${key}=${value}`)}`;
  })
  .join("\n")}
Restart=on-failure
RestartSec=5
# A Live crash must not kill the independently owned broadcast executor.
KillMode=process
TimeoutStopSec=30
UMask=0077

[Install]
WantedBy=graphical-session.target
`;
}
/** The helper needs the user manager's current graphical session, not Studio's shell. */
export function assertLinuxDesktopSession(state: string, environment: string) {
  if (state !== "active")
    throw new Error(
      "Live requires an active systemd graphical-session.target. Configure your desktop session before starting stream3.",
    );
  if (!/^(?:DISPLAY|WAYLAND_DISPLAY)=.+$/m.test(environment))
    throw new Error(
      "The systemd user manager has no display environment. Import your desktop session's DISPLAY or WAYLAND_DISPLAY before starting stream3.",
    );
}
const psString = (value: string) => `'${value.replaceAll("'", "''")}'`;
const xml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
export function windowsLiveTask(
  options: LiveServiceOptions,
  sid: string,
  powershell: string,
) {
  // Credentials stay in the private configuration file, not Task Scheduler XML
  // or command lines. A clean idle shutdown returns zero and is not restarted.
  const script = String.raw`
$ErrorActionPreference='Stop'
$c=Get-Content -LiteralPath ${psString(join(options.directory, "live-service.json"))} -Raw -Encoding UTF8 | ConvertFrom-Json
foreach($property in $c.environment.PSObject.Properties) {
  [Environment]::SetEnvironmentVariable($property.Name,[string]$property.Value,'Process')
}
# ProcessStartInfo bypasses PowerShell 5.1 native-argument conversion. Quote
# every argument using Windows argv rules, including empty strings and trailing slashes.
function Quote-Argument([string]$argument) {
  '"' + [regex]::Replace([regex]::Replace($argument, '(\\*)"', '$1$1\"'), '(\\+)$', '$1$1') + '"'
}
# Keep the task process (and its Windows job) alive across Live failures so
# independently running broadcast children are not retired with the task.
while($true) {
  $p=New-Object System.Diagnostics.Process
  $p.StartInfo.FileName=$c.executable
  $p.StartInfo.UseShellExecute=$false
  $p.StartInfo.CreateNoWindow=$true
  $p.StartInfo.Arguments=(@($c.args | ForEach-Object { Quote-Argument $_ }) -join ' ')
  $null=$p.Start()
  $p.WaitForExit()
  $code=$p.ExitCode
  $p.Dispose()
  if($code -eq 0) { exit 0 }
  Start-Sleep -Seconds 5
}
`;

  const arguments_ = `-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${Buffer.from(script, "utf16le").toString("base64")}`;
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<Triggers>${options.login ? `<LogonTrigger><Enabled>true</Enabled><UserId>${xml(sid)}</UserId></LogonTrigger>` : ""}</Triggers>
<Principals><Principal id="User"><UserId>${xml(sid)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><AllowHardTerminate>true</AllowHardTerminate><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure></Settings>
<Actions Context="User"><Exec><Command>${xml(powershell)}</Command><Arguments>${xml(arguments_)}</Arguments></Exec></Actions>
</Task>`;
}
const powershell = () =>
  join(
    process.env.SystemRoot || "C:\\Windows",
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
async function windows(script: string, signal: AbortSignal) {
  return execute(
    powershell(),
    [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(
        `$ErrorActionPreference='Stop'; ${script}`,
        "utf16le",
      ).toString("base64"),
    ],
    { signal, windowsHide: true },
  );
}
const taskFolder =
  "$s=New-Object -ComObject Schedule.Service; $s.Connect(); $f=$s.GetFolder('\\');";
const linuxDirectory = () =>
  join(
    process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
    "systemd",
    "user",
  );
const systemctl = (args: string[], signal: AbortSignal) =>
  execute("systemctl", ["--user", ...args], { signal });

export async function liveServiceRegistered(
  directory: string,
  signal: AbortSignal,
) {
  switch (process.platform) {
    case "darwin":
      return launchd.liveServiceRegistered(directory, signal);
    case "linux": {
      if (
        !existsSync(
          join(linuxDirectory(), `${liveServiceName(directory)}.service`),
        )
      )
        return false;
      const { stdout } = await systemctl(
        [
          "show",
          `${liveServiceName(directory)}.service`,
          "--property=LoadState",
          "--value",
        ],
        signal,
      );
      const state = stdout.trim();
      if (state === "not-found") return false;
      if (state !== "loaded")
        throw new Error("Live user service is not loadable");
      return true;
    }
    case "win32": {
      if (!existsSync(join(directory, "live-service.json"))) return false;
      const { stdout } = await windows(
        `${taskFolder} $found=$false; foreach($t in $f.GetTasks(1)){if($t.Name -eq ${psString(liveServiceName(directory))}){$found=$true}}; if($found){'true'}else{'false'}`,
        signal,
      );
      return stdout.trim() === "true";
    }
    default:
      throw new Error("Unsupported Live platform");
  }
}

async function installConfiguration(path: string, contents: string) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, contents, { mode: 0o600, flag: "wx" });
    await link(temporary, path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
  } finally {
    await rm(temporary, { force: true });
  }
}

/** Existing registration is immutable until explicit idle maintenance. */
export async function startLiveService(
  options: LiveServiceOptions,
  signal: AbortSignal,
) {
  if (process.platform === "darwin")
    return launchd.startLiveService(options, signal);
  const name = liveServiceName(options.directory);
  if (process.platform === "linux") {
    const { stdout: session } = await systemctl(
      ["show", "graphical-session.target", "--property=ActiveState", "--value"],
      signal,
    );
    const { stdout: environment } = await systemctl(
      ["show-environment"],
      signal,
    );
    assertLinuxDesktopSession(session.trim(), environment);
  }
  await mkdir(options.directory, { recursive: true, mode: 0o700 });
  if (!(await liveServiceRegistered(options.directory, signal))) {
    if (process.platform === "linux") {
      // systemd uses the target's basename when resolving login dependencies.
      // Keep it identical to both the registered unit and the .wants link.
      const source = join(options.directory, `${name}.service`);
      await installConfiguration(source, linuxLiveUnit(options));
      await mkdir(linuxDirectory(), { recursive: true, mode: 0o700 });
      await symlink(source, join(linuxDirectory(), `${name}.service`)).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code !== "EEXIST") throw error;
        },
      );
      await systemctl(["daemon-reload"], signal);
    } else if (process.platform === "win32") {
      const { stdout } = await windows(
        "[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value",
        signal,
      );
      const sid = stdout.trim();
      if (!/^S-1-[0-9-]+$/.test(sid))
        throw new Error("Cannot identify the Windows user");
      const config = join(options.directory, "live-service.json");
      // Secure the directory before writing secrets; POSIX mode bits do not
      // establish Windows ACLs. The retained runtime is already user-owned.
      await execute(
        "icacls.exe",
        [
          options.directory,
          "/inheritance:r",
          "/grant:r",
          `*${sid}:(OI)(CI)F`,
          "*S-1-5-18:(OI)(CI)F",
        ],
        { signal, windowsHide: true },
      );
      await installConfiguration(config, JSON.stringify(options));
      const stored = JSON.parse(
        await readFile(config, "utf8"),
      ) as LiveServiceOptions;
      const task = windowsLiveTask(stored, sid, powershell());
      // TASK_CREATE (2), never update a task that another Studio registered.
      await windows(
        `${taskFolder} try {$null=$f.RegisterTask(${psString(name)},${psString(task)},2,${psString(sid)},$null,3,$null)} catch {$original=$_; $found=$false; foreach($t in $f.GetTasks(1)){if($t.Name -eq ${psString(name)}){$found=$true}}; if(!$found){throw $original}}`,
        signal,
      );
    } else throw new Error("Unsupported Live platform");
  }
  if (process.platform === "linux") {
    // Retry enablement after an interrupted installation, even when the unit
    // was already loaded. Enabling does not restart an existing owner.
    if (options.login) await systemctl(["enable", `${name}.service`], signal);
    await systemctl(["start", `${name}.service`], signal);
  } else
    await windows(
      `${taskFolder} $t=$f.GetTask(${psString(name)}); if($t.State -ne 4 -and $t.State -ne 2){$null=$t.Run($null)}`,
      signal,
    );
}

/** Only after authenticated idle shutdown, or for disposable test cleanup. */
export async function removeLiveService(
  directory: string,
  signal: AbortSignal,
) {
  if (process.platform === "darwin")
    return launchd.removeLiveService(directory, signal);
  const name = liveServiceName(directory);
  if (
    process.platform === "linux" &&
    !existsSync(join(directory, `${name}.service`)) &&
    !existsSync(join(linuxDirectory(), `${name}.service`))
  )
    return;
  if (await liveServiceRegistered(directory, signal)) {
    if (process.platform === "linux") {
      // Removing the link can unload an already idle unit before --now
      // attempts its stop. Stop first, while systemd can still resolve it.
      await systemctl(["stop", `${name}.service`], signal);
      await systemctl(["disable", `${name}.service`], signal);
    } else {
      await windows(
        `${taskFolder} $t=$f.GetTask(${psString(name)}); $t.Stop(0); $f.DeleteTask(${psString(name)},0)`,
        signal,
      );
    }
  }
  if (process.platform === "linux") {
    await rm(join(linuxDirectory(), `${name}.service`), { force: true });
    await rm(join(directory, `${name}.service`), { force: true });
    await systemctl(["daemon-reload"], signal);
  } else await rm(join(directory, "live-service.json"), { force: true });
}
