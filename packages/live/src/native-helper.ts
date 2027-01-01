import * as Effect from "effect/Effect";
import { forkLiveConsumer } from "./activation.ts";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import * as Schema from "effect/Schema";
import {
  MidiStatusSchema,
  emptyMidiStatus,
  type MidiStatus,
} from "@stream3/contracts";

/** The live scope owns one native helper. Lost playback is failed, never replayed. */
export const superviseLiveHelper = (options: {
  executable: string;
  entry: string;
  directory: string;
  assets?: string;
  connection: { url: string; token: string };
  disconnected: Effect.Effect<void>;
  status?: (state: { connected: boolean; errors: string[] }) => void;
  midi?: (status: MidiStatus) => void;
}) =>
  Effect.gen(function* () {
    yield* Effect.tryPromise(() =>
      mkdir(options.directory, { recursive: true, mode: 0o700 }),
    );
    const attempt = Effect.acquireUseRelease(
      Effect.sync(() => {
        const env: NodeJS.ProcessEnv = {
          ...process.env,
          STREAM3_LIVE_HELPER_DATA_DIR: options.directory,
          STREAM3_LIVE_HELPER_ASSETS: options.assets ?? dirname(options.entry),
        };
        delete env.ELECTRON_RUN_AS_NODE;
        const child = spawn(
          options.executable,
          [options.entry, "--stream3-live-helper"],
          {
            env,
            stdio: ["ignore", "ignore", "pipe", "ipc"],
          },
        );
        let diagnostic = "";
        let ready = false;
        let readinessTimedOut = false;
        let spawnError: string | null = null;
        child.stderr?.on("data", (chunk) => {
          diagnostic = (diagnostic + chunk).slice(-4096);
        });
        let resolveExit!: () => void;
        const exited = new Promise<void>((resolve) => {
          resolveExit = resolve;
        });
        child.once("exit", resolveExit);
        child.once("error", (error) => {
          spawnError = error.message.slice(0, 500);
          resolveExit();
        });
        // A cold Electron launch can overlap graphics and capture startup.
        // Live stays available while the helper starts. Exits and scope
        // cancellation still interrupt this wait immediately.
        const readyTimer = setTimeout(() => {
          readinessTimedOut = true;
          child.kill("SIGKILL");
        }, 60_000);
        child.on("message", (value) => {
          if (value && typeof value === "object" && "midi" in value) {
            try {
              options.midi?.(
                Schema.decodeUnknownSync(MidiStatusSchema)(value.midi),
              );
            } catch {
              /* Reject malformed helper reports. */
            }
          }
          if (
            value &&
            typeof value === "object" &&
            "ready" in value &&
            value.ready === true
          ) {
            ready = true;
            clearTimeout(readyTimer);
            options.status?.({ connected: true, errors: [] });
          }
          if (
            value &&
            typeof value === "object" &&
            "shortcutErrors" in value &&
            Array.isArray(value.shortcutErrors)
          ) {
            options.status?.({
              connected: true,
              errors: value.shortcutErrors
                .filter((error): error is string => typeof error === "string")
                .slice(0, 32)
                .map((error) => error.slice(0, 500)),
            });
          }
        });
        void exited.then(() => clearTimeout(readyTimer));
        child.once("spawn", () => child.send(options.connection, () => {}));
        return {
          child,
          exited,
          diagnostic: () =>
            `pid=${child.pid ?? "unassigned"} code=${child.exitCode ?? "none"} signal=${child.signalCode ?? "none"} ready=${ready} readinessTimeout=${readinessTimedOut}${spawnError ? ` spawnError=${spawnError}` : ""} ${diagnostic}`,
        };
      }),
      ({ exited, diagnostic }) =>
        Effect.promise(() => exited).pipe(
          Effect.andThen(
            Effect.suspend(() =>
              Effect.logWarning(
                `Live native helper exited; restarting. ${diagnostic()}`,
              ),
            ),
          ),
        ),
      ({ child, exited }) =>
        Effect.promise(async () => {
          if (child.exitCode !== null || child.signalCode !== null) return;
          if (child.connected) child.disconnect();
          const timer = setTimeout(() => child.kill("SIGKILL"), 3000);
          try {
            await exited;
          } finally {
            clearTimeout(timer);
          }
        }),
    ).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          options.status?.({ connected: false, errors: [] });
          options.midi?.(emptyMidiStatus);
        }).pipe(Effect.andThen(options.disconnected)),
      ),
    );
    return yield* Effect.forever(
      attempt.pipe(Effect.andThen(Effect.sleep("1 second"))),
    ).pipe(forkLiveConsumer("Live native helper"));
  });
