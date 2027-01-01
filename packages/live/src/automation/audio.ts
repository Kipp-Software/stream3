import { redactDiagnostic } from "../diagnostic-redaction.ts";
import { openRegularFile } from "../regular-file.ts";
import * as Effect from "effect/Effect";
import { serialWorkflow } from "../operations.ts";
import * as Deferred from "effect/Deferred";
import * as Scope from "effect/Scope";
import * as Option from "effect/Option";
import * as Exit from "effect/Exit";
import * as Cause from "effect/Cause";
import * as Fiber from "effect/Fiber";
import { createHash, randomInt } from "node:crypto";
import {
  mkdir,
  readFile,
  writeFile,
  readdir,
  stat,
  opendir,
} from "node:fs/promises";
import { join, basename, extname, isAbsolute } from "node:path";
import { eq } from "drizzle-orm";
import type {
  AutomationAudio,
  AudioJob,
  AudioOutcome,
  ApiInput,
} from "@stream3/contracts";
import { audioAssets, archivedAudioAssets } from "./schema.ts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { workflow, external, type WorkflowError } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { EffectApiHandlers } from "../api-router.ts";

function inspectAudio(bytes: Buffer) {
  if (bytes.length < 12 || bytes.length > 10 * 1024 * 1024)
    throw new RequestError("Choose a sound up to 10 MB");
  const prefix = bytes.subarray(0, 4).toString("latin1");
  if (prefix === "RIFF" && bytes.subarray(8, 12).toString() === "WAVE")
    return "audio/wav";
  if (
    bytes.subarray(4, 8).toString() === "ftyp" &&
    ["M4A ", "M4B ", "isom", "mp42"].includes(bytes.subarray(8, 12).toString())
  )
    return "audio/mp4";
  if (prefix === "OggS") return "audio/ogg";
  if (prefix === "fLaC") return "audio/flac";
  if (
    prefix.startsWith("ID3") ||
    (bytes[0] === 255 && (bytes[1] & 224) === 224)
  )
    return "audio/mpeg";
  throw new RequestError("Use WAV, MP3, M4A, Ogg or FLAC audio");
}

type PlaybackCompletion =
  | { outcome: "completed" | "stopped" }
  | { outcome: "failed" | "uncertain"; error: RequestError };

type PlaybackState =
  | { status: "queued" | "preparing" | "leased" }
  | { status: "finished"; completion: PlaybackCompletion };

type PlaybackRequest = {
  operation: AudioJob["operation"];
  name: string;
  payload?: { data: string; mime: string };
  state: PlaybackState;
  done: Deferred.Deferred<boolean, RequestError>;
};

/** Live execution owns requests and completion; a single connected player owns audio resources. */
export const makeAutomationAudio = Effect.fn(function* (store: {
  orm: EffectSQLiteNodeDatabase;
  directory: string;
  canDelete?: (id: string) => Effect.Effect<boolean, WorkflowError>;
}) {
  const ownerScope = yield* Scope.Scope;
  const pending = new Map<string, PlaybackRequest>();
  const outcomes: AudioOutcome[] = [];
  const previews = new Map<string, Deferred.Deferred<void>>();
  const serializeUpload = serialWorkflow();
  const finish = (job: PlaybackRequest, completion: PlaybackCompletion) => {
    if (job.state.status === "finished") return;
    job.state = { status: "finished", completion };
    Deferred.doneUnsafe(
      job.done,
      "error" in completion
        ? Effect.fail(completion.error)
        : Effect.succeed(completion.outcome === "completed"),
    );
  };
  let wake = Deferred.makeUnsafe<void>();
  let lastSeen = 0;
  let outputs: { readonly id: string; readonly name: string }[] = [];
  let voices: ApiInput<"/api/audio/report-outputs">["voices"];
  let voicesTruncated = false;
  let outputsObservedAt: number | null = null;
  let outputsError: string | null = null;
  let playerGeneration = 0;
  const notify = () => {
    Deferred.doneUnsafe(wake, Effect.void);
    wake = Deferred.makeUnsafe<void>();
  };
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      for (const job of pending.values()) {
        finish(job, {
          outcome: "uncertain",
          error: new RequestError(
            "Audio host stopped; playback outcome is uncertain",
          ),
        });
      }
      pending.clear();
      notify();
    }),
  );
  const readSound = (path: string) =>
    external(async (signal) => {
      if (!isAbsolute(path))
        throw new RequestError("Choose an absolute audio file path.", 422);
      const handle = await openRegularFile(path);
      try {
        const info = await handle.stat();
        if (info.size > 10 * 1024 * 1024)
          throw new RequestError(
            "Choose a regular sound file up to 10 MB.",
            422,
          );
        const bytes = Buffer.alloc(10 * 1024 * 1024 + 1);
        let length = 0;
        while (length < bytes.length) {
          signal.throwIfAborted();
          const chunk = await handle.read(
            bytes,
            length,
            bytes.length - length,
            null,
          );
          if (!chunk.bytesRead) break;
          length += chunk.bytesRead;
        }
        const content = bytes.subarray(0, length);
        return {
          data: content.toString("base64"),
          mime: inspectAudio(content),
        };
      } finally {
        await handle.close();
      }
    });
  const selectSound = (path: string, recursive: boolean) =>
    external(async (signal) => {
      if (!isAbsolute(path))
        throw new RequestError("Choose an absolute audio folder path.", 422);
      const files: string[] = [];
      const folders = [path];
      let seen = 0;
      while (folders.length) {
        const folder = folders.pop()!;
        for await (const entry of await opendir(folder)) {
          signal.throwIfAborted();
          if (++seen > 4096)
            throw new RequestError("Audio folder exceeds 4096 entries.", 422);
          const selected = join(folder, entry.name);
          if (entry.isDirectory() && recursive) folders.push(selected);
          else if (
            entry.isFile() &&
            [".wav", ".mp3", ".m4a", ".ogg", ".flac"].includes(
              extname(entry.name).toLowerCase(),
            )
          )
            files.push(selected);
        }
      }
      if (!files.length)
        throw new RequestError("No supported sounds in this folder.", 404);
      return files[randomInt(files.length)]!;
    });
  const play = (
    authored: Exclude<AutomationAudio, { type: "voices" }>,
    id: string,
    managed?: { bytes: Buffer; replace: boolean },
  ) =>
    workflow(
      Effect.gen(function* () {
        if (
          authored.type === "stop" ||
          authored.type === "stop-all" ||
          authored.type === "speech-stop"
        ) {
          if (authored.type !== "stop-all" && !authored.name.trim())
            throw new RequestError("Enter a playback name to stop.", 422);
          const kind = authored.type === "speech-stop" ? "speech" : "sound";
          for (const [key, job] of pending)
            if (
              job.operation.type === kind &&
              (authored.type === "stop-all" || job.name === authored.name)
            ) {
              finish(job, { outcome: "stopped" });
              pending.delete(key);
            }
          notify();
          return { completed: true };
        }
        if (Date.now() - lastSeen > 6000)
          throw new RequestError("The live audio player is disconnected");
        if (pending.size >= 16)
          throw new RequestError(
            "Audio queue is full. Wait for playback to finish",
            429,
          );
        let operation: AudioJob["operation"];
        let payload: PlaybackRequest["payload"];
        let name = "";
        const wait = !("wait" in authored) || authored.wait !== false;
        if (
          authored.type === "sound-file" ||
          authored.type === "sound-folder"
        ) {
          const path =
            authored.type === "sound-folder"
              ? yield* selectSound(authored.path, authored.recursive)
              : authored.path;
          payload = yield* readSound(path);
          name = authored.useFilename ? basename(path) : authored.name;
          operation = {
            type: "sound",
            assetId: "runtime-file",
            deviceId: authored.deviceId,
            volume: authored.volume,
          };
        } else if (authored.type === "sound" && managed) {
          payload = {
            mime: inspectAudio(managed.bytes),
            data: managed.bytes.toString("base64"),
          };
          operation = {
            type: "sound",
            assetId: "runtime-file",
            deviceId: authored.deviceId,
            volume: authored.volume,
          };
          name = authored.name ?? "";
        } else if (authored.type === "sound") {
          const asset = yield* store.orm
            .select({ id: audioAssets.id, name: audioAssets.name })
            .from(audioAssets)
            .where(eq(audioAssets.id, authored.assetId))
            .get();
          if (!asset) throw new RequestError("Choose an uploaded sound");
          name = authored.name ?? asset.name;
          operation = {
            type: "sound",
            assetId: authored.assetId,
            deviceId: authored.deviceId,
            volume: authored.volume,
          };
        } else {
          if (!authored.text.trim())
            throw new RequestError("Enter text to speak");
          name = authored.name ?? "";
          operation = {
            type: "speech",
            text: authored.text,
            voice: authored.voice,
            rate: authored.rate,
            pitch: authored.pitch,
            volume: authored.volume,
          };
        }
        const job: PlaybackRequest = {
          operation,
          name,
          payload,
          state: { status: "queued" },
          done: Deferred.makeUnsafe<boolean, RequestError>(),
        };
        const reserved = Deferred.makeUnsafe<void, WorkflowError>();
        let admitted = false;
        const playback = workflow(
          Effect.scoped(
            Effect.gen(function* () {
              yield* Effect.acquireRelease(
                Effect.sync(() => {
                  if (pending.has(id))
                    throw new RequestError(
                      "Audio request is already active",
                      409,
                    );
                  if (pending.size >= 16)
                    throw new RequestError(
                      "Audio queue is full. Wait for playback to finish",
                      429,
                    );
                  if (managed?.replace && name) {
                    for (const [key, prior] of pending) {
                      if (
                        prior.operation.type === "sound" &&
                        prior.name === name
                      ) {
                        finish(prior, { outcome: "stopped" });
                        pending.delete(key);
                      }
                    }
                  }
                  pending.set(id, job);
                  admitted = true;
                  Deferred.doneUnsafe(reserved, Effect.void);
                  notify();
                }),
                () =>
                  Effect.sync(() => {
                    if (pending.get(id) === job) pending.delete(id);
                    notify();
                  }),
              );
              const completed = yield* Deferred.await(job.done).pipe(
                Effect.timeout("180 seconds"),
              );
              return { completed };
            }),
          ),
        ).pipe(
          Effect.onExit((exit) =>
            Effect.sync(() => {
              if (!admitted) {
                Deferred.doneUnsafe(
                  reserved,
                  Exit.isFailure(exit)
                    ? Effect.failCause(exit.cause)
                    : Effect.void,
                );
                return;
              }
              const failure = Exit.isFailure(exit)
                ? Cause.findErrorOption(exit.cause)
                : Option.none();
              const error =
                Option.isSome(failure) && failure.value instanceof RequestError
                  ? redactDiagnostic(failure.value.message).slice(0, 500)
                  : null;
              const outcome: AudioOutcome["outcome"] = Exit.isSuccess(exit)
                ? exit.value.completed
                  ? "completed"
                  : "stopped"
                : Cause.hasDies(exit.cause)
                  ? "defect"
                  : Cause.hasInterrupts(exit.cause)
                    ? "interrupted"
                    : job.state.status === "finished"
                      ? job.state.completion.outcome
                      : job.state.status === "leased"
                        ? "uncertain"
                        : "failed";
              outcomes.push({
                id,
                operation: job.operation.type,
                background: !wait,
                finishedAt: Date.now(),
                outcome,
                error:
                  error ??
                  (outcome === "completed" || outcome === "stopped"
                    ? null
                    : "Playback ended without confirmed completion"),
              });
              if (outcomes.length > 128)
                outcomes.splice(0, outcomes.length - 128);
            }),
          ),
        );
        if (wait) return yield* playback;
        const child = yield* Effect.forkIn(playback, ownerScope);
        // A closed owner scope can interrupt a child before its onExit runs.
        // Joining races admission without cancelling the owned playback after admission.
        yield* Effect.raceFirst(
          Deferred.await(reserved),
          Fiber.join(child).pipe(Effect.asVoid),
        );
        return { completed: false };
      }),
    );
  const staleOutputs = () =>
    Date.now() - lastSeen >= 6000 ||
    (outputsObservedAt !== null && Date.now() - outputsObservedAt > 30000);
  const listVoices = (offset = 0) =>
    workflow(
      Effect.sync(() => {
        if (
          !voices ||
          outputsObservedAt === null ||
          outputsError ||
          staleOutputs()
        )
          throw new RequestError(
            "Speech discovery is unavailable. Check the live audio player.",
            503,
          );
        return {
          voices: voices.slice(offset, offset + 20),
          nextOffset: voices.length > offset + 20 ? offset + 20 : null,
          truncated: voicesTruncated,
          observedAt: outputsObservedAt,
        };
      }),
    );
  const handlers = {
    "/api/audio/outcomes": () =>
      Effect.sync(() => ({ outcomes: [...outcomes] })),
    "/api/audio/outputs": () =>
      Effect.sync(() => {
        const stale = staleOutputs();
        return {
          devices: !stale && !outputsError ? outputs : [],
          lastGoodDevices: outputs,
          voices: !stale && !outputsError ? voices : undefined,
          state:
            outputsObservedAt === null && !outputsError
              ? ("unknown" as const)
              : stale
                ? ("stale" as const)
                : outputsError
                  ? ("failed" as const)
                  : ("ready" as const),
          observedAt: outputsObservedAt,
          error: outputsError,
        };
      }),
    "/api/audio/report-outputs": ({
      devices,
      voices: speech,
      voicesTruncated: truncated,
      error,
    }) =>
      Effect.sync(() => {
        outputsError = error ?? null;
        if (!error) {
          outputs = [...devices];
          voices = speech;
          voicesTruncated = truncated ?? false;
          outputsObservedAt = Date.now();
        }
        return { ok: true as const };
      }),
    "/api/audio/list": () =>
      workflow(
        Effect.gen(function* () {
          const assets = yield* store.orm
            .select({
              id: audioAssets.id,
              name: audioAssets.name,
              mime: audioAssets.mime,
              bytes: audioAssets.bytes,
            })
            .from(audioAssets);
          const archived = new Set(
            (yield* store.orm.select().from(archivedAudioAssets)).map(
              (item) => item.id,
            ),
          );
          return {
            assets: assets.filter((asset) => !archived.has(asset.id)),
            archived: assets.filter((asset) => archived.has(asset.id)),
            connected: Date.now() - lastSeen < 6000,
          };
        }),
      ),
    "/api/audio/upload": ({ name, data }) =>
      workflow(
        serializeUpload(
          Effect.gen(function* () {
            if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data))
              throw new RequestError("Invalid audio encoding");
            const bytes = Buffer.from(data, "base64");
            const mime = inspectAudio(bytes);
            const hash = createHash("sha256").update(bytes).digest("hex");
            const id = `sound_${hash}`;
            const existing = yield* store.orm.select().from(audioAssets);
            const previous = existing.find((item) => item.id === id);
            if (previous) {
              yield* store.orm
                .delete(archivedAudioAssets)
                .where(eq(archivedAudioAssets.id, id));
              return previous;
            }
            const physicalBytes = yield* external(async () => {
              const directory = join(store.directory, "assets");
              await mkdir(directory, { recursive: true });
              let total = 0;
              const known = new Map(
                existing.map((asset) => [asset.hash, asset.bytes]),
              );
              for (const entry of await readdir(directory, {
                withFileTypes: true,
              })) {
                if (!entry.isFile()) continue;
                const storedBytes = known.get(entry.name);
                if (storedBytes !== undefined) {
                  total += storedBytes;
                  continue;
                }
                const path = join(directory, entry.name);
                const handle = await openRegularFile(path);
                try {
                  const prefix = Buffer.alloc(12);
                  const { bytesRead } = await handle.read(prefix, 0, 12, 0);
                  try {
                    inspectAudio(prefix.subarray(0, bytesRead));
                  } catch {
                    continue;
                  }
                  total += (await stat(path)).size;
                } finally {
                  await handle.close();
                }
              }
              return total;
            });
            if (
              existing.length >= 256 ||
              Math.max(
                physicalBytes,
                existing.reduce((sum, item) => sum + item.bytes, 0),
              ) +
                bytes.length >
                512 * 1024 * 1024
            )
              throw new RequestError(
                "Sound library is limited to 256 files and 512 MB",
              );
            const asset = {
              id,
              name: name.trim() || "Sound",
              mime,
              bytes: bytes.length,
              hash,
            };
            yield* external(async () => {
              await mkdir(join(store.directory, "assets"), { recursive: true });
              await writeFile(join(store.directory, "assets", hash), bytes, {
                mode: 0o600,
              });
            });
            yield* store.orm.transaction(() =>
              store.orm.insert(audioAssets).values(asset),
            );
            return asset;
          }),
        ),
      ),
    "/api/audio/rename": ({ id, name }) =>
      workflow(
        Effect.gen(function* () {
          const normalized = name.trim();
          if (!normalized) throw new RequestError("Enter a sound name");
          const updated = yield* store.orm
            .update(audioAssets)
            .set({ name: normalized })
            .where(eq(audioAssets.id, id))
            .returning();
          if (!updated.length) throw new RequestError("Sound is missing");
          return { ok: true as const };
        }),
      ),
    "/api/audio/archive": ({ id }) =>
      workflow(
        store.orm.transaction(() =>
          Effect.gen(function* () {
            if (
              [...pending.values()].some(
                (job) =>
                  job.operation.type === "sound" &&
                  job.operation.assetId === id,
              )
            )
              throw new RequestError("Stop this sound before removing it");
            if (!store.canDelete || !(yield* store.canDelete(id)))
              throw new RequestError(
                "This sound is used by saved actions. Remove those references first",
              );
            // Immutable bytes are retained for recovery; SQL owns library visibility.
            const asset = yield* store.orm
              .select({ id: audioAssets.id })
              .from(audioAssets)
              .where(eq(audioAssets.id, id))
              .get();
            if (!asset) throw new RequestError("Sound is missing");
            yield* store.orm
              .insert(archivedAudioAssets)
              .values({ id })
              .onConflictDoNothing();
            return { ok: true as const };
          }),
        ),
      ),
    "/api/audio/restore": ({ id }) =>
      workflow(
        Effect.gen(function* () {
          yield* store.orm
            .delete(archivedAudioAssets)
            .where(eq(archivedAudioAssets.id, id));
          return { ok: true as const };
        }),
      ),
    "/api/audio/preview": ({ id, assetId, deviceId, volume }) =>
      workflow(
        Effect.scoped(
          Effect.gen(function* () {
            const stopped = yield* Effect.acquireRelease(
              Effect.sync(() => {
                if (previews.has(id))
                  throw new RequestError("Preview is already active", 409);
                if (previews.size >= 2)
                  throw new RequestError(
                    "Stop a preview before starting another",
                    429,
                  );
                const stopped = Deferred.makeUnsafe<void>();
                previews.set(id, stopped);
                return stopped;
              }),
              () =>
                Effect.sync(() => {
                  previews.delete(id);
                }),
            );
            return yield* Effect.raceFirst(
              play(
                { type: "sound", assetId, deviceId, volume },
                `preview:${id}`,
              ),
              Deferred.await(stopped).pipe(Effect.as({ completed: true })),
            );
          }),
        ),
      ),
    "/api/audio/stop-preview": ({ id }) =>
      Effect.sync(() => {
        const stopped = previews.get(id);
        if (stopped) Deferred.doneUnsafe(stopped, Effect.void);
        const key = `preview:${id}`;
        const job = pending.get(key);
        if (job) {
          finish(job, { outcome: "completed" });
          pending.delete(key);
          notify();
        }
        return { ok: true as const };
      }),
    "/api/audio/next": () =>
      workflow(
        Effect.gen(function* () {
          const generation = playerGeneration;
          lastSeen = Date.now();
          if (
            ![...pending.values()].some((job) => job.state.status === "queued")
          )
            yield* Deferred.await(wake).pipe(Effect.timeoutOption("2 seconds"));
          for (const [id, job] of pending) {
            if (generation !== playerGeneration) return null;
            if (job.state.status !== "queued") continue;
            // Claim before yielding so concurrent polls cannot load/deliver twice.
            job.state = { status: "preparing" };
            const result = yield* Effect.gen(function* () {
              let payload: AudioJob = { id, operation: job.operation };
              if (job.payload) {
                payload = { ...payload, ...job.payload };
              } else if (job.operation.type === "sound") {
                const asset = yield* store.orm
                  .select()
                  .from(audioAssets)
                  .where(eq(audioAssets.id, job.operation.assetId))
                  .get();
                if (!asset) {
                  finish(job, {
                    outcome: "failed",
                    error: new RequestError("Sound is missing"),
                  });
                  return null;
                }
                const bytes = yield* external((signal) =>
                  readFile(join(store.directory, "assets", asset.hash), {
                    signal,
                  }),
                ).pipe(Effect.option);
                if (Option.isNone(bytes)) {
                  finish(job, {
                    outcome: "failed",
                    error: new RequestError("Sound file is missing"),
                  });
                  return null;
                }
                payload = {
                  ...payload,
                  data: bytes.value.toString("base64"),
                  mime: asset.mime,
                };
              }
              // Cancellation, shutdown or helper loss may have settled this
              // request while its payload was loading. Never deliver it late.
              if (pending.get(id) !== job || job.state.status !== "preparing")
                return null;
              job.state = { status: "leased" };
              return payload;
            }).pipe(
              Effect.ensuring(
                Effect.sync(() => {
                  if (job.state.status === "preparing")
                    finish(job, {
                      outcome: "failed",
                      error: new RequestError(
                        "Audio handoff interrupted before playback",
                      ),
                    });
                }),
              ),
            );
            if (result) return result;
          }
          return null;
        }),
      ),
    "/api/audio/active": ({ id }) =>
      Effect.sync(() => {
        lastSeen = Date.now();
        return { active: pending.has(id) };
      }),
    "/api/audio/complete": ({ id, error }) =>
      Effect.sync(() => {
        const job = pending.get(id);
        if (job?.state.status === "leased")
          finish(
            job,
            error
              ? {
                  outcome: "failed",
                  error: new RequestError(error.slice(0, 500)),
                }
              : { outcome: "completed" },
          );
        return { ok: true as const };
      }),
  } satisfies Partial<EffectApiHandlers<WorkflowError>>;
  const disconnected = Effect.sync(() => {
    lastSeen = 0;
    outputsError = "Audio player disconnected; device discovery is stale";
    playerGeneration++;
    for (const job of pending.values())
      if (job.state.status === "preparing" || job.state.status === "leased") {
        finish(job, {
          outcome: "uncertain",
          error: new RequestError(
            "Audio player exited; playback outcome is uncertain",
          ),
        });
      }
    notify();
  });
  return { play, listVoices, handlers, disconnected };
});
