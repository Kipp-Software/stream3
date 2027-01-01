import { randomUUID, randomInt, createHash } from "node:crypto";
import { stageAutomationInputs } from "./event-intake.ts";
import * as Effect from "effect/Effect";
import { count, eq, gt, asc, sql, and } from "drizzle-orm";
import type {
  AutomationQuote,
  AutomationQuoteOperation,
  AutomationFields,
  AutomationQuoteMetadata,
  AutomationInput,
} from "@stream3/contracts";
import {
  automationQuotes as quotes,
  automationQuoteMetadata as metadata,
} from "./schema.ts";
import type { EventResources } from "../event-resources.ts";
import { RequestError } from "@stream3/workflows/errors";
import { workflow, type Workflow } from "@stream3/workflows";
/** SQLite owns quote identities and optimistic edits; no unbounded in-memory corpus. */
export function automationQuotes(store: EventResources) {
  const emit = (
    event: string,
    quote: {
      id: number;
      text: string;
      author: string;
      createdAt: number;
      metadata?: AutomationQuoteMetadata;
    },
    input?: AutomationInput,
    automationId?: string,
  ) =>
    stageAutomationInputs(
      store.orm,
      [
        {
          id: randomUUID(),
          type: "event",
          source: "core",
          event,
          userId: "",
          valueTriggerChain: [
            ...new Set([
              ...(input?.valueTriggerChain ?? []),
              ...(automationId ? [automationId] : []),
            ]),
          ],
          fields: {
            quote_id: quote.id,
            quote_text: quote.text,
            quote_author: quote.author,
            quote_game: quote.metadata?.game ?? "",
            quote_time: quote.metadata?.recordedAt ?? quote.createdAt,
          },
        },
      ],
      store.events.conditionFields(),
    );
  const select = () =>
    store.orm
      .select({ quote: quotes, metadata: metadata.json })
      .from(quotes)
      .leftJoin(metadata, eq(metadata.quoteId, quotes.id));
  const project = (row: {
    quote: typeof quotes.$inferSelect;
    metadata: AutomationQuoteMetadata | null;
  }) => ({ ...row.quote, ...(row.metadata ? { metadata: row.metadata } : {}) });
  const get = (id: number) =>
    select()
      .where(eq(quotes.id, id))
      .get()
      .pipe(Effect.map((row) => (row ? project(row) : undefined)));
  const requireQuote = (id: number) =>
    Effect.gen(function* () {
      const quote = yield* get(id);
      if (!quote) throw new RequestError("Quote not found", 404);
      return quote;
    });
  const save = (
    input: {
      id?: number;
      text: string;
      author: string;
      metadata?: AutomationQuoteMetadata;
      expectedRevision: number;
    },
    origin?: { input: AutomationInput; automationId: string },
  ) =>
    workflow(
      store.orm.transaction(() =>
        Effect.gen(function* () {
          if (
            !input.text.trim() ||
            input.text.length > 2000 ||
            input.author.length > 200
          )
            throw new RequestError("Enter quote text", 422);
          const previous =
            input.id === undefined ? undefined : yield* requireQuote(input.id);
          if ((previous?.revision ?? 0) !== input.expectedRevision)
            throw new RequestError(
              "Quote changed. Refresh before saving.",
              409,
            );
          if (
            !previous &&
            ((yield* store.orm.select({ n: count() }).from(quotes).get())?.n ??
              0) >= 1000
          )
            throw new RequestError("Quote capacity reached (1000)", 409);
          const saveMetadata = (id: number) =>
            input.metadata
              ? store.orm
                  .insert(metadata)
                  .values({ quoteId: id, json: input.metadata })
                  .onConflictDoUpdate({
                    target: metadata.quoteId,
                    set: { json: input.metadata },
                  })
              : Effect.void;
          if (previous) {
            yield* store.orm
              .update(quotes)
              .set({
                text: input.text,
                author: input.author,
                revision: previous.revision + 1,
              })
              .where(eq(quotes.id, previous.id));
            yield* saveMetadata(previous.id);
            return {
              ...previous,
              ...(input.metadata ? { metadata: input.metadata } : {}),
              text: input.text,
              author: input.author,
              revision: previous.revision + 1,
            };
          }
          const created = (yield* store.orm
            .insert(quotes)
            .values({
              text: input.text,
              author: input.author,
              revision: 1,
              createdAt: Date.now(),
            })
            .returning())[0];
          yield* saveMetadata(created.id);
          yield* emit(
            "quote.added",
            { ...created, metadata: input.metadata },
            origin?.input,
            origin?.automationId,
          );
          return {
            ...created,
            ...(input.metadata ? { metadata: input.metadata } : {}),
          };
        }),
      ),
    );
  const remove = (id: number, expectedRevision?: number) =>
    workflow(
      store.orm.transaction(() =>
        Effect.gen(function* () {
          const previous = yield* requireQuote(id);
          if (
            expectedRevision !== undefined &&
            previous.revision !== expectedRevision
          )
            throw new RequestError(
              "Quote changed. Refresh before removing.",
              409,
            );
          yield* store.orm.delete(quotes).where(eq(quotes.id, id));
          return previous;
        }),
      ),
    );
  const fields = (quote: AutomationQuote): AutomationFields => ({
    quote_id: quote.id,
    quote_text: quote.text,
    quote_author: quote.author,
    quote_created: quote.createdAt,
    quote_platform: quote.metadata?.platform ?? "",
    quote_user_id: quote.metadata?.userId ?? "",
    quote_game: quote.metadata?.game ?? "",
    quote_time: quote.metadata?.recordedAt ?? quote.createdAt,
  });
  // A position is the one-based index in the entire book, even for text matches.
  // Read only the columns needed to select a winner from the bounded 1000 rows.
  const search = ({
    by,
    query,
  }: Extract<AutomationQuoteOperation, { type: "search" }>) =>
    store.orm.transaction(() =>
      Effect.gen(function* () {
        const value = query.trim();
        const index = Number(value);
        if (
          by !== "text" &&
          (!/^-?\d+$/.test(value) ||
            !Number.isSafeInteger(index) ||
            index === 0 ||
            (by === "id" && index < 0))
        )
          throw new RequestError(
            "Enter a positive quote ID or a nonzero position",
            422,
          );
        // Position cursors must notice edits, insertions and deletions anywhere in the book.
        const book = createHash("sha256");
        const observe = (rows: { id: number; revision: number }[]) => {
          for (const row of rows)
            book.update(row.id + ":" + row.revision + ";");
        };
        let position = -1;
        let matches = 0;
        let id: number | undefined;
        if (by === "text") {
          const terms = Array.from(
            value.toLowerCase().matchAll(/"([^"]+)"|(\S+)/g),
            (m) => m[1] ?? m[2],
          );
          const rows = yield* store.orm
            .select({
              id: quotes.id,
              revision: quotes.revision,
              text: quotes.text,
              author: quotes.author,
            })
            .from(quotes)
            .orderBy(asc(quotes.id));
          observe(rows);
          for (const [i, row] of rows.entries()) {
            const content = (row.text + " " + row.author).toLowerCase();
            if (!terms.every((term) => content.includes(term))) continue;
            // Reservoir sampling keeps each match equally likely without storing a second list.
            matches++;
            if (randomInt(matches) === 0) {
              position = i;
              id = row.id;
            }
          }
        } else {
          const ids = yield* store.orm
            .select({ id: quotes.id, revision: quotes.revision })
            .from(quotes)
            .orderBy(asc(quotes.id));
          observe(ids);
          position =
            by === "id"
              ? ids.findIndex((r) => r.id === index)
              : index < 0
                ? ids.length + index
                : index - 1;
          id = ids[position]?.id;
          matches = id === undefined ? 0 : 1;
        }
        if (id === undefined)
          return { found: false, quote_count: 0 } satisfies AutomationFields;
        const quote = yield* requireQuote(id);
        return {
          ...fields(quote),
          found: true,
          quote_count: matches,
          quote_position: position + 1,
          quote_revision: quote.revision,
          quote_book_revision: book.digest("base64url"),
        } satisfies AutomationFields;
      }),
    );
  const execute = (
    operation: AutomationQuoteOperation,
    input?: AutomationInput,
    automationId?: string,
  ): Workflow<AutomationFields> =>
    workflow(
      Effect.gen(function* () {
        if (operation.type === "search") return yield* search(operation);
        if (operation.type === "count") {
          const result: AutomationFields = {
            quote_count:
              (yield* store.orm.select({ n: count() }).from(quotes).get())?.n ??
              0,
          };
          return result;
        }
        const id = "id" in operation ? Number(operation.id) : 0;
        if (
          "id" in operation &&
          (!/^\d+$/.test(operation.id) || !Number.isSafeInteger(id) || id < 1)
        )
          throw new RequestError("Use a positive quote ID", 422);
        if (
          operation.type === "remove" &&
          operation.expectedRevision !== undefined &&
          (!/^[1-9]\d*$/.test(operation.expectedRevision) ||
            !Number.isSafeInteger(Number(operation.expectedRevision)))
        )
          throw new RequestError("Use a positive quote revision", 422);
        const quote =
          operation.type === "add"
            ? yield* save(
                {
                  ...operation,
                  expectedRevision: 0,
                  metadata: {
                    platform:
                      input?.source === "twitch" ||
                      input?.source === "youtube" ||
                      input?.source === "kick"
                        ? input.source
                        : "",
                    userId: input?.userId ?? "",
                    game:
                      typeof input?.fields.game === "string"
                        ? input.fields.game.slice(0, 200)
                        : "",
                    recordedAt: Date.now(),
                  },
                },
                input && automationId ? { input, automationId } : undefined,
              )
            : operation.type === "remove"
              ? yield* remove(
                  id,
                  operation.expectedRevision === undefined
                    ? undefined
                    : Number(operation.expectedRevision),
                )
              : operation.type === "get" || operation.type === "show"
                ? yield* requireQuote(id)
                : yield* select()
                    .orderBy(sql`random()`)
                    .limit(1)
                    .get()
                    .pipe(
                      Effect.map((row) => (row ? project(row) : undefined)),
                    );
        if (!quote) throw new RequestError("No quotes are saved", 404);
        if (operation.type === "show") {
          yield* store.orm.transaction(() =>
            emit("quote.show", quote, input, automationId),
          );
        }
        return fields(quote);
      }),
    );
  return {
    save,
    remove,
    execute,
    list: (cursor?: number, search = "") =>
      workflow(
        Effect.gen(function* () {
          const rows = yield* select()
            .where(
              and(
                cursor === undefined ? undefined : gt(quotes.id, cursor),
                search.trim()
                  ? sql`instr(lower(${quotes.text} || ' ' || ${quotes.author}), lower(${search.trim()})) > 0`
                  : undefined,
              ),
            )
            .orderBy(asc(quotes.id))
            .limit(101);
          return {
            quotes: rows.slice(0, 100).map(project),
            nextCursor: rows.length > 100 ? rows[99].quote.id : null,
          };
        }),
      ),
  };
}
