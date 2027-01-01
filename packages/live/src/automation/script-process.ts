import { fork } from "node:child_process";
import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import {
  ScriptResultSchema,
  scriptLimits,
  type ScriptArtifact,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  ScriptWorkerMessageSchema,
  assertScriptMessageSize,
  type ScriptExecutor,
  type ScriptWorkerStart,
  type ScriptWorkerReply,
  type ScriptWorkerMessage,
} from "./script-protocol.ts";
let active = 0;
function session(
  artifact: ScriptArtifact,
  context: ScriptWorkerStart["context"],
  signal: AbortSignal,
) {
  if (active >= scriptLimits.processes)
    throw new RequestError("Script capacity reached (4 processes)", 503);
  if (
    createHash("sha256").update(artifact.code).digest("hex") !== artifact.digest
  )
    throw new RequestError("Pinned script digest mismatch", 409);
  const entry = new URL(
    import.meta.url.endsWith(".ts")
      ? "./script-worker.ts"
      : "./script-worker.mjs",
    import.meta.url,
  );
  const start = {
    type: "start",
    code: artifact.code,
    context,
  } satisfies ScriptWorkerStart;
  assertScriptMessageSize(start);
  const child = fork(entry, [], {
    // Node 26 loads the worker's .ts modules directly in development.
    execArgv: ["--max-old-space-size=96"],
    env: { ELECTRON_RUN_AS_NODE: "1" },
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  active++;
  type Message = ScriptWorkerMessage;
  const messages: Message[] = [];
  let waiting:
    | { resolve: (message: Message) => void; reject: (error: Error) => void }
    | undefined;
  let failure: Error | undefined;
  let finished = false;
  const stop = (error: Error) => {
    failure ??= error;
    waiting?.reject(failure);
    waiting = undefined;
    child.kill("SIGKILL");
  };
  const aborted = () =>
    stop(
      signal.reason instanceof Error
        ? signal.reason
        : new Error("Script cancelled"),
    );
  signal.addEventListener("abort", aborted, { once: true });
  const timer = setTimeout(
    () => stop(new Error("Script exceeded 10 second deadline")),
    scriptLimits.wallMs,
  );
  const closed = new Promise<void>((resolve) =>
    child.once("close", () => {
      active--;
      clearTimeout(timer);
      signal.removeEventListener("abort", aborted);
      if (!finished)
        stop(
          new Error("Script process stopped; inspect calls before retrying"),
        );
      resolve();
    }),
  );
  child.on("error", (error) => stop(error));
  child.on("message", (raw) => {
    try {
      assertScriptMessageSize(raw);
      const message = Schema.decodeUnknownSync(ScriptWorkerMessageSchema)(raw);
      if (message.type === "done" || message.type === "error") finished = true;
      if (waiting) {
        const receiver = waiting;
        waiting = undefined;
        receiver.resolve(message);
      } else if (messages.length < 2) messages.push(message);
      else throw new Error("Script sent concurrent broker calls");
    } catch (error) {
      stop(
        error instanceof Error ? error : new Error("Invalid script message"),
      );
    }
  });
  const parentExit = () => child.kill("SIGKILL");
  process.once("exit", parentExit);
  child.send(start);
  if (signal.aborted) aborted();
  return {
    next: () =>
      failure
        ? Promise.reject(failure)
        : messages.length
          ? Promise.resolve(messages.shift()!)
          : new Promise<Message>((resolve, reject) => {
              waiting = { resolve, reject };
            }),
    reply: (sequence: number, value: unknown) => {
      const json = JSON.stringify(value);
      const reply = {
        type: "reply",
        sequence,
        json,
      } satisfies ScriptWorkerReply;
      assertScriptMessageSize(reply);
      if (!failure && child.connected) child.send(reply);
    },
    close: async () => {
      finished = true;
      clearTimeout(timer);
      child.kill("SIGKILL");
      process.removeListener("exit", parentExit);
      await closed;
    },
  };
}
/** Callbacks only enqueue bounded messages; broker effects run on the calling Effect fiber. */
export const executeScript: ScriptExecutor = (
  artifact,
  context,
  signal,
  broker,
) =>
  workflow(
    Effect.acquireUseRelease(
      Effect.sync(() => session(artifact, context, signal)),
      (worker) =>
        Effect.gen(function* () {
          let sequence = 0;
          for (;;) {
            const message = yield* Effect.tryPromise({
              try: () => worker.next(),
              catch: (error) =>
                new RequestError(
                  error instanceof Error
                    ? error.message
                    : "Script process failed",
                  422,
                ),
            });
            if (message.type === "error")
              throw new RequestError(message.message, 422);
            if (message.type === "done")
              return Schema.decodeUnknownSync(ScriptResultSchema)(
                JSON.parse(message.json),
              );
            if (
              message.sequence !== ++sequence ||
              sequence > scriptLimits.calls
            )
              throw new RequestError("Invalid script call sequence", 409);
            const result = yield* broker(
              JSON.parse(message.json),
              sequence,
            ).pipe(
              Effect.match({
                onSuccess: (result) => ({ result }),
                onFailure: (error) => ({ error: error.message }),
              }),
            );
            worker.reply(sequence, result);
          }
        }),
      (worker) => Effect.promise(() => worker.close()),
    ),
  );
