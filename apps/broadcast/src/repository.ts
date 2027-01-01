import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { eq } from "drizzle-orm";
import { type DatabaseConnection } from "@stream3/workflows/database";
import {
  MultistreamConfigSchema,
  emptyMultistreamConfig,
  type MultistreamConfig,
} from "@stream3/contracts";
import { broadcastState } from "@stream3/live/broadcast/storage";
import { projectionWriter, workflow } from "@stream3/workflows";

type BroadcastState = {
  config: MultistreamConfig;
  recovery: boolean;
  credentialGarbage: string[];
};
function decode(row: typeof broadcastState.$inferSelect): BroadcastState {
  return {
    config: Schema.decodeUnknownSync(MultistreamConfigSchema)(row.config),
    recovery: row.recovery,
    credentialGarbage: [
      ...Schema.decodeUnknownSync(Schema.Array(Schema.String))(
        row.credentialGarbage,
      ),
    ],
  };
}

/** Broadcast state is independent of editor documents and host metadata. Every
 * writer re-reads inside SQL; an older projection cannot overwrite another writer. */
export const makeBroadcastRepository = Effect.fn(function* (
  orm: DatabaseConnection["Service"],
) {
  yield* orm
    .insert(broadcastState)
    .values({
      id: 1,
      config: emptyMultistreamConfig(),
      recovery: false,
      credentialGarbage: [],
    })
    .onConflictDoNothing();
  const read = () =>
    orm
      .select()
      .from(broadcastState)
      .where(eq(broadcastState.id, 1))
      .get()
      .pipe(Effect.map((row) => decode(row!)));
  let current = yield* read();
  const writer = projectionWriter(orm, "Broadcast repository");
  return {
    get state(): Readonly<BroadcastState> {
      return current;
    },
    transaction: <A, E, R>(
      change: (draft: BroadcastState) => Effect.Effect<A, E, R>,
    ) =>
      workflow(
        writer.transaction(({ project }) =>
          Effect.gen(function* () {
            const draft = yield* read();
            const result = yield* change(draft);
            yield* orm
              .update(broadcastState)
              .set(draft)
              .where(eq(broadcastState.id, 1));
            yield* project(() => {
              current = draft;
            });
            return result;
          }),
        ),
      ),
  };
}, workflow);
export type BroadcastRepository = Effect.Success<
  ReturnType<typeof makeBroadcastRepository>
>;
