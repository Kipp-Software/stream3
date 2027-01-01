import {
  appendFileSync,
  mkdirSync,
  openSync,
  fstatSync,
  readSync,
  closeSync,
  renameSync,
  rmSync,
  statSync,
  ftruncateSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { inspect } from "node:util";

import { redactDiagnostic } from "./diagnostic-redaction.ts";

export type DiagnosticRecord = {
  at: string;
  processId: number;
  sessionId: string;
  component: string;
  event: string;
  detail: string;
  diagnosticDropped: number;
  writeFailures: number;
};

function boundLogFile(path: string, maxBytes: number) {
  let descriptor: number | undefined;
  try {
    descriptor = openSync(path, "r+");
    const size = fstatSync(descriptor).size;
    if (size <= maxBytes) return;
    const tail = Buffer.alloc(maxBytes);
    const count = readSync(
      descriptor,
      tail,
      0,
      tail.length,
      size - tail.length,
    );
    const boundary = tail.subarray(0, count).indexOf(10);
    // Never retain a credential suffix after discarding its field-name prefix.
    const complete =
      boundary < 0 ? Buffer.alloc(0) : tail.subarray(boundary + 1, count);
    ftruncateSync(descriptor, 0);
    writeSync(descriptor, complete, 0, complete.length, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

/** One process owns each path. Rotation happens before every append, never only at launch.
 * Disk failure suspends writes for 30s, retaining bounded memory evidence and a failure count.
 * Diagnostic overload drops only diagnostic records, never application work. */
export function createProcessDiagnostics(options: {
  path: string;
  component: string;
  maxBytes?: number;
  now?: () => number;
  append?: typeof appendFileSync;
}) {
  const now = options.now ?? Date.now;
  const maxBytes = options.maxBytes ?? 1024 * 1024;
  const sessionId = randomUUID();
  const records: DiagnosticRecord[] = [];
  let bytes = 0,
    retryAt = 0,
    failures = 0,
    dropped = 0;
  let lastWriteError: string | null = null;
  let second = -1,
    count = 0;
  try {
    mkdirSync(dirname(options.path), { recursive: true, mode: 0o700 });
    for (const suffix of ["", ".1", ".2"])
      boundLogFile(options.path + suffix, maxBytes);
    try {
      bytes = statSync(options.path).size;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  } catch (error) {
    failures++;
    lastWriteError = (error as NodeJS.ErrnoException).code ?? "IO_ERROR";
    retryAt = now() + 30000;
  }
  const record = (event: string, detail = "") => {
    const time = now();
    const bucket = Math.floor(time / 1000);
    if (bucket !== second) {
      second = bucket;
      count = 0;
    }
    if (++count > 128) {
      dropped++;
      return;
    }
    const row: DiagnosticRecord = {
      at: new Date(time).toISOString(),
      processId: process.pid,
      sessionId,
      component: options.component,
      event: event.slice(0, 80),
      detail: redactDiagnostic(detail.slice(0, 8192)),
      diagnosticDropped: dropped,
      writeFailures: failures,
    };
    records.push(row);
    if (records.length > 256) records.shift();
    if (time < retryAt) return;
    const line = JSON.stringify(row) + "\n";
    const length = Buffer.byteLength(line);
    try {
      if (lastWriteError)
        for (const suffix of ["", ".1", ".2"])
          boundLogFile(options.path + suffix, maxBytes);
      if (bytes + length > maxBytes) {
        rmSync(options.path + ".2", { force: true });
        try {
          renameSync(options.path + ".1", options.path + ".2");
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
        try {
          renameSync(options.path, options.path + ".1");
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
        bytes = 0;
      }
      mkdirSync(dirname(options.path), { recursive: true, mode: 0o700 });
      (options.append ?? appendFileSync)(options.path, line, { mode: 0o600 });
      bytes += length;
      lastWriteError = null;
    } catch (error) {
      failures++;
      bytes = maxBytes; // An interrupted append may have written a partial record; rotate before retry.
      lastWriteError = (error as NodeJS.ErrnoException).code ?? "IO_ERROR";
      retryAt = time + 30000;
    }
  };
  return {
    record,
    snapshot: () => ({
      sessionId,
      records: [...records],
      dropped,
      failures,
      lastWriteError,
      retryAt,
    }),
  };
}

/** Install only at an OS process entrypoint; borrowed runtimes retain their existing logger. */
export function installProcessDiagnostics(path: string, component: string) {
  const diagnostics = createProcessDiagnostics({ path, component });
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    const original = console[method].bind(console);
    console[method] = (...args: unknown[]) => {
      diagnostics.record(
        method,
        args
          .map((arg) =>
            typeof arg === "string"
              ? arg
              : inspect(arg, {
                  depth: 3,
                  maxArrayLength: 20,
                  maxStringLength: 2000,
                  getters: false,
                }),
          )
          .join(" "),
      );
      original(...args);
    };
  }
  let expected = Date.now() + 5000;
  const lagTimer = setInterval(() => {
    const now = Date.now();
    const lag = Math.max(0, now - expected);
    expected = now + 5000;
    if (lag > 500) diagnostics.record("event-loop-lag", `delayMs=${lag}`);
  }, 5000);
  lagTimer.unref();
  diagnostics.record(
    "boot",
    `node=${process.versions.node} platform=${process.platform} arch=${process.arch}`,
  );
  // Monitor preserves Node's fatal exception/exit behavior; it never swallows the defect.
  process.on("uncaughtExceptionMonitor", (error, origin) =>
    diagnostics.record("fatal", `${origin}: ${error.stack ?? error.message}`),
  );
  process.on("exit", (code) => diagnostics.record("exit", `code=${code}`));
  return diagnostics;
}

export function readDiagnosticTail(path: string) {
  let descriptor: number | undefined;
  try {
    descriptor = openSync(path, "r");
    const stat = fstatSync(descriptor);
    if (!stat.isFile())
      return { status: "omitted", reason: "not a regular file" } as const;
    // Bound the read itself; a competing writer cannot turn a prior stat into an unbounded allocation.
    const bytes = Buffer.alloc(Math.min(stat.size, 65536));
    const read = readSync(
      descriptor,
      bytes,
      0,
      bytes.length,
      Math.max(0, stat.size - bytes.length),
    );
    let complete = bytes.subarray(0, read);
    if (stat.size > bytes.length) {
      const boundary = complete.indexOf(10);
      if (boundary < 0)
        return {
          status: "omitted",
          reason: "no complete record in bounded tail",
        } as const;
      complete = complete.subarray(boundary + 1);
    }
    return {
      status: "available",
      modifiedAt: new Date(stat.mtimeMs).toISOString(),
      text: redactDiagnostic(complete.toString("utf8")),
    } as const;
  } catch (error) {
    return {
      status: "unavailable",
      code: (error as NodeJS.ErrnoException).code ?? "IO_ERROR",
    } as const;
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}
