import * as Effect from "effect/Effect";
import { eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  permitsDeveloperOperation,
  type AutomationRun,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import { workflow } from "@stream3/workflows";
import { developerGrants } from "./schema.ts";
export const authorizeDeveloperOperation = (
  orm: EffectSQLiteNodeDatabase,
  authority: NonNullable<AutomationRun["developerOperation"]>,
) =>
  workflow(
    Effect.gen(function* () {
      const grant = yield* orm
        .select()
        .from(developerGrants)
        .where(eq(developerGrants.id, authority.principal))
        .get();
      if (
        !grant ||
        grant.expiresAt <= Date.now() ||
        grant.transport === "udp" ||
        !permitsDeveloperOperation(grant.access.operations, authority)
      )
        throw new RequestError("Operation access expired or revoked", 403);
    }),
  );
