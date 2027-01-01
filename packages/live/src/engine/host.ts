import { RequestError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import { spawn, type ChildProcess } from "node:child_process";
import { constants, lstat, mkdir, open } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { engineLockOwner } from "./ownership.ts";
import { startupDescriptor } from "../startup-descriptor.ts";
import { engineLayout } from "./layout.ts";
import {
  engineProtocol,
  engineOutputProtocol,
  EngineSecretSchema,
} from "./transport.ts";
import {
  EngineEndpointUnavailable,
  engineMayBeListening,
  ObsClient,
} from "../obs/client.ts";

type Endpoint = { address: string; password: string };
export interface EngineHost {
  /** Read-only ownership probe. A positive result still requires an authenticated handshake. */
  running(): Promise<boolean>;
  ensure(signal?: AbortSignal): Promise<Endpoint>;
  retire(): Promise<void>;
}

const Descriptor = Schema.Struct({
  protocol: Schema.Literal(engineProtocol),
  pid: Schema.Int.check(Schema.isBetween({ minimum: 2, maximum: 2147483647 })),
  id: Schema.String.check(
    Schema.isMaxLength(32),
    Schema.isPattern(/^[a-f0-9]{32}$/),
  ),
  password: EngineSecretSchema,
});
const Identity = Schema.Struct({
  version: Schema.Literal(engineOutputProtocol),
  success: Schema.Literal(true),
  processId: Schema.Int,
  instanceId: Schema.NonEmptyString,
  canRetire: Schema.Boolean,
  busy: Schema.Boolean,
  leased: Schema.Boolean,
});
const accepted = Schema.is(
  Schema.Struct({
    version: Schema.Literal(engineOutputProtocol),
    success: Schema.Literal(true),
  }),
);

function executable() {
  const engine = fileURLToPath(
    new URL(
      import.meta.url.endsWith(".ts")
        ? "../../../../.stream3/engine/"
        : "../engine/",
      import.meta.url,
    ),
  );
  return join(engine, engineLayout(process.platform).executable);
}

async function readOptional(path: string) {
  const invalid = () =>
    new RequestError("Invalid production engine ownership files.", 503);
  try {
    const metadata = await lstat(path);
    if (!metadata.isFile() || metadata.size > 4096) throw invalid();
    await using file = await open(
      path,
      constants.O_RDONLY |
        (constants.O_NOFOLLOW ?? 0) |
        (constants.O_NONBLOCK ?? 0),
    );
    const current = await file.stat();
    if (
      !current.isFile() ||
      current.nlink !== 1 ||
      current.ino !== metadata.ino ||
      current.dev !== metadata.dev ||
      (process.platform !== "win32" &&
        (current.uid !== process.geteuid!() || (current.mode & 0o077) !== 0))
    )
      throw invalid();
    const bytes = Buffer.alloc(4097);
    const { bytesRead } = await file.read(bytes);
    if (bytesRead > 4096) throw invalid();
    return bytes.toString("utf8", 0, bytesRead);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
}

async function owner(root: string) {
  const lock = await readOptional(join(root, "engine.lock"));
  if (lock === undefined) return;
  const pid = engineLockOwner(lock);
  if (pid === undefined) return;
  const id = lock.split("\n")[1];
  if (!pid || !id || id.length !== 32 || !/^[0-9a-f]+$/.test(id))
    throw new RequestError("Invalid production engine ownership files.", 503);
  return { pid, id };
}

type Owner = { pid: number; id: string };

async function publishedEndpoint(root: string, { pid, id }: Owner) {
  const text = await readOptional(join(root, "control.json"));
  if (text === undefined) return;
  let descriptor;
  try {
    descriptor = Schema.decodeUnknownSync(Descriptor)(JSON.parse(text));
  } catch {
    throw new RequestError(
      "Invalid production engine control file. Restart stream3 while idle.",
      503,
    );
  }
  if (pid !== descriptor.pid || id !== descriptor.id) return;
  return { address: "engine:" + descriptor.id, password: descriptor.password };
}

async function handshake(
  root: string,
  { pid, id }: Owner,
  endpoint: Endpoint,
  retire: boolean,
  signal: AbortSignal,
): Promise<Endpoint | "unavailable"> {
  const client = new ObsClient();
  signal.throwIfAborted();
  const connect = async () => {
    await client.connect(endpoint.address, endpoint.password);
    const identify = async (expected?: string) => {
      const identity = Schema.decodeUnknownOption(Identity)(
        await client.call("engineIdentity"),
      );
      const current = await owner(root);
      if (
        identity._tag === "None" ||
        identity.value.processId !== pid ||
        (expected !== undefined && expected !== identity.value.instanceId) ||
        current?.pid !== pid ||
        current.id !== id
      )
        throw new RequestError(
          "Could not verify the production engine. Restart stream3 while idle.",
          503,
        );
      return identity.value;
    };
    let state = await identify();
    // OutputStopped can precede the last encoder releasing the video graph.
    // Only wait while every output is idle and the broadcast lease is free.
    // The native owner checks again before accepting one retirement request.
    const deadline = performance.now() + 2_000;
    while (
      retire &&
      !state.canRetire &&
      !state.busy &&
      !state.leased &&
      performance.now() < deadline
    ) {
      await delay(100, undefined, { signal });
      state = await identify(state.instanceId);
    }
    signal.throwIfAborted();
    if (
      retire &&
      (!state.canRetire ||
        state.busy ||
        state.leased ||
        !accepted(await client.call("retireEngine")))
    )
      throw new RequestError(
        "The production engine is busy. Stop recording, replay and streaming before quitting.",
        409,
      );
    return endpoint;
  };
  let abort!: () => void;
  const aborted = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    return await Promise.race([connect(), aborted]);
  } catch (error) {
    signal.throwIfAborted();
    if (!retire && error instanceof EngineEndpointUnavailable)
      return "unavailable";
    if (error instanceof RequestError) throw error;
    throw new RequestError(
      "The production engine did not respond. Retry when it has finished starting.",
      503,
    );
  } finally {
    signal.removeEventListener("abort", abort);
    void client.disconnect().catch(() => {});
  }
}

/** Live can reattach after a process restart, including during a show. Only
 * explicit idle shutdown retires the engine. Never kill a pid from disk. */
export function createEngineHost(directory: string): EngineHost {
  const root = resolve(directory, "engine");
  let launched: ChildProcess | undefined;
  let retirement: Promise<void> | undefined;
  let attempts: number[] = [];

  async function discover(retire: boolean, caller?: AbortSignal) {
    const timeout = AbortSignal.timeout(30_000);
    const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
    try {
      signal.throwIfAborted();
      if (!retire) await mkdir(root, { recursive: true, mode: 0o700 });
      const directory = await lstat(root).catch(
        (error: NodeJS.ErrnoException) => {
          if (retire && error.code === "ENOENT") return;
          throw error;
        },
      );
      if (!directory) return;
      if (
        !directory.isDirectory() ||
        (process.platform !== "win32" &&
          (directory.uid !== process.geteuid!() ||
            (directory.mode & 0o077) !== 0))
      )
        throw new RequestError(
          "The production engine requires a private data directory.",
          503,
        );
      const check = () => {
        signal.throwIfAborted();
        if (!retire && retirement)
          throw new RequestError(
            "The production engine is shutting down.",
            409,
          );
      };
      let child = launched;
      using hint = startupDescriptor(join(root, "control.json"));
      for (;;) {
        const current = await owner(root);
        check();
        if (current) {
          const endpoint = await publishedEndpoint(root, current);
          if (!endpoint) {
            await hint.wait(100, signal);
            continue;
          }
          const result = await handshake(
            root,
            current,
            endpoint,
            retire,
            signal,
          );
          check();
          if (result !== "unavailable") {
            if (retire) {
              // Retirement is acknowledged before the output graph closes.
              while ((await owner(root))?.id === current.id)
                await delay(100, undefined, { signal });
            }
            return result;
          }
          // A recycled PID can outlive its endpoint. Recheck the marker and
          // let the native guard arbitrate one launch. Never clear files here.
          const next = await owner(root);
          check();
          if (next?.id !== current.id || next.pid !== current.pid) continue;
        }
        if (child && !launched) {
          if (retire) return;
          throw new RequestError(
            "The production engine exited during startup. Check the engine log and retry.",
            503,
          );
        }
        if (!launched) {
          if (retire) return;
          // A stored source can repeatedly crash a decoder during startup.
          // Do not run a tight native process loop or interfere with reattachment.
          const now = performance.now();
          attempts = attempts.filter((time) => now - time < 60_000);
          if (attempts.length >= 4)
            throw new RequestError(
              "The production engine stopped repeatedly. Check the engine logs and retry in a minute.",
              503,
            );
          attempts.push(now);
          const file = executable();
          const env = Object.fromEntries(
            Object.entries(process.env).filter(
              ([name]) =>
                !/^(?:STREAM3_|ELECTRON_|OBS_|NODE_OPTIONS$)/i.test(name),
            ),
          );
          const processHandle = spawn(file, [], {
            cwd: dirname(file),
            detached: true,
            windowsHide: true,
            stdio: "ignore",
            env: { ...env, STREAM3_ENGINE_ROOT: root },
          });
          const release = () => {
            if (launched === processHandle) launched = undefined;
          };
          processHandle.once("error", release);
          processHandle.once("exit", release);
          processHandle.unref();
          launched = processHandle;
        }
        child = launched;
        await hint.wait(100, signal);
      }
    } catch (error) {
      caller?.throwIfAborted();
      if (error instanceof RequestError) throw error;
      throw new RequestError(
        timeout.aborted
          ? "The production engine took too long to respond. Check its status before retrying."
          : "Could not open the production engine. Check the installation and data directory.",
        503,
      );
    }
  }
  return {
    async running() {
      if (launched) return true;
      const current = await owner(root);
      if (!current) return false;
      const endpoint = await publishedEndpoint(root, current);
      // An owner may be starting up, before it publishes the control file.
      if (!endpoint || (await engineMayBeListening(endpoint.address)))
        return true;
      const next = await owner(root);
      return !!next && (next.id !== current.id || next.pid !== current.pid);
    },
    async ensure(signal) {
      const result = await discover(false, signal);
      if (!result)
        throw new RequestError("Production engine unavailable.", 503);
      return result;
    },
    retire() {
      return (retirement ??= discover(true).then(
        () => {},
        (error) => {
          retirement = undefined;
          throw error;
        },
      ));
    },
  };
}
