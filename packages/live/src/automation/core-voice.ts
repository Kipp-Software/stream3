import * as Effect from "effect/Effect";
import { redactDiagnostic } from "../diagnostic-redaction.ts";
import { eq } from "drizzle-orm";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { mkdtemp, writeFile, rm, stat } from "node:fs/promises";
import { join, isAbsolute } from "node:path";
import { tmpdir } from "node:os";
import { external, workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  isAutomationRuntimeText,
  type AutomationInput,
  type CoreVoiceCommand,
  type CoreVoiceConfiguration,
} from "@stream3/contracts";

import { executeCoreDesktopOperation } from "./core-desktop.ts";
export const coreVoiceCommands = sqliteTable("core_voice_commands", {
  id: text().primaryKey(),
  json: text({ mode: "json" }).$type<CoreVoiceCommand>().notNull(),
});
export function coreVoice(options: {
  orm: EffectSQLiteNodeDatabase;
  configuration: () => Workflow<CoreVoiceConfiguration | undefined>;
  emit: (inputs: readonly AutomationInput[]) => Workflow<void>;
}) {
  let busy = false;
  const configure = (configuration: CoreVoiceCommand) =>
    workflow(
      options.orm.transaction(() =>
        Effect.gen(function* () {
          if (!configuration.id.trim() || !configuration.phrase.trim())
            throw new RequestError("Enter a command name and phrase");
          const existing = yield* options.orm.select().from(coreVoiceCommands);
          if (
            existing.length >= 64 &&
            !existing.some((row) => row.id === configuration.id)
          )
            throw new RequestError("Use at most 64 voice commands", 429);
          yield* options.orm
            .insert(coreVoiceCommands)
            .values({ id: configuration.id, json: configuration })
            .onConflictDoUpdate({
              target: coreVoiceCommands.id,
              set: { json: configuration },
            });
          return { configured: true };
        }),
      ),
    );
  const state = (id: string, enabled: boolean) =>
    workflow(
      options.orm.transaction(() =>
        Effect.gen(function* () {
          const row = yield* options.orm
            .select()
            .from(coreVoiceCommands)
            .where(eq(coreVoiceCommands.id, id))
            .get();
          if (!row) throw new RequestError("Voice command not found", 404);
          yield* options.orm
            .update(coreVoiceCommands)
            .set({ json: { ...row.json, enabled } })
            .where(eq(coreVoiceCommands.id, id));
          return { configured: true };
        }),
      ),
    );
  const transcribe = (id: string, encoded: string) =>
    workflow(
      Effect.scoped(
        Effect.gen(function* () {
          yield* Effect.acquireRelease(
            Effect.sync(() => {
              if (busy)
                throw new RequestError("Speech recognizer is busy", 429);
              busy = true;
            }),
            () =>
              Effect.sync(() => {
                busy = false;
              }),
          );
          const configuration = yield* options.configuration();
          if (!configuration?.enabled)
            throw new RequestError(
              "Enable local voice recognition before capture",
            );
          if (
            !isAbsolute(configuration.executable) ||
            !isAbsolute(configuration.model)
          )
            throw new RequestError(
              "Select absolute whisper-cli and model paths",
            );
          const samples = Buffer.from(encoded, "base64");
          if (samples.length !== 160000)
            throw new RequestError(
              "Expected five seconds of 16 kHz mono PCM16 audio",
            );
          yield* external(async () => {
            if (!(await stat(configuration.model)).isFile())
              throw new RequestError("Choose a whisper.cpp GGML model file");
          });
          const directory = yield* Effect.acquireRelease(
            external(() => mkdtemp(join(tmpdir(), "stream3-voice-"))),
            (directory) =>
              external(() =>
                rm(directory, { recursive: true, force: true }),
              ).pipe(
                Effect.catch((error) =>
                  Effect.logWarning(`Voice cleanup failed: ${error.message}`),
                ),
              ),
          );
          const path = join(directory, "capture.wav");
          const header = Buffer.alloc(44);
          header.write("RIFF");
          header.writeUInt32LE(samples.length + 36, 4);
          header.write("WAVEfmt ", 8);
          header.writeUInt32LE(16, 16);
          header.writeUInt16LE(1, 20);
          header.writeUInt16LE(1, 22);
          header.writeUInt32LE(16000, 24);
          header.writeUInt32LE(32000, 28);
          header.writeUInt16LE(2, 32);
          header.writeUInt16LE(16, 34);
          header.write("data", 36);
          header.writeUInt32LE(samples.length, 40);
          yield* external((signal) =>
            writeFile(path, Buffer.concat([header, samples]), { signal }),
          );
          const result = yield* executeCoreDesktopOperation({
            type: "program",
            executable: configuration.executable,
            args: [
              "-m",
              configuration.model,
              "-f",
              path,
              "-l",
              configuration.language || "auto",
              "-np",
              "-nt",
              "-t",
              "2",
            ],
            directory,
            timeoutMs: 60000,
          });
          if (result.exitCode !== 0)
            throw new RequestError(
              `whisper-cli failed (exit=${typeof result.exitCode === "number" ? result.exitCode : "unknown"}, signal=${typeof result.signal === "string" ? result.signal : "null"}): ${
                redactDiagnostic(
                  typeof result.stderr === "string" ? result.stderr : "",
                )
                  .split(configuration.model)
                  .join("[model]")
                  .split(configuration.executable)
                  .join("[executable]")
                  .split(directory)
                  .join("[capture]")
                  .slice(-500) ||
                "No stderr details; check executable, model and language settings"
              }`,
            );
          const current = yield* options.configuration();
          if (JSON.stringify(current) !== JSON.stringify(configuration))
            return { ok: true as const };
          if (typeof result.stdout !== "string")
            throw new RequestError("Invalid speech transcription output");
          const transcript = result.stdout.trim();
          if (!isAutomationRuntimeText(transcript))
            throw new RequestError(
              "Speech transcript exceeds 10,000 Unicode characters",
            );
          const make = (
            event: string,
            fields: AutomationInput["fields"],
            suffix: string,
          ): AutomationInput => ({
            id: `${id}:${suffix}`,
            type: "event",
            source: "core",
            event,
            userId: "",
            fields,
          });
          const inputs: AutomationInput[] = [];
          if (transcript) {
            inputs.push(
              make("voice-dictation", { text: transcript }, "dictation"),
            );
            const commands = yield* options.orm
              .select()
              .from(coreVoiceCommands);
            for (const row of commands)
              if (
                row.json.enabled &&
                row.json.phrase.trim().toLocaleLowerCase() ===
                  transcript.toLocaleLowerCase()
              )
                inputs.push(
                  make(
                    "voice-command",
                    { id: row.id, phrase: row.json.phrase, text: transcript },
                    `command:${row.id}`,
                  ),
                );
          }
          inputs.push(
            make(
              "voice-log",
              {
                message: transcript
                  ? `Transcription completed; ${inputs.filter((input) => input.event === "voice-command").length} commands matched`
                  : "Transcription completed; no speech detected and no commands matched",
              },
              "log",
            ),
          );
          yield* options.emit(inputs);
          return { ok: true as const };
        }),
      ),
    );
  return { configure, state, transcribe };
}
