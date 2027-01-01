import { forkLiveConsumer } from "../activation.ts";
import { execFile } from "node:child_process";
import { readlink, stat } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, dirname } from "node:path";
import { count, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import {
  type AutomationInput,
  type AutomationRuntimeFields,
  type CoreProcessWatch,
} from "@stream3/contracts";

import {
  external,
  projectionWriter,
  workflow,
  type DatabaseConnection,
  type Workflow,
} from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { coreProcessWatches as watches } from "./core-processes-schema.ts";
import { stageAutomationInputs } from "./event-intake.ts";

export type CoreProcess = {
  pid: number;
  name: string;
  startedAt: string;
  parentPid: number;
  fullPath: string | null;
};
const maxProcesses = 16384;
export function parseCoreProcesses(
  output: string,
  platform: NodeJS.Platform,
): CoreProcess[] {
  const rows: CoreProcess[] = [];
  if (platform === "win32") {
    const parsed: unknown = JSON.parse(output.trim() || "[]");
    const values = Array.isArray(parsed) ? parsed : [parsed];
    if (values.length > maxProcesses)
      throw new RequestError("Process snapshot exceeds 16384 entries.", 503);
    for (const value of values) {
      if (!value || typeof value !== "object")
        throw new RequestError("Invalid process snapshot.", 503);
      const row = value as Record<string, unknown>;
      if (
        !Number.isSafeInteger(row.ProcessId) ||
        !Number.isSafeInteger(row.ParentProcessId) ||
        (row.ExecutablePath !== null &&
          typeof row.ExecutablePath !== "string") ||
        typeof row.Name !== "string" ||
        (typeof row.CreationDate !== "string" && row.CreationDate !== null)
      )
        throw new RequestError("Invalid process identity.", 503);
      rows.push({
        pid: row.ProcessId as number,
        name: row.Name,
        startedAt: row.CreationDate ?? "",
        parentPid: row.ParentProcessId as number,
        fullPath: row.ExecutablePath as string | null,
      });
    }
  } else {
    const lines = output.split("\n").filter((line) => line.trim());
    if (lines.length > maxProcesses)
      throw new RequestError("Process snapshot exceeds 16384 entries.", 503);
    for (const line of lines) {
      const match =
        /^\s*(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\d+\s+\d\d:\d\d:\d\d\s+\d{4})\s+(.+?)\s*$/.exec(
          line,
        );
      if (!match) throw new RequestError("Invalid process snapshot line.", 503);
      rows.push({
        pid: Number(match[1]),
        startedAt: match[3]!,
        name: basename(match[4]!),
        parentPid: Number(match[2]),
        fullPath: match[4]!.startsWith("/") ? match[4]! : null,
      });
    }
  }
  if (
    rows.some(
      (row) =>
        !Number.isSafeInteger(row.pid) ||
        !Number.isSafeInteger(row.parentPid) ||
        row.pid < 0 ||
        row.parentPid < 0 ||
        (row.fullPath?.length ?? 0) > 2000 ||
        row.name.length > 200 ||
        row.startedAt.length > 100,
    )
  )
    throw new RequestError("Process identity exceeds bounds.", 503);
  return rows;
}
export async function readCoreProcesses(
  signal: AbortSignal,
): Promise<CoreProcess[]> {
  const platform = process.platform;
  if (platform !== "darwin" && platform !== "linux" && platform !== "win32")
    throw new RequestError("Unsupported desktop process watcher.", 503);
  const executable = platform === "win32" ? "powershell.exe" : "ps";
  const args =
    platform === "win32"
      ? [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,@{Name='CreationDate';Expression={if ($_.CreationDate) {$_.CreationDate.ToUniversalTime().ToString('o')} else {$null}}} | ConvertTo-Json -Compress",
        ]
      : ["-axo", "pid=,ppid=,lstart=,comm="];
  const rows = await new Promise<CoreProcess[]>((resolve, reject) =>
    execFile(
      executable,
      args,
      {
        signal,
        timeout: 5000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, LC_ALL: "C" },
      },
      (error, stdout) => {
        if (error) {
          reject(error);
          return;
        }
        try {
          resolve(parseCoreProcesses(stdout, platform));
        } catch (error) {
          reject(error);
        }
      },
    ),
  );
  if (platform !== "linux") return rows;
  // Linux comm is mutable and limited to 15 bytes. Prefer the executable when
  // procfs permits it, retaining comm for kernel threads and restricted PIDs.
  for (let offset = 0; offset < rows.length; offset += 16) {
    signal.throwIfAborted();
    await Promise.all(
      rows.slice(offset, offset + 16).map(async (row) => {
        let path: string;
        try {
          const exe = `/proc/${row.pid}/exe`;
          path = await readlink(exe);
          if (path.endsWith(" (deleted)")) {
            // A real filename can also end in this suffix. Keep it when it
            // still identifies the executable inode.
            const actual = await stat(exe);
            const named = await stat(path).catch(() => undefined);
            if (named?.ino !== actual.ino || named.dev !== actual.dev)
              path = path.slice(0, -" (deleted)".length);
          }
        } catch (error) {
          if (
            ["ENOENT", "EACCES", "EPERM"].includes(
              (error as NodeJS.ErrnoException).code ?? "",
            )
          )
            return;
          throw error;
        }
        const name = basename(path);
        if (name.length <= 200) row.name = name;
        if (path.length <= 2000) row.fullPath = path;
      }),
    );
  }
  return rows;
}
type Observation = {
  configuration: string;
  nextAt: number;
  processes: Map<string, CoreProcess> | null;
  error: string;
  delivery:
    | { type: "idle" }
    | {
        type: "pending";
        events: AutomationInput[];
        processes: Map<string, CoreProcess> | null;
        error: string;
        nextAt: number;
      };
};
/** One scoped process scan serves all due watches. Discovery on activation is opt-in. */
export const makeCoreProcesses = Effect.fn(function* (
  store: { orm: DatabaseConnection["Service"] },
  read: (signal: AbortSignal) => Promise<CoreProcess[]> = readCoreProcesses,
) {
  const observations = new Map<string, Observation>();
  const writer = projectionWriter(store.orm, "Process observations");
  // Share one short-lived desktop scan among all folder queries and due watches.
  const [desktopSnapshot, refresh] = yield* Effect.cachedInvalidateWithTTL(
    external(read),
    "1 second",
  );
  const serialize = (configuration: CoreProcessWatch) =>
    JSON.stringify(configuration);
  const input = (
    configuration: CoreProcessWatch,
    event: string,
    process: CoreProcess,
    error = "",
  ): AutomationInput => ({
    id: randomUUID(),
    type: "event",
    source: "automation",
    event,
    userId: "",
    fields: {
      watch_id: configuration.id,
      process_id: process.pid,
      process_name: process.name,
      started_at: process.startedAt,
      executable: process.name,
      parent_process_id: process.parentPid,
      full_path: process.fullPath,
      path: process.fullPath ? dirname(process.fullPath) : null,
      error,
    },
  });
  const lock = Semaphore.makeUnsafe(1);
  // At most one snapshot delta per watcher (2048 starts + 2048 stops).
  // Advance only after admission, and keep the same IDs across every retry.
  const flush = Effect.gen(function* () {
    for (const [id, observation] of observations) {
      const pending = observation.delivery;
      if (pending.type === "idle") continue;
      yield* writer.transaction(({ project }) =>
        Effect.gen(function* () {
          const current = yield* store.orm
            .select()
            .from(watches)
            .where(eq(watches.id, id))
            .get();
          if (observations.get(id) !== observation) return;
          if (
            !current?.configuration.enabled ||
            serialize(current.configuration) !== observation.configuration
          ) {
            yield* project(() => observations.delete(id));
            return;
          }
          yield* stageAutomationInputs(store.orm, pending.events);
          yield* project(() => {
            observation.processes = pending.processes;
            observation.error = pending.error;
            observation.nextAt = pending.nextAt;
            observation.delivery = { type: "idle" };
          });
        }),
      );
    }
  });
  const tick = lock.withPermits(1)(
    workflow(
      Effect.gen(function* () {
        const rows = yield* store.orm.select().from(watches).limit(33);
        if (rows.length > 32)
          throw new RequestError("Process watcher capacity exceeded.", 503);
        const active = new Set(rows.map((row) => row.id));
        for (const id of observations.keys())
          if (!active.has(id)) observations.delete(id);
        yield* flush;
        const now = Date.now();
        const due = rows.filter(
          (row) =>
            row.configuration.enabled &&
            (!observations.has(row.id) ||
              observations.get(row.id)!.configuration !==
                serialize(row.configuration) ||
              observations.get(row.id)!.nextAt <= now),
        );
        if (!due.length) return;
        for (const row of due) {
          const configuration = serialize(row.configuration);
          if (observations.get(row.id)?.configuration !== configuration)
            observations.set(row.id, {
              configuration,
              nextAt: 0,
              processes: null,
              error: "",
              delivery: { type: "idle" },
            });
        }
        yield* refresh;
        const snapshot = yield* desktopSnapshot.pipe(Effect.result);
        for (const row of due) {
          const key = serialize(row.configuration);
          const old = observations.get(row.id);
          const baseline = old?.configuration === key ? old.processes : null;
          let next: Map<string, CoreProcess> | null = baseline;
          let error = "";
          const events: AutomationInput[] = [];
          if (snapshot._tag === "Failure") {
            error =
              "Process scan failed. Check OS process-list permissions and system tools.";
            if (old?.error !== error)
              events.push(
                input(
                  row.configuration,
                  "process.error",
                  {
                    pid: 0,
                    name: row.configuration.name,
                    startedAt: "",
                    parentPid: 0,
                    fullPath: null,
                  },
                  error,
                ),
              );
          } else {
            const match = (name: string) =>
              !row.configuration.name ||
              (process.platform === "win32"
                ? name.toLowerCase() === row.configuration.name.toLowerCase()
                : name === row.configuration.name);
            const selected = snapshot.success.filter((value) =>
              match(value.name),
            );
            if (selected.length > 2048) {
              error = "Process watcher exceeds 2048 matching processes.";
              if (old?.error !== error)
                events.push(
                  input(
                    row.configuration,
                    "process.error",
                    {
                      pid: 0,
                      parentPid: 0,
                      name: row.configuration.name,
                      startedAt: "",
                      fullPath: null,
                    },
                    error,
                  ),
                );
            } else {
              next = new Map(
                selected.map((value) => [
                  `${value.pid}:${value.startedAt}`,
                  value,
                ]),
              );
              if (baseline || row.configuration.includeRunning) {
                for (const [id, process] of baseline ?? [])
                  if (!next.has(id))
                    events.push(
                      input(row.configuration, "process.stopped", process),
                    );
                for (const [id, process] of next)
                  if (!baseline?.has(id))
                    events.push(
                      input(row.configuration, "process.started", process),
                    );
              }
            }
          }
          if (old && observations.get(row.id) === old)
            old.delivery = {
              type: "pending",
              events,
              processes: next,
              error,
              nextAt: now + row.configuration.intervalSeconds * 1000,
            };
        }
        yield* flush;
      }),
    ),
  );
  yield* Effect.forever(
    tick.pipe(
      Effect.catch((error) =>
        Effect.sync(() => {
          for (const observation of observations.values())
            observation.error = error.message.slice(0, 500);
        }),
      ),
      Effect.andThen(Effect.sleep("1 second")),
    ),
  ).pipe(forkLiveConsumer("Process observations"));
  const status = (id: string): Workflow<AutomationRuntimeFields> =>
    workflow(
      Effect.gen(function* () {
        const row = yield* store.orm
          .select()
          .from(watches)
          .where(eq(watches.id, id))
          .get();
        if (!row)
          throw new RequestError("Process watcher does not exist.", 404);
        const observation = observations.get(id);
        return {
          watch_id: id,
          enabled: row.configuration.enabled,
          process_name: row.configuration.name,
          interval_seconds: row.configuration.intervalSeconds,
          initialized: !!observation?.processes,
          matching_processes: observation?.processes?.size ?? 0,
          error: observation?.error ?? "",
        };
      }),
    );
  const configure = (
    configuration: CoreProcessWatch,
  ): Workflow<AutomationRuntimeFields> =>
    workflow(
      Effect.gen(function* () {
        const normalized = {
          ...configuration,
          id: configuration.id.trim(),
          name: configuration.name.trim(),
        };
        if (!normalized.id || /[\\/]/.test(normalized.name))
          throw new RequestError(
            "Enter a watcher ID and exact executable filename.",
            422,
          );
        yield* writer.transaction(({ project }) =>
          Effect.gen(function* () {
            const prior = yield* store.orm
              .select()
              .from(watches)
              .where(eq(watches.id, normalized.id))
              .get();
            if (
              !prior &&
              ((yield* store.orm.select({ n: count() }).from(watches).get())
                ?.n ?? 0) >= 32
            )
              throw new RequestError(
                "Process watcher capacity reached (32).",
                409,
              );
            yield* store.orm
              .insert(watches)
              .values({ id: normalized.id, configuration: normalized })
              .onConflictDoUpdate({
                target: watches.id,
                set: { configuration: normalized },
              });
            if (
              !prior ||
              serialize(prior.configuration) !== serialize(normalized)
            )
              yield* project(() => observations.delete(normalized.id));
          }),
        );
        return yield* status(normalized.id);
      }),
    );
  const remove = (id: string): Workflow<AutomationRuntimeFields> =>
    workflow(
      writer.transaction(({ project }) =>
        Effect.gen(function* () {
          yield* store.orm.delete(watches).where(eq(watches.id, id));
          yield* project(() => observations.delete(id));
          return { watch_id: id, removed: true };
        }),
      ),
    );
  return { configure, status, remove, tick, snapshot: desktopSnapshot };
});
