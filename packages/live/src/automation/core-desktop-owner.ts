import { forkLiveConsumer } from "../activation.ts";
import { openRegularFile } from "../regular-file.ts";
import {
  isAutomationRuntimeText,
  coreDesktopActionCatalog,
  coreInputEvents,
  coreDesktopEvents,
  type AutomationRuntimeFields,
  type AutomationInput,
  type AutomationCoreDesktopOperation,
  type CoreDesktopNativeOperation,
  type CoreDesktopWatch,
} from "@stream3/contracts";

import { makeCoreWebsockets, type SocketCaller } from "./core-websocket.ts";
import { coreVoice } from "./core-voice.ts";

import type { makeCoreProcesses } from "./core-processes.ts";
import * as Effect from "effect/Effect";
import * as Deferred from "effect/Deferred";
import * as Schema from "effect/Schema";
import { executeCoreDesktopOperation } from "./core-desktop.ts";

import type { EffectApiHandlersFor } from "../api-router.ts";
import { eq } from "drizzle-orm";
import { opendir, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  workflow,
  external,
  projectionWriter,
  type DatabaseConnection,
  type Workflow,
} from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  coreDesktopInputs,
  coreDesktopWatches,
} from "./core-desktop-schema.ts";

type Entry = { inode: number; modified: number; size: number };
type Snapshot = {
  entries: Map<string, Entry>;
  offset: number;
  inode: number;
  partial: string;
};
type State = {
  configuration: CoreDesktopWatch;
  snapshot: Snapshot;
  failed: boolean;
  pending: { inputs: AutomationInput[]; next: Snapshot } | null;
};
const initial = (): Snapshot => ({
  entries: new Map(),
  offset: -1,
  inode: 0,
  partial: "",
});
const event = (
  watch: CoreDesktopWatch,
  name: string,
  fields: AutomationInput["fields"],
): AutomationInput => ({
  id: randomUUID(),
  type: "event",
  source: "core",
  event: name,
  userId: "",
  fields: { watcher: watch.id, path: watch.path, ...fields },
});
async function observe(
  watch: CoreDesktopWatch,
  old: Snapshot,
  signal: AbortSignal,
) {
  if (watch.kind === "folder") {
    const children: string[] = [];
    for await (const child of await opendir(watch.path, { bufferSize: 32 })) {
      signal.throwIfAborted();
      if (children.length >= 1024)
        throw new RequestError(
          "Folder watcher exceeds 1,024 immediate children; narrow its folder",
        );
      children.push(child.name);
    }
    const entries = new Map<string, Entry>();
    for (const name of children) {
      signal.throwIfAborted();
      const info = await stat(join(watch.path, name));
      entries.set(name, {
        inode: info.ino,
        modified: info.mtimeMs,
        size: info.size,
      });
    }
    const inputs: AutomationInput[] = [];
    if (old.offset !== -1) {
      const removed = new Map(
        [...old.entries].filter(([name]) => !entries.has(name)),
      );
      for (const [name, current] of entries) {
        const previous = old.entries.get(name);
        if (!previous) {
          const renamed = [...removed].find(
            ([, entry]) => entry.inode !== 0 && entry.inode === current.inode,
          );
          if (renamed) removed.delete(renamed[0]);
          inputs.push(
            event(watch, renamed ? "file-renamed" : "file-created", {
              path: join(watch.path, name),
              previousPath: renamed ? join(watch.path, renamed[0]) : "",
            }),
          );
        } else if (
          previous.modified !== current.modified ||
          previous.size !== current.size ||
          previous.inode !== current.inode
        )
          inputs.push(
            event(watch, "file-changed", {
              path: join(watch.path, name),
              previousPath: "",
            }),
          );
      }
      for (const [name] of removed)
        inputs.push(
          event(watch, "file-deleted", {
            path: join(watch.path, name),
            previousPath: "",
          }),
        );
    }
    if (inputs.length > 256)
      throw new RequestError(
        "Folder watcher exceeds 256 changes in one poll; watcher stopped without partial admission",
      );
    return { inputs, next: { ...old, entries, offset: 0 } };
  }
  const file = await openRegularFile(watch.path);
  try {
    const info = await file.stat();
    if (old.offset === -1)
      return {
        inputs: [],
        next: { ...old, offset: info.size, inode: info.ino },
      };
    const reset = info.ino !== old.inode || info.size < old.offset;
    const offset = reset ? 0 : old.offset;
    const length = info.size - offset;
    if (length > 65536)
      throw new RequestError(
        "File tail exceeds 64 KiB between polls; watcher stopped without skipping content",
      );
    signal.throwIfAborted();
    const buffer = Buffer.alloc(length);
    const read = await file.read(buffer, 0, length, offset);
    // Decode complete UTF-8 characters only; retain a partial character for the next read.
    let complete = read.bytesRead;
    for (let i = Math.max(0, complete - 4); i < complete; i++) {
      const byte = buffer[i];
      const expected =
        byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
      if (byte >= 0xc0 && i + expected > complete) {
        complete = i;
        break;
      }
    }
    const text =
      (reset ? "" : old.partial) +
      buffer.subarray(0, complete).toString("utf8");
    const chunks = text.split("\n");
    const partial = chunks.pop() ?? "";
    if (
      !isAutomationRuntimeText(partial) ||
      chunks.some((line) => !isAutomationRuntimeText(line)) ||
      chunks.length > 256
    )
      throw new RequestError(
        "File tail exceeds line or event bounds; watcher stopped without partial admission",
      );
    return {
      inputs: chunks.map((line) =>
        event(watch, "file-tail", { line: line.replace(/\r$/, "") }),
      ),
      next: { ...old, offset: offset + complete, inode: info.ino, partial },
    };
  } finally {
    await file.close();
  }
}
/** One scoped polling owner shares each persisted watcher. Intake is acknowledged before advancing its observation. */
export const makeCoreDesktop = Effect.fn(function* (options: {
  orm: DatabaseConnection["Service"];
  actionOwner?: (id: string) => string | undefined;
  processWatch?: Pick<
    Effect.Success<ReturnType<typeof makeCoreProcesses>>,
    "configure" | "status" | "remove"
  >;
  emit: (inputs: readonly AutomationInput[]) => Workflow<void>;
}) {
  const sockets = yield* makeCoreWebsockets(options);
  const voice = coreVoice({
    ...options,
    configuration: () =>
      workflow(
        options.orm
          .select()
          .from(coreDesktopInputs)
          .where(eq(coreDesktopInputs.id, "inputs"))
          .get()
          .pipe(Effect.map((row) => row?.json.voice)),
      ),
  });
  const nativeEvents = { ...coreDesktopEvents, ...coreInputEvents };
  const states = new Map<string, State>();
  const writer = projectionWriter(options.orm, "Desktop observations");
  const jobs = new Map<
    string,
    {
      operation: CoreDesktopNativeOperation;
      taken: boolean;
      done: Deferred.Deferred<AutomationRuntimeFields, RequestError>;
    }
  >();
  let seen = 0;
  let wake = Deferred.makeUnsafe<void>();
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      Deferred.doneUnsafe(wake, Effect.void);
      for (const job of jobs.values())
        Deferred.doneUnsafe(
          job.done,
          Effect.fail(
            new RequestError(
              "Native host stopped; operation outcome is uncertain",
            ),
          ),
        );
      jobs.clear();
    }),
  );
  const native = (operation: CoreDesktopNativeOperation) =>
    workflow(
      Effect.scoped(
        Effect.gen(function* () {
          if (Date.now() - seen > 5000)
            throw new RequestError("Native helper is unavailable");
          const id = randomUUID();
          const done = Deferred.makeUnsafe<
            AutomationRuntimeFields,
            RequestError
          >();
          yield* Effect.acquireRelease(
            Effect.sync(() => {
              if (jobs.size >= 16)
                throw new RequestError("Native operation queue is full", 429);
              jobs.set(id, { operation, taken: false, done });
              Deferred.doneUnsafe(wake, Effect.void);
              wake = Deferred.makeUnsafe<void>();
            }),
            () => Effect.sync(() => jobs.delete(id)),
          );
          return yield* Deferred.await(done).pipe(
            Effect.timeout(
              operation.type === "prompt" ? operation.timeoutMs + 2000 : 10000,
            ),
          );
        }),
      ),
    );
  const handlers = {
    "/api/controls/core/voice": ({ id, audio }) => voice.transcribe(id, audio),
    "/api/controls/core/configuration": () =>
      workflow(
        Effect.gen(function* () {
          return (
            (yield* options.orm
              .select()
              .from(coreDesktopInputs)
              .where(eq(coreDesktopInputs.id, "inputs"))
              .get())?.json ?? { clipboard: false, gamepad: false }
          );
        }),
      ),
    "/api/controls/core/next": () =>
      Effect.gen(function* () {
        seen = Date.now();
        // Renew the helper lease inside five seconds, or wake on enqueue.
        // Recheck and claim without yielding even if multiple readers woke.
        if (![...jobs.values()].some((job) => !job.taken))
          yield* Deferred.await(wake).pipe(Effect.timeoutOption("2 seconds"));
        for (const [id, job] of jobs)
          if (!job.taken) {
            job.taken = true;
            return { id, operation: job.operation };
          }
        return null;
      }),
    "/api/controls/core/active": ({ id }) =>
      Effect.sync(() => {
        seen = Date.now();
        return { active: jobs.has(id) };
      }),
    "/api/controls/core/complete": ({ id, error, result }) =>
      Effect.sync(() => {
        const job = jobs.get(id);
        if (job?.taken)
          Deferred.doneUnsafe(
            job.done,
            error
              ? Effect.fail(new RequestError(error))
              : Schema.is(coreDesktopActionCatalog[job.operation.type].output)(
                    result,
                  )
                ? Effect.succeed(result)
                : Effect.fail(
                    new RequestError(
                      "Malformed native operation acknowledgement",
                    ),
                  ),
          );
        return { ok: true as const };
      }),
    "/api/controls/core/events": ({ inputs }) =>
      workflow(
        Effect.gen(function* () {
          for (const input of inputs) {
            const entry =
              nativeEvents[
                `${input.source}:${input.event}` as keyof typeof nativeEvents
              ];
            if (!entry || !Schema.is(entry.payload)(input.fields))
              throw new RequestError("Invalid native event");
          }
          yield* options.emit(inputs);
          return { ok: true as const };
        }),
      ),
  } satisfies EffectApiHandlersFor<"/api/controls/core">;
  const configure = (configuration: CoreDesktopWatch) =>
    workflow(
      writer.transaction(({ project }) =>
        Effect.gen(function* () {
          if (
            !configuration.id.trim() ||
            !isAbsolute(configuration.path) ||
            configuration.path.includes("\0")
          )
            throw new RequestError("Choose a watcher name and absolute path");
          const all = yield* options.orm.select().from(coreDesktopWatches);
          if (
            !all.some((row) => row.id === configuration.id) &&
            all.length >= 32
          )
            throw new RequestError("Use at most 32 native watchers", 429);
          yield* options.orm
            .insert(coreDesktopWatches)
            .values({ id: configuration.id, json: configuration })
            .onConflictDoUpdate({
              target: coreDesktopWatches.id,
              set: { json: configuration },
            });
          yield* project(() => states.delete(configuration.id));
          return { configured: true };
        }),
      ),
    );
  const remove = (id: string) =>
    workflow(
      writer.transaction(({ project }) =>
        Effect.gen(function* () {
          yield* options.orm
            .delete(coreDesktopWatches)
            .where(eq(coreDesktopWatches.id, id));
          yield* project(() => states.delete(id));
          return { removed: true };
        }),
      ),
    );
  const tick = workflow(
    Effect.gen(function* () {
      const rows = yield* options.orm.select().from(coreDesktopWatches);
      for (const [id] of states)
        if (!rows.some((row) => row.id === id && row.json.enabled))
          states.delete(id);
      for (const { id, json: configuration } of rows) {
        if (!configuration.enabled) continue;
        let state = states.get(id);
        if (
          !state ||
          JSON.stringify(state.configuration) !== JSON.stringify(configuration)
        ) {
          state = {
            configuration,
            snapshot: initial(),
            failed: false,
            pending: null,
          };
          states.set(id, state);
        }
        if (state.failed && !state.pending) continue;
        if (!state.pending) {
          const current = state;
          state.pending = yield* external((signal) =>
            observe(configuration, current.snapshot, signal),
          ).pipe(
            Effect.catch((error) =>
              Effect.sync(() => {
                current.failed = true;
                return {
                  inputs: [
                    event(configuration, "watcher-error", {
                      error: error.message.slice(0, 4096),
                    }),
                  ],
                  next: current.snapshot,
                };
              }),
            ),
          );
        }
        // Keep the read outside SQL. Recheck its owner at admission and
        // advance the file position before the committed events wake readers.
        const retained = state;
        const pending = state.pending;
        yield* writer.transaction(({ project }) =>
          Effect.gen(function* () {
            if (states.get(id) !== retained || retained.pending !== pending)
              return;
            const current = yield* options.orm
              .select()
              .from(coreDesktopWatches)
              .where(eq(coreDesktopWatches.id, id))
              .get();
            if (
              !current?.json.enabled ||
              JSON.stringify(current.json) !== JSON.stringify(configuration)
            ) {
              yield* project(() => states.delete(id));
              return;
            }
            yield* options.emit(pending.inputs);
            yield* project(() => {
              retained.snapshot = pending.next;
              retained.pending = null;
            });
          }),
        );
      }
    }),
  );
  yield* Effect.forever(
    tick.pipe(
      Effect.catch((error) =>
        Effect.logWarning(`Native watcher: ${error.message}`),
      ),
      Effect.andThen(Effect.sleep("1 second")),
    ),
  ).pipe(forkLiveConsumer("Desktop observations"));
  const execute = (
    operation: AutomationCoreDesktopOperation,
    caller?: SocketCaller,
  ): Workflow<AutomationRuntimeFields> => {
    if (operation.type === "watch-remove") return remove(operation.id);
    if (operation.type === "watch-status")
      return workflow(
        Effect.gen(function* () {
          const row = yield* options.orm
            .select()
            .from(coreDesktopWatches)
            .where(eq(coreDesktopWatches.id, operation.id))
            .get();
          if (!row) throw new RequestError("File watcher not found", 404);
          const state = states.get(operation.id);
          return {
            id: row.id,
            enabled: row.json.enabled,
            kind: row.json.kind,
            path: row.json.path,
            state: !row.json.enabled
              ? "disabled"
              : state?.failed
                ? "failed"
                : state?.snapshot.offset === -1 || !state
                  ? "initializing"
                  : "ready",
          };
        }),
      );
    if (operation.type === "voice-command")
      return voice.configure(operation.configuration);
    if (operation.type === "voice-command-state")
      return voice.state(operation.id, operation.enabled);
    if (
      operation.type === "websocket-configure" ||
      operation.type === "websocket-send" ||
      operation.type === "websocket-status"
    )
      return sockets.execute(operation, caller);

    if (
      operation.type === "process-watch" ||
      operation.type === "process-watch-status" ||
      operation.type === "process-watch-remove"
    ) {
      if (!options.processWatch)
        return Effect.fail(new RequestError("Process watcher is unavailable"));
      if (operation.type === "process-watch")
        return options.processWatch.configure(operation.configuration);
      if (operation.type === "process-watch-status")
        return options.processWatch.status(operation.id);
      return options.processWatch.remove(operation.id);
    }
    if (operation.type === "native-inputs")
      return workflow(
        options.orm
          .insert(coreDesktopInputs)
          .values({ id: "inputs", json: operation.configuration })
          .onConflictDoUpdate({
            target: coreDesktopInputs.id,
            set: { json: operation.configuration },
          })
          .pipe(Effect.as({ configured: true })),
      );
    if (operation.type === "watch") return configure(operation.configuration);
    if (
      operation.type === "notification" ||
      operation.type === "prompt" ||
      operation.type === "keyboard-press"
    )
      return native(operation);
    return executeCoreDesktopOperation(operation);
  };
  return {
    execute,
    retireSockets: sockets.retire,
    tick,
    handlers,
    configure,
  };
});
