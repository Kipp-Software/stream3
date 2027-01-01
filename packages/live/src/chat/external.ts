import {
  externalChatRows,
  type Activity,
  type ExternalChatRow,
  type SourceConfig,
} from "@stream3/contracts";
import { desc, notInArray, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import {
  externalMessages,
  metricSources,
  retiredChatActivities,
} from "../event-schema.ts";
import { commitTopic, type ProjectionDraft } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";

export const externalChatHistory = Effect.fn(function* (
  orm: EffectSQLiteNodeDatabase,
) {
  let messages = (yield* orm
    .select()
    .from(externalMessages)
    .orderBy(desc(sql`rowid`))
    .limit(200)).map((row) => row.json);
  const sources = new Map(
    (yield* orm.select().from(metricSources)).map((row) => [
      row.id,
      row.json as SourceConfig,
    ]),
  );
  let retired = new Set(
    (yield* orm.select().from(retiredChatActivities)).map((row) => row.id),
  );
  let projection: ExternalChatRow[] | undefined;
  let projectedActivity: readonly Activity[] | undefined;
  const changes = commitTopic<void>("External chat");
  return {
    read(activity: readonly Activity[]) {
      if (activity !== projectedActivity || !projection) {
        projectedActivity = activity;
        projection = externalChatRows(
          [...messages, ...activity.filter((event) => !retired.has(event.id))]
            .reverse()
            .sort(
              (a, b) => (a.arrivalSequence ?? 0) - (b.arrivalSequence ?? 0),
            ),
          [...sources.values()],
        ).sort((a, b) => a.timestamp - b.timestamp);
      }
      return projection;
    },
    subscribe: (listener: () => void) => changes.subscribe(orm, listener),
    prepare(activity: readonly Activity[]) {
      const added: Activity[] = [];
      const resets = new Set<string>();
      const configs = new Map<string, SourceConfig | undefined>();
      return {
        appendMessage: (event: Activity) => {
          if (added.length >= 200)
            throw new RequestError("Chat message batch exceeds 200", 503);
          const {
            id,
            type,
            platform,
            sourceId,
            arrivalSequence,
            providerType,
            createdAt,
            name,
            message,
            detail,
            test,
            origin,
          } = event;
          added.push({
            id,
            type,
            platform,
            sourceId,
            arrivalSequence,
            providerType,
            createdAt,
            name,
            message,
            detail,
            test,
            origin,
          });
        },
        configureSource: (
          id: string,
          source: SourceConfig | undefined,
          reset: boolean,
        ) => {
          configs.set(id, source);
          if (reset) resets.add(id);
        },
        persist: (
          current: readonly Activity[],
          project: ProjectionDraft["project"],
        ) =>
          Effect.gen(function* () {
            let next = messages;
            const exclusions = resets.size
              ? activity.filter(
                  (event) =>
                    event.sourceId &&
                    resets.has(event.sourceId) &&
                    !retired.has(event.id),
                )
              : [];
            if (exclusions.length)
              yield* orm
                .insert(retiredChatActivities)
                .values(exclusions.map((event) => ({ id: event.id })));
            for (const id of resets)
              yield* orm
                .delete(externalMessages)
                .where(
                  sql`json_extract(${externalMessages.json}, '$.sourceId') = ${id}`,
                );
            if (resets.size)
              next = next.filter(
                (event) => !event.sourceId || !resets.has(event.sourceId),
              );
            if (added.length) {
              for (const json of added) {
                // A producer can reuse an expired receipt ID while its old display row is still retained.
                yield* orm.run(
                  sql`INSERT OR REPLACE INTO external_messages(id,json) VALUES (${json.id},${JSON.stringify(json)})`,
                );
              }
              yield* orm.delete(externalMessages).where(
                notInArray(
                  externalMessages.id,
                  orm
                    .select({ id: externalMessages.id })
                    .from(externalMessages)
                    .orderBy(desc(sql`rowid`))
                    .limit(200),
                ),
              );
              const ids = new Set(added.map((event) => event.id));
              next = [
                ...added.reverse(),
                ...next.filter((event) => !ids.has(event.id)),
              ].slice(0, 200);
            }
            if (next === messages && !configs.size && current === activity)
              return;
            yield* project(() => {
              for (const event of exclusions) retired.add(event.id);
              if (retired.size && activity !== current)
                retired = new Set(
                  current
                    .filter((event) => retired.has(event.id))
                    .map((event) => event.id),
                );
              for (const [id, source] of configs) {
                if (source) sources.set(id, source);
                else sources.delete(id);
              }
              messages = next;
              projection = undefined;
            });
            yield* changes.publish(orm, undefined);
          }),
      };
    },
  };
});
