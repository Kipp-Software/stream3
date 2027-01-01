import * as Effect from "effect/Effect";
import { sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";

const processExists = (pid: number) => {
  if (!Number.isSafeInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
};

/** SQLite serializes competing launchers. Never steal from a live/unknown PID or
 * another machine. A dead local owner can be replaced without replaying jobs.
 * Release only after request handlers, sockets and workers have stopped. */
export const acquireGatewayOwnership = (orm: EffectSQLiteNodeDatabase) =>
  workflow(
    Effect.gen(function* () {
      yield* orm.run(
        sql`CREATE TABLE IF NOT EXISTS gateway_owner (singleton INTEGER PRIMARY KEY CHECK(singleton = 1), machine TEXT NOT NULL, pid INTEGER NOT NULL, token TEXT NOT NULL)`,
      );
      const token = randomUUID(),
        machine = hostname();
      yield* orm.transaction(() =>
        Effect.gen(function* () {
          const previous = yield* orm.get<{ machine: string; pid: number }>(
            sql`SELECT machine,pid FROM gateway_owner WHERE singleton = 1`,
          );
          if (
            previous &&
            (previous.machine !== machine || processExists(previous.pid))
          )
            return yield* Effect.fail(
              new RequestError(
                "Gateway data is already owned by a live or unverifiable process",
                409,
              ),
            );
          yield* orm.run(
            sql`INSERT INTO gateway_owner(singleton,machine,pid,token) VALUES(1,${machine},${process.pid},${token}) ON CONFLICT(singleton) DO UPDATE SET machine=excluded.machine,pid=excluded.pid,token=excluded.token`,
          );
        }),
      );
      return workflow(
        orm.run(
          sql`DELETE FROM gateway_owner WHERE singleton=1 AND token=${token}`,
        ),
      ).pipe(Effect.asVoid);
    }),
  );
