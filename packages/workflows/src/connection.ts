import type * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import type * as Drizzle from "drizzle-orm/effect-sqlite-node";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";

/** Repositories compose Effects; only process adapters execute them. */
export class DatabaseConnection extends Context.Service<
  DatabaseConnection,
  Drizzle.EffectSQLiteNodeDatabase & {
    readonly $client: Pick<
      SqliteClient.SqliteClient,
      "afterCommit" | "transactionService"
    >;
  }
>()("stream3/DatabaseConnection") {}

// A transaction handle shares its root's Drizzle session, even across runtimes.
// Keep the scoped service on that session so a savepoint never needs an
// ambient connection or a process-wide ownership table.
type Db = Drizzle.EffectSQLiteNodeDatabase;
const notifications = Symbol("stream3/CommitNotifications");
type Session = Db["_"]["session"] & {
  [notifications]?: {
    readonly afterCommit: DatabaseConnection["Service"]["$client"]["afterCommit"];
    readonly topics: Map<symbol, Set<(value: unknown) => void>>;
  };
};

export function registerDatabaseConnection(db: DatabaseConnection["Service"]) {
  const session: Session = db._.session;
  return Effect.acquireRelease(
    Effect.sync(() => {
      session[notifications] = {
        afterCommit: db.$client.afterCommit,
        topics: new Map(),
      };
      return db;
    }),
    () =>
      Effect.sync(() => {
        session[notifications]?.topics.clear();
        delete session[notifications];
      }),
  );
}

/** A topic is just an identity. Only the owning connection stores listeners.
 * Hints are disposable. Durable consumers always recover from SQL. */
export function commitTopic<A>(name: string) {
  const key = Symbol(name);
  const scope = (orm: Db) => (orm._.session as Session)[notifications];
  const subscribe = (orm: Db, listener: (value: A) => void) => {
    const owner = scope(orm);
    if (!owner)
      throw new Error("Commit subscription requires an open connection");
    const group = owner.topics.get(key) ?? new Set<(value: unknown) => void>();
    const receive = (value: unknown) => listener(value as A);
    group.add(receive);
    owner.topics.set(key, group);
    return () => {
      if (group.delete(receive) && !group.size) owner.topics.delete(key);
    };
  };
  return {
    subscribe,
    listen: (orm: Db, listener: (value: A) => void) =>
      Effect.acquireRelease(
        Effect.sync(() => subscribe(orm, listener)),
        (remove) => Effect.sync(remove),
      ).pipe(Effect.asVoid),
    publish: (orm: Db, value: A) =>
      Effect.suspend(() => {
        const owner = scope(orm);
        if (!owner?.topics.has(key)) return Effect.void;
        return owner.afterCommit(
          Effect.gen(function* () {
            const group = owner.topics.get(key);
            if (!group) return;
            const snapshot = [...group];
            for (const notify of snapshot) {
              if (!group.has(notify)) continue;
              try {
                notify(value);
              } catch (error) {
                yield* Effect.logError("Commit listener failed", name, error);
              }
            }
          }),
        );
      }),
  };
}

// The permit can be held before SQL begins or while publishing after commit.
// Inherit ownership in child fibers so a callback cannot queue behind itself.
const projectionPermits = Context.Reference<readonly symbol[]>(
  "stream3/ProjectionPermits",
  {
    defaultValue: () => [],
  },
);

export type ProjectionDraft = {
  /** Reject draft edits in a savepoint or another fiber. SQL rollback there
   * cannot undo an edit to the parent JavaScript draft. */
  readonly check: Effect.Effect<void>;
  /** Install prepared state synchronously. Schedule listeners separately via
   * afterCommit or commitTopic so they see every projection from this commit. */
  readonly project: (apply: () => void) => Effect.Effect<void>;
};

type Change<A, E, R> = (draft: ProjectionDraft) => Effect.Effect<A, E, R>;

/** The first callback of the outer transaction installs all prepared state
 * before any wake registered by the change, even if the caller disconnects.
 * The writer permit spans the commit and any serialized setup or cleanup. */
export function projectionWriter(
  db: DatabaseConnection["Service"],
  name: string,
) {
  const serialize = Semaphore.makeUnsafe(1).withPermits(1);
  const key = Symbol(name);
  const service = db.$client.transactionService;
  const nested = () =>
    Effect.die(new Error(name + " must own the outer transaction"));
  const transaction = <A, E, R>(change: Change<A, E, R>) =>
    db.transaction(() =>
      Effect.gen(function* () {
        const owner = yield* Effect.fiber;
        const level = Context.getOrUndefined(owner.context, service);
        const check = Effect.withFiber((current) =>
          level &&
          current === owner &&
          Context.getOrUndefined(current.context, service) === level
            ? Effect.void
            : Effect.die(
                new Error(
                  "Projection draft edits must run directly in their owning transaction",
                ),
              ),
        );
        const updates: (() => void)[] = [];
        yield* db.$client.afterCommit(
          Effect.sync(() => {
            for (const apply of updates) apply();
          }),
        );
        return yield* change({
          check,
          project: (apply) =>
            Effect.map(check, () => {
              updates.push(apply);
            }),
        });
      }),
    );
  const exclusive = <A, E, R>(
    run: (commit: typeof transaction) => Effect.Effect<A, E, R>,
  ) =>
    Effect.withFiber((owner) => {
      const held = Context.get(owner.context, projectionPermits);
      if (held.includes(key) || Context.getOrUndefined(owner.context, service))
        return nested();
      // The permit identity is unique to this acquisition. Children inherit
      // the re-entry guard but cannot use a captured commit themselves.
      const permit = [...held, key];
      const commit: typeof transaction = (change) =>
        Effect.withFiber((current) =>
          current === owner &&
          Context.get(current.context, projectionPermits) === permit &&
          !Context.getOrUndefined(current.context, service)
            ? transaction(change)
            : nested(),
        );
      return serialize(
        Effect.provideService(
          Effect.suspend(() => run(commit)),
          projectionPermits,
          permit,
        ),
      );
    });
  return {
    exclusive,
    transaction: <A, E, R>(change: Change<A, E, R>) =>
      exclusive((commit) => commit(change)),
  };
}
