import { openRegularFile } from "../regular-file.ts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  isAutomationRuntimeText,
  AutomationRuntimeFieldsSchema,
  type AutomationCoreDesktopOperation,
  type AutomationRuntimeFields,
} from "@stream3/contracts";
import {
  mkdir,
  realpath,
  constants,
  stat,
  lstat,
  open,
  rename,
  unlink,
} from "node:fs/promises";
import { isAbsolute, dirname, basename, join } from "node:path";
import { spawn } from "node:child_process";
import { createSocket } from "node:dgram";
import { createHash, randomInt, randomUUID } from "node:crypto";

import {
  isolatedMock,
  providerFetch,
} from "@stream3/providers/testing-transport";
import { external } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";

const limit = 65536;
const mockProgram = Schema.Struct({
  exitCode: Schema.NullOr(Schema.Int),
  signal: Schema.NullOr(Schema.String),
  stdout: Schema.String,
  stderr: Schema.String,
});

// Only send non-sensitive shape information. Executable paths, arguments,
// remote addresses and packet contents stay out of the Lab and its journal.
async function desktopReply(
  action: "udp" | "program",
  metadata: Record<string, number | boolean>,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<unknown> {
  const reply = await providerFetch(
    "https://mock.api.local/desktop/" + action,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(metadata),
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      redirect: "error",
    },
  );
  if (!reply.ok) {
    await reply.body?.cancel();
    throw new RequestError(
      "The mock " + action + " action returned HTTP " + reply.status,
    );
  }
  return reply.json();
}

const absolute = (path: string) => {
  if (!isAbsolute(path) || path.includes("\0"))
    throw new RequestError("Choose an absolute native file path");
  return path;
};
const missing = (error: unknown) =>
  error instanceof Error &&
  "code" in error &&
  (error.code === "ENOENT" || error.code === "ENOTDIR");
// Simulate a path using a private file in this Studio. Never materialize a
// supplied filename or traverse through an existing file-system link.
async function actionFile(input: string) {
  const path = absolute(input);
  if (!isolatedMock()) return path;
  const root = process.env.STREAM3_DATA_DIR;
  if (
    !root ||
    root !== process.env.STREAM3_DEV_DATA_DIR ||
    (await realpath(root)) !== root
  )
    throw new RequestError("The mock file profile is unavailable");
  const directory = join(root, "mock-files");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if ((await realpath(directory)) !== directory)
    throw new RequestError("The mock file directory cannot be a link");
  const file = join(directory, createHash("sha256").update(path).digest("hex"));
  const existing = await lstat(file).catch((error: unknown) => {
    if (missing(error)) return null;
    throw error;
  });
  if (existing && (!existing.isFile() || existing.nlink !== 1))
    throw new RequestError("Invalid mock file");
  return file;
}
async function lines(path: string, signal: AbortSignal) {
  path = await actionFile(path);
  const file = await openRegularFile(path);
  try {
    const before = await file.stat({ bigint: true });
    const bytes = Buffer.alloc(limit + 1);
    let length = 0;
    while (length < bytes.length) {
      signal.throwIfAborted();
      const read = await file.read(bytes, length, bytes.length - length, null);
      if (!read.bytesRead) break;
      length += read.bytesRead;
    }
    if (length > limit) throw new RequestError("File contents exceed 64 KiB");
    const after = await file.stat({ bigint: true });
    const current = await stat(path, { bigint: true }).catch(
      (error: unknown) => {
        if (missing(error))
          throw new RequestError(
            "File changed during reading; its path disappeared",
            409,
          );
        throw error;
      },
    );
    if (
      before.size !== after.size ||
      before.mtimeNs !== after.mtimeNs ||
      before.ctimeNs !== after.ctimeNs ||
      after.dev !== current.dev ||
      after.ino !== current.ino
    )
      throw new RequestError(
        "File changed during reading; retry after the producer finishes writing",
        409,
      );
    const text = bytes.subarray(0, length).toString("utf8");
    if (!text) return [];
    const result = text.split(/\r\n|\n|\r/);
    if (result.at(-1) === "") result.pop();
    return result;
  } finally {
    await file.close();
  }
}
/** Owned I/O boundary. Interrupted mutations are never automatically retried. */
export function executeCoreDesktopOperation(
  operation: Exclude<
    AutomationCoreDesktopOperation,
    {
      type:
        | "voice-command"
        | "voice-command-state"
        | "websocket-configure"
        | "websocket-send"
        | "websocket-status"
        | "keyboard-press"
        | "watch"
        | "watch-status"
        | "watch-remove"
        | "notification"
        | "prompt"
        | "native-inputs"
        | "process-watch"
        | "process-watch-status"
        | "process-watch-remove";
    }
  >,
) {
  return external(async (signal): Promise<AutomationRuntimeFields> => {
    switch (operation.type) {
      case "file-exists":
      case "folder-exists": {
        try {
          const info = await stat(await actionFile(operation.path));
          return {
            exists:
              operation.type === "file-exists"
                ? info.isFile()
                : info.isDirectory(),
          };
        } catch (error) {
          if (missing(error)) return { exists: false };
          throw error;
        }
      }
      case "file-read":
      case "file-random":
      case "file-line": {
        let contents: string[];
        try {
          contents = await lines(operation.path, signal);
        } catch (error) {
          if (missing(error))
            return operation.type === "file-line"
              ? { fileFound: false, lineCount: 0, line: null }
              : operation.type === "file-random"
                ? { fileFound: false, lineCount: 0, lines: [], indices: [] }
                : { fileFound: false, lineCount: 0, lines: [] };
          throw error;
        }
        const lineCount = contents.length;
        if (operation.type === "file-line")
          return {
            fileFound: true,
            lineCount,
            line: contents[operation.line] ?? null,
          };
        if (operation.type === "file-random") {
          const indices = contents.map((_, index) => index);
          const count = Math.min(operation.count, contents.length);
          for (let i = 0; i < count; i++) {
            const index = randomInt(i, contents.length);
            [contents[i], contents[index]] = [contents[index], contents[i]];
            [indices[i], indices[index]] = [indices[index], indices[i]];
          }
          return {
            fileFound: true,
            lineCount,
            lines: contents.slice(0, count),
            indices: indices.slice(0, count),
          };
        }
        if (contents.length > 100)
          throw new RequestError(
            "Read at most 100 lines into an automation result",
          );
        return { fileFound: true, lineCount, lines: contents };
      }
      case "file-write": {
        if (Buffer.byteLength(operation.text) > limit)
          throw new RequestError("File write exceeds 64 KiB");
        signal.throwIfAborted();
        const path = await actionFile(operation.path);
        if (operation.append) {
          const file = await openRegularFile(
            path,
            constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND,
          );
          try {
            signal.throwIfAborted();
            await file.writeFile(operation.text, { encoding: "utf8", signal });
          } finally {
            await file.close();
          }
        } else {
          const previous = await lstat(path).catch((error: unknown) => {
            if (missing(error)) return null;
            throw error;
          });
          if (previous && !previous.isFile())
            throw new RequestError("Choose a regular file for replacement");
          const staged = join(
            dirname(path),
            `.${basename(path)}.${randomUUID()}.tmp`,
          );
          const file = await open(
            staged,
            "wx",
            previous ? previous.mode & 0o777 : 0o600,
          );
          try {
            await file.writeFile(operation.text, { encoding: "utf8", signal });
            await file.sync();
            await file.close();
            signal.throwIfAborted();
            await rename(staged, path);
          } finally {
            await file.close();
            await unlink(staged).catch((error: unknown) => {
              if (!missing(error)) throw error;
            });
          }
        }
        return { written: true, bytes: Buffer.byteLength(operation.text) };
      }
      case "udp": {
        const payload = Buffer.from(operation.payload);
        if (payload.length > 65507)
          throw new RequestError("UDP payload is too large");
        if (isolatedMock()) {
          const reply = await desktopReply(
            "udp",
            { bytes: payload.length, broadcast: operation.broadcast },
            5000,
            signal,
          );
          if (!Schema.is(Schema.Struct({ sent: Schema.Literal(true) }))(reply))
            throw new RequestError(
              "The Lab did not acknowledge the mock UDP packet",
            );
          return { sent: true, bytes: payload.length };
        }
        const socket = createSocket("udp4");
        const scoped = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
        let abort: (() => void) | undefined;
        try {
          await new Promise<void>((resolve, reject) => {
            abort = () => reject(scoped.reason);
            scoped.addEventListener("abort", abort, { once: true });
            socket.once("error", reject);
            socket.bind(0, () => {
              try {
                scoped.throwIfAborted();
                socket.setBroadcast(operation.broadcast);
              } catch (error) {
                reject(error);
                return;
              }
              socket.send(payload, operation.port, operation.host, (error) =>
                error ? reject(error) : resolve(),
              );
            });
          });
          return { sent: true, bytes: payload.length };
        } finally {
          if (abort) scoped.removeEventListener("abort", abort);
          socket.close();
        }
      }
      case "program": {
        if (operation.directory) absolute(operation.directory);
        if (isolatedMock()) {
          const reply = await desktopReply(
            "program",
            {
              argumentCount: operation.args.length,
              timeoutMs: operation.timeoutMs,
            },
            operation.timeoutMs,
            signal,
          );
          if (
            !Schema.is(mockProgram)(reply) ||
            Buffer.byteLength(reply.stdout) + Buffer.byteLength(reply.stderr) >
              limit
          )
            throw new RequestError(
              "The Lab returned an invalid mock program result",
            );
          return {
            exitCode: reply.exitCode,
            signal: reply.signal,
            stdout: reply.stdout,
            stderr: reply.stderr,
          };
        }
        return await new Promise<AutomationRuntimeFields>((resolve, reject) => {
          const child = spawn(operation.executable, operation.args, {
            cwd: operation.directory || undefined,
            shell: false,
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"],
          });
          let stdout = "",
            stderr = "",
            bytes = 0;
          let failure: unknown;
          let killTimer: ReturnType<typeof setTimeout> | undefined;
          const stop = (error: unknown) => {
            failure ??= error;
            child.kill("SIGTERM");
            killTimer ??= setTimeout(() => child.kill("SIGKILL"), 1000);
          };
          const abort = () => stop(signal.reason);
          signal.addEventListener("abort", abort, { once: true });
          if (signal.aborted) abort();
          const timer = setTimeout(
            () => stop(new RequestError("Program exceeded its timeout")),
            operation.timeoutMs,
          );
          child.stdout.setEncoding("utf8");
          child.stderr.setEncoding("utf8");
          child.stdout.on("data", (data: string) => {
            bytes += Buffer.byteLength(data);
            if (bytes > limit || !isAutomationRuntimeText(stdout + data))
              stop(
                new RequestError(
                  "Program output exceeds 64 KiB or 10,000 characters per stream",
                ),
              );
            else stdout += data;
          });
          child.stderr.on("data", (data: string) => {
            bytes += Buffer.byteLength(data);
            if (bytes > limit || !isAutomationRuntimeText(stderr + data))
              stop(
                new RequestError(
                  "Program output exceeds 64 KiB or 10,000 characters per stream",
                ),
              );
            else stderr += data;
          });
          child.once("error", (error) => {
            failure = error;
          });
          child.once("close", (code, exitSignal) => {
            clearTimeout(timer);
            clearTimeout(killTimer);
            signal.removeEventListener("abort", abort);
            if (failure) reject(failure);
            else
              resolve({ exitCode: code, signal: exitSignal, stdout, stderr });
          });
        });
      }
    }
  }).pipe(
    Effect.flatMap((result) =>
      Schema.is(AutomationRuntimeFieldsSchema)(result)
        ? Effect.succeed(result)
        : Effect.fail(
            new RequestError(
              "Native result exceeds automation value limits (10,000 characters per string and 64 KiB per value)",
            ),
          ),
    ),
  );
}
