import type * as Duration from "effect/Duration";
import * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import * as Drizzle from "drizzle-orm/effect-sqlite-node";
import {
  DatabaseConnection,
  registerDatabaseConnection,
} from "./connection.ts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";

export { DatabaseConnection } from "./connection.ts";

export const databaseLayer = (
  filename: string,
  busyTimeout: Duration.Input = "5 seconds",
) =>
  Layer.effect(
    DatabaseConnection,
    Effect.gen(function* () {
      const client = yield* SqliteClient.SqliteClient;
      // Concurrent first launches can collide while switching journal mode.
      // Retry this idempotent setup only; application writes are never replayed.
      yield* client`PRAGMA journal_mode = WAL`.pipe(
        Effect.retry({
          times: 4,
          schedule: Schedule.spaced("25 millis"),
          while: (error) => error.reason._tag === "LockTimeoutError",
        }),
      );
      yield* client`PRAGMA foreign_keys = ON`;
      const db = yield* Drizzle.makeWithDefaults();
      return yield* registerDatabaseConnection(db);
    }),
  ).pipe(
    Layer.provide(
      SqliteClient.layer({ filename, busyTimeout, disableWAL: true }),
    ),
  );
