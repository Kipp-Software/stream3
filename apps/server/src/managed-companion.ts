import { spawn, type ChildProcessByStdio } from "node:child_process";
import type { Writable, Readable } from "node:stream";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as Effect from "effect/Effect";
import {
  managedCompanionRetries,
  nativeCompanionLimit,
  type ApiInput,
  type ApiOutput,
  type CompiledCommunityApp,
  type ManagedCompanion,
  type ManagedCompanionStatus,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import { external, superviseConsumer, type Workflow } from "@stream3/workflows";

type Pair = ApiOutput<"/api/community-apps/pair">;
type Command = ApiInput<"/api/community-apps/helper">["command"];
type Child = ChildProcessByStdio<Writable, Readable, null>;
type Session = {
  id: string;
  descriptor: ManagedCompanion;
  grant: Pair["grant"];
  launch: string;
  directory: string;
  file: string;
  status: ManagedCompanionStatus;
  child?: Child;
  stopped?: Promise<void>;
  startingAt: number;
  retryAt: number;
};
const fingerprint = (bytes: string | Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const platform = process.platform + "-" + process.arch;
const supported = (managed: ManagedCompanion) =>
  managed.runtime === "node" || managed.platform === platform;
const empty = (
  state: ManagedCompanionStatus["state"],
): ManagedCompanionStatus => ({
  state,
  crashes: [],
  restarts: 0,
  grantId: null,
  lastContact: null,
  uncertain: null,
});

export function assertManagedSource(app: CompiledCommunityApp) {
  const helper = app.manifest.companion?.managed;
  if (
    helper?.runtime === "node" &&
    (!app.managedSource || fingerprint(app.managedSource) !== helper.sha256)
  )
    throw new RequestError(
      "Managed companion SHA-256 does not match the reviewed JavaScript.",
      422,
    );
}

function approvedBytes(
  app: CompiledCommunityApp,
  command: Extract<Command, { type: "start" }>,
) {
  const managed = app.manifest.companion?.managed;
  if (
    !managed ||
    !supported(managed) ||
    managed.sha256 !== command.sha256 ||
    !command.approveOperatingSystemAccess
  )
    throw new RequestError(
      "Review the current helper and its operating system access on this computer.",
      409,
    );
  if (managed.runtime === "node") {
    assertManagedSource(app);
    if (command.nativeFile)
      throw new RequestError(
        "The JavaScript helper is already in this package.",
        409,
      );
    return Buffer.from(app.managedSource!);
  }
  const bytes = Buffer.from(command.nativeFile ?? "", "base64");
  if (
    !bytes.length ||
    bytes.length > nativeCompanionLimit ||
    bytes.toString("base64") !== command.nativeFile ||
    fingerprint(bytes) !== managed.sha256
  )
    throw new RequestError(
      "Choose the declared native executable. Its SHA-256 must match the publisher's digest.",
      422,
    );
  return bytes;
}

// No general log channel. Only recognize bounded delivery IDs on the private pipe.
// Authenticated heartbeat and delivery counts come from Live, never from stdout.
function protocol(session: Session, child: Child) {
  let fragment = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("error", () => {});
  child.stdin.on("error", () => {});
  child.stdout.on("data", (chunk: string) => {
    if (session.child !== child) return;
    fragment += chunk;
    if (fragment.length > 8192) {
      fragment = "";
      return;
    }
    const parts = fragment.split("\n");
    fragment = parts.pop()!;
    for (const line of parts) {
      try {
        const { type, id } = JSON.parse(line);
        if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/u.test(id))
          continue;
        if (type === "uncertain")
          session.status = { ...session.status, uncertain: id };
        if (type === "cleared" && session.status.uncertain === id)
          session.status = { ...session.status, uncertain: null };
      } catch {
        /* Ignore arbitrary program output. */
      }
    }
  });
}

async function stopChild(session: Session) {
  const child = session.child;
  if (child) {
    session.child = undefined;
    child.stdin.end();
    const term = setTimeout(() => child.kill("SIGTERM"), 350);
    const kill = setTimeout(() => child.kill("SIGKILL"), 1500);
    try {
      await session.stopped;
    } finally {
      clearTimeout(term);
      clearTimeout(kill);
    }
  } else await session.stopped;
}

async function launch(session: Session, isCurrent: () => boolean) {
  const node = session.descriptor.runtime === "node";
  if (fingerprint(await readFile(session.file)) !== session.descriptor.sha256)
    throw new RequestError(
      "Managed executable changed. Stop and review it again.",
      409,
    );
  if (!isCurrent() || session.grant.expiresAt <= Date.now())
    throw new RequestError("Pairing ended before launch.", 409);
  const child = spawn(
    node ? process.execPath : session.file,
    node ? [session.file] : [],
    {
      cwd: session.directory,
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
      shell: false,
      env: {
        ...(process.platform === "win32"
          ? { SystemRoot: process.env.SystemRoot }
          : {}),
        ...(node && process.versions.electron
          ? { ELECTRON_RUN_AS_NODE: "1" }
          : {}),
      },
    },
  );
  session.child = child;
  session.startingAt = Date.now();
  session.status = { ...session.status, state: "starting" };
  session.stopped = new Promise<void>((resolve) => {
    const onExit = () => {
      resolve();
      if (session.child !== child) return;
      session.child = undefined;
      const now = Date.now();
      session.retryAt = now + 1000 * 2 ** session.status.restarts;
      session.status = {
        ...session.status,
        crashes: [...session.status.crashes, now].slice(-8),
        state:
          session.status.restarts < managedCompanionRetries
            ? "restarting"
            : "failed",
      };
    };
    child.once("exit", onExit);
    child.once("error", onExit);
  });
  protocol(session, child);
  child.stdin.write(session.launch);
}

/** A single scoped observer rechecks the Live grant for each active process.
 * It retains credentials only in memory. Reopening Studio requires fresh consent. */
export const makeManagedCompanions = Effect.fn(function* (
  directory: string,
  grants: () => Workflow<ApiOutput<"/api/developer/grants">>,
  revoke: (id: string) => Workflow<unknown>,
  probe: (id: string) => Workflow<unknown>,
) {
  const sessions = new Map<string, Session>();
  const stopping = new Map<string, Promise<void>>();
  const root = (id: string) => join(directory, "companions", fingerprint(id));
  const stop = (id: string) => {
    const pending = stopping.get(id);
    if (pending) return pending;
    const session = sessions.get(id);
    if (!session) return Promise.resolve();
    sessions.delete(id);
    const cleanup = stopChild(session)
      .then(() =>
        rm(join(root(id), "runtime"), { recursive: true, force: true }),
      )
      .finally(() => stopping.delete(id));
    stopping.set(id, cleanup);
    return cleanup;
  };
  const current = (session: Session) => sessions.get(session.id) === session;
  const restart = (session: Session) =>
    Effect.gen(function* () {
      // Force the next authenticated request to refresh lastSeenAt even if the
      // previous process contacted Live within its five-second write window.
      yield* probe(session.grant.id);
      yield* external(() => launch(session, () => current(session)));
    }).pipe(
      Effect.onError(() =>
        Effect.sync(() => {
          session.status = { ...session.status, state: "failed" };
        }),
      ),
    );
  const tick = Effect.gen(function* () {
    if (!sessions.size) return;
    const active = [...sessions.values()];
    const result = yield* grants().pipe(
      Effect.timeout(3000),
      Effect.catch(() => Effect.succeed(null)),
    );
    for (const session of active) {
      if (!current(session)) continue;
      const grant = result?.grants.find((item) => item.id === session.grant.id);
      const contact =
        grant?.companionStatus?.lastSeenAt ?? session.status.lastContact;
      if ((result && !grant) || session.grant.expiresAt <= Date.now()) {
        yield* external(() => stop(session.id));
        continue;
      }
      if (session.child) {
        const fresh = contact !== null && contact >= session.startingAt;
        session.status = {
          ...session.status,
          lastContact: contact ?? session.status.lastContact,
          state: fresh ? "healthy" : "starting",
        };
        if (Date.now() - Math.max(session.startingAt, contact ?? 0) > 20000) {
          session.status = { ...session.status, state: "unresponsive" };
          yield* external(() => stopChild(session));
        }
      } else if (
        session.status.state === "restarting" &&
        Date.now() >= session.retryAt &&
        grant
      ) {
        session.status = {
          ...session.status,
          state: "starting",
          restarts: session.status.restarts + 1,
        };
        yield* restart(session).pipe(Effect.ignore);
      }
    }
  });
  yield* Effect.addFinalizer(() =>
    Effect.forEach(
      [...sessions.values()],
      (session) =>
        Effect.gen(function* () {
          yield* external(() => stop(session.id)).pipe(Effect.ignore);
          yield* revoke(session.grant.id).pipe(
            Effect.timeout(3000),
            Effect.ignore,
          );
        }),
      { concurrency: 4, discard: true },
    ),
  );
  yield* Effect.forkScoped(
    Effect.forever(Effect.sleep(1000).pipe(Effect.andThen(tick))).pipe(
      superviseConsumer("Managed companion status"),
    ),
  );
  const status = (id: string, managed: ManagedCompanion) =>
    sessions.get(id)?.status ??
    empty(supported(managed) ? "stopped" : "unsupported");
  const start = Effect.fn(function* (
    id: string,
    app: CompiledCommunityApp,
    command: Extract<Command, { type: "start" }>,
    pair: () => Workflow<Pair>,
    url: string,
  ) {
    if (sessions.has(id) || stopping.has(id))
      throw new RequestError("Stop this helper before starting again.", 409);
    const bytes = approvedBytes(app, command);
    const descriptor = app.manifest.companion!.managed!;
    const data = join(root(id), "data");
    const runtime = join(root(id), "runtime");
    const staged = yield* external(async () => {
      await mkdir(data, { recursive: true, mode: 0o700 });
      await rm(runtime, { recursive: true, force: true });
      await mkdir(runtime, { mode: 0o700 });
      const path = join(
        await mkdtemp(join(runtime, "artifact-")),
        descriptor.runtime === "node" ? "worker.mjs" : descriptor.entry,
      );
      await writeFile(path, bytes, { mode: 0o700, flag: "wx" });
      return path;
    });
    return yield* Effect.gen(function* () {
      const { grant, token } = yield* pair();
      const session: Session = {
        id,
        descriptor,
        grant,
        launch:
          JSON.stringify({
            version: 1,
            url,
            token,
            transport: grant.transport,
          }) + "\n",
        directory: data,
        file: staged,
        startingAt: 0,
        retryAt: 0,
        status: { ...empty("starting"), grantId: grant.id },
      };
      sessions.set(id, session);
      yield* external(() => launch(session, () => current(session))).pipe(
        Effect.onError(() =>
          Effect.gen(function* () {
            yield* external(() => stop(id)).pipe(Effect.ignore);
            yield* revoke(grant.id).pipe(Effect.ignore);
          }),
        ),
      );
      return session.status;
    }).pipe(
      Effect.onError(() =>
        external(() => rm(runtime, { recursive: true, force: true })).pipe(
          Effect.ignore,
        ),
      ),
    );
  });
  return {
    start,
    status,
    stop: (id: string) => external(() => stop(id)),
    stopGrant: (grantId: string) =>
      external(async () => {
        for (const session of sessions.values())
          if (session.grant.id === grantId) await stop(session.id);
      }),
    purge: (id: string) =>
      external(() => rm(root(id), { recursive: true, force: true })),
    change: Effect.fn(function* (
      id: string,
      command: Extract<Command, { type: "restart" | "resolve" }>,
    ) {
      const session = sessions.get(id);
      if (!session)
        throw new RequestError(
          "Review and start the current helper first.",
          409,
        );
      if (command.type === "resolve") {
        if (!session.child || session.status.uncertain !== command.id)
          throw new RequestError(
            "Refresh and review the pending effect again.",
            409,
          );
        session.child.stdin.write(JSON.stringify(command) + "\n");
      } else {
        if (
          command.sha256 !== session.descriptor.sha256 ||
          session.status.state === "starting" ||
          session.status.state === "restarting"
        )
          throw new RequestError("Wait for this launch to finish.", 409);
        session.status = { ...session.status, state: "starting", restarts: 0 };
        yield* external(() => stopChild(session));
        yield* restart(session);
      }
      return session.status;
    }),
  };
});
