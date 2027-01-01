import * as Effect from "effect/Effect";
import { desc, notInArray, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { AutomationInput } from "@stream3/contracts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { automationAdmissions as admissions } from "./schema.ts";
export const recordAutomationAdmission = (
  orm: EffectSQLiteNodeDatabase,
  automationId: string,
  input: AutomationInput,
  reason: string,
  runId: string | null = null,
) =>
  Effect.gen(function* () {
    yield* orm
      .insert(admissions)
      .values({
        id: randomUUID(),
        at: Date.now(),
        automationId,
        inputId: input.id,
        source: input.source,
        reason,
        runId,
      })
      .run();
    yield* orm
      .delete(admissions)
      .where(
        notInArray(
          admissions.id,
          orm
            .select({ id: admissions.id })
            .from(admissions)
            .orderBy(desc(admissions.at), sql`rowid DESC`)
            .limit(200),
        ),
      )
      .run();
  });
