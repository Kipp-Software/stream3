import * as Effect from "effect/Effect";
import { and, eq } from "drizzle-orm";
import { commands } from "./command-schema.ts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { RequestError } from "@stream3/workflows/errors";
import { workflow } from "@stream3/workflows";
import { unreachable } from "@stream3/contracts";

type CommandOutcome =
  | { status: "complete"; result: unknown }
  | { status: "failed"; error: unknown }
  | { status: "interrupted" };

export type CommandOwner = "host" | "broadcast";
export const interruptCommands = (
  orm: EffectSQLiteNodeDatabase,
  owner: CommandOwner,
) =>
  workflow(
    orm
      .update(commands)
      .set({
        status: "interrupted",
        result: {
          error:
            "Command owner restarted; outcome unknown. Refresh state before issuing a new command.",
        },
      })
      .where(and(eq(commands.owner, owner), eq(commands.status, "pending")))
      .pipe(Effect.asVoid),
  );

export function commandJournal(
  orm: EffectSQLiteNodeDatabase,
  owner: CommandOwner = "host",
) {
  return {
    begin: (id: string, fingerprint: string) =>
      workflow(
        orm.transaction(() =>
          workflow(
            Effect.gen(function* () {
              const previous = yield* orm
                .select()
                .from(commands)
                .where(eq(commands.id, id))
                .get();
              if (previous) {
                if (
                  previous.fingerprint !== fingerprint ||
                  previous.owner !== owner
                )
                  throw new RequestError("Command ID already used", 409);
                if (previous.status !== "complete")
                  throw new RequestError(
                    "Command already attempted. Refresh state before retrying.",
                    409,
                  );
                return { duplicate: true, result: previous.result } as const;
              }
              yield* orm
                .insert(commands)
                .values({
                  id,
                  owner,
                  fingerprint,
                  status: "pending",
                  result: {},
                  created: Date.now(),
                })
                .run();
              return { duplicate: false } as const;
            }),
          ),
        ),
      ),
    finish: (id: string, outcome: CommandOutcome) =>
      workflow(
        Effect.gen(function* () {
          let result: unknown;
          switch (outcome.status) {
            case "complete":
              result = outcome.result;
              break;
            case "failed":
              result = {
                error:
                  outcome.error instanceof Error
                    ? outcome.error.message
                    : "Command failed",
              };
              break;
            case "interrupted":
              result = {
                error:
                  "Command outcome unknown. Refresh before issuing a new command.",
              };
              break;
            default:
              return unreachable(outcome);
          }
          yield* orm
            .update(commands)
            .set({ status: outcome.status, result })
            .where(eq(commands.id, id))
            .run();
        }),
      ),
  };
}
