import { createHash, randomUUID } from "node:crypto";
import * as Effect from "effect/Effect";
import { and, eq, gt, sql } from "drizzle-orm";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type {
  ViewerEntry,
  ViewerQuery,
  ViewerDelete,
  AutomationInput,
  AutomationValue,
} from "@stream3/contracts";
import {
  observedKnownUsers as users,
  observedUserAccounts as accounts,
} from "../observed-users-schema.ts";
import { developerEvents as events } from "../developer/schema.ts";
import { pruneDeveloperEvents } from "../developer/events.ts";
import type { EventResources } from "../event-resources.ts";
import { viewerPopulation } from "@stream3/contracts";
import { viewerTargets, viewerScope } from "./viewer-targets.ts";
import type { AutomationValues } from "./values.ts";

const fingerprint = (...parts: unknown[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const expired = () =>
  new RequestError(
    "Viewer cursor expired or selection changed. Query a fresh snapshot.",
    409,
  );
type Snapshot = {
  id: string;
  expires: number;
  resource: string;
  entries: ViewerEntry[];
  changesCursor: string;
  selection: string;
  bytes: number;
};
type Viewer = {
  aliases?: ViewerEntry["aliases"] | null;
  userId: string;
  login: string | null;
  name: string | null;
};
function entry(
  viewer: Viewer,
  revision: string,
  value: AutomationValue,
  deleted = false,
): ViewerEntry {
  const omitted =
    (value !== null && typeof value === "object") ||
    (typeof value === "string" && value.length > 1024);
  return {
    userId: viewer.userId,
    ...(viewer.aliases ? { aliases: viewer.aliases } : {}),
    login: (viewer.login ?? "").slice(0, 256),
    name: (viewer.name ?? "").slice(0, 256),
    revision,
    exists: !!revision && !deleted,
    deleted,
    omitted,
    value: omitted ? null : value,
  };
}
export function viewerQueries(
  store: Pick<EventResources, "orm">,
  owner: AutomationValues,
  clock: () => number = Date.now,
) {
  const db = store.orm;
  const snapshots = new Map<string, Snapshot>();
  const capacity = 16 * 1024 * 1024;
  const scope = viewerScope;
  function* removeExpired() {
    for (const [id, snapshot] of snapshots) {
      if (snapshot.expires <= clock()) snapshots.delete(id);
      else yield snapshot;
    }
  }
  const selection = (op: ViewerQuery | ViewerDelete) =>
    Effect.gen(function* () {
      const account = yield* db
        .select()
        .from(accounts)
        .where(
          and(
            eq(accounts.platform, op.platform),
            eq(accounts.accountId, op.accountId),
          ),
        )
        .get();
      if (!account && viewerPopulation(op.population).roster)
        throw new RequestError(
          "Select an observed viewer account for this platform",
          409,
        );
      return {
        resource: fingerprint(
          account?.epoch ?? null,
          op.platform,
          op.accountId,
          op.key,
          op.population,
          op.userIds,
        ),
        roster: and(
          eq(users.platform, op.platform),
          eq(users.accountId, op.accountId),
        ),
      };
    });
  const query = (op: ViewerQuery) =>
    workflow(
      db.transaction(() =>
        Effect.gen(function* () {
          const { resource, roster } = yield* selection(op);
          const { roster: observed, temporary } = viewerPopulation(
            op.population,
          );
          if (op.includeAliases && (!observed || op.limit > 5))
            throw new RequestError(
              "Prior viewer names require an observed account and pages of at most five",
              422,
            );
          const aliases = op.includeAliases
            ? sql<string>`(SELECT json_group_array(json_object('name',substr(coalesce(a.name,''),1,256),'login',substr(coalesce(a.login,''),1,256),'observedAt',a.observed_at) ORDER BY a.observed_at DESC) FROM observed_viewer_aliases a WHERE a.platform=${users.platform} AND a.account_id=${users.accountId} AND a.user_id=${users.userId})`.mapWith(
                (value: string) =>
                  JSON.parse(value) as NonNullable<ViewerEntry["aliases"]>,
              )
            : sql<null>`NULL`;
          const prefix = scope(op);
          const changedScope = sql<string>`json_extract(${events.event},'$.data.scope')`;
          const numeric = op.order === "top" || op.order === "bottom";
          if (
            !numeric &&
            (op.rankUserId ||
              op.compareScore !== undefined ||
              op.excludeUserIds?.length ||
              op.excludeLogins)
          )
            throw new RequestError(
              "Ranking and exclusions require top or bottom order",
              422,
            );
          const excluded = new Set(op.excludeUserIds);
          const logins = new Set(
            (op.excludeLogins ?? "")
              .toLowerCase()
              .split(/[,\s]+/)
              .filter(Boolean),
          );
          const selectionKey = fingerprint(
            op.order,
            op.includeAliases === true,
            [...excluded].sort(),
            [...logins].sort(),
          );
          const retained = [...removeExpired()];
          const journal = yield* pruneDeveloperEvents(db);
          const changes = (sequence: number) =>
            fingerprint(resource, journal.epoch, sequence) + "." + sequence;
          const page = (snapshot: Snapshot, offset: number) => {
            const entries = snapshot.entries.slice(offset, offset + op.limit);
            const end = offset + entries.length;
            const ranking: {
              rank?: number | null;
              score?: number | null;
              ahead?: number;
              tied?: number;
            } = {};
            if (op.rankUserId) {
              const index = snapshot.entries.findIndex(
                (row) => row.userId === op.rankUserId,
              );
              const score = snapshot.entries[index]?.value;
              ranking.rank = index === -1 ? null : index + 1;
              ranking.score = typeof score === "number" ? score : null;
            }
            if (op.compareScore !== undefined) {
              let ahead = 0,
                tied = 0;
              for (const { value } of snapshot.entries) {
                if (typeof value !== "number") continue;
                if (value === op.compareScore) tied++;
                else if (
                  op.order === "top"
                    ? value > op.compareScore
                    : value < op.compareScore
                )
                  ahead++;
              }
              ranking.ahead = ahead;
              ranking.tied = tied;
            }
            return {
              ...ranking,
              entries,
              total: snapshot.entries.length,
              preview: snapshot.id,
              changesCursor: snapshot.changesCursor,
              nextCursor:
                end < snapshot.entries.length ? snapshot.id + "." + end : null,
            };
          };
          if (op.order === "changes") {
            if (temporary)
              throw new RequestError(
                "Temporary values have no durable changes feed. Refresh the snapshot.",
                422,
              );
            const after = Number(op.cursor.split(".")[1]);
            if (
              !Number.isSafeInteger(after) ||
              op.cursor !== changes(after) ||
              after < journal.floor ||
              after > journal.head
            )
              throw expired();
            const rows = yield* db
              .select({
                sequence: events.sequence,
                event: events.event,
                userId: sql<string>`substr(${changedScope},${prefix.length + 1})`,
                login: users.login,
                aliases,
                name: users.name,
              })
              .from(events)
              .leftJoin(
                users,
                and(
                  roster,
                  sql`json_extract(${events.event},'$.data.scope') = ${scope(op)} || ${users.userId}`,
                ),
              )
              .where(
                and(
                  gt(events.sequence, after),
                  op.userIds
                    ? sql`substr(${changedScope},${prefix.length + 1}) in (select value from json_each(${JSON.stringify(op.userIds)}))`
                    : undefined,
                  observed
                    ? sql`${users.userId} is not null`
                    : sql`substr(${changedScope},1,${prefix.length})=${prefix}`,
                  sql`json_extract(${events.event},'$.type')='variable.changed' AND json_extract(${events.event},'$.data.key')=${op.key}`,
                ),
              )
              .orderBy(events.sequence)
              .limit(op.limit + 1);
            const entries = rows.slice(0, op.limit).map((row) => {
              const { event } = row;
              if (event.type !== "variable.changed" || !event.data.values)
                throw expired();
              return entry(
                row,
                event.id,
                event.data.values.current,
                !event.data.currentExists,
              );
            });
            const more = rows.length > op.limit;
            const cursor = changes(
              more ? rows[op.limit - 1].sequence : journal.head,
            );
            return {
              entries,
              total: entries.length,
              preview: "",
              changesCursor: cursor,
              nextCursor: more ? cursor : null,
            };
          }
          if (op.cursor) {
            const [id, position] = op.cursor.split(".");
            const snapshot = snapshots.get(id),
              offset = Number(position);
            if (
              !snapshot ||
              snapshot.resource !== resource ||
              snapshot.selection !== selectionKey ||
              !Number.isSafeInteger(offset) ||
              offset < 1 ||
              offset >= snapshot.entries.length ||
              op.cursor !== id + "." + offset
            )
              throw expired();
            return page(snapshot, offset);
          }
          const rows = yield* viewerTargets(
            db,
            owner,
            op,
            true,
            op.includeAliases,
          );
          if (numeric)
            rows.sort(
              (a, b) =>
                (op.order === "top" ? -1 : 1) *
                ((typeof a.value === "number" ? a.value : 0) -
                  (typeof b.value === "number" ? b.value : 0)),
            );
          const entries = rows
            .filter(
              (row) =>
                (!numeric || typeof row.value === "number") &&
                !excluded.has(row.userId) &&
                !logins.has((row.login ?? "").toLowerCase()),
            )
            .map((row) => entry(row, row.revision, row.value));
          const bytes = Buffer.byteLength(JSON.stringify(entries));
          if (bytes > capacity)
            throw new RequestError("Viewer snapshot exceeds 16 MiB", 409);
          let used = retained.reduce((sum, s) => sum + s.bytes, 0);
          for (const item of retained) {
            if (used + bytes <= capacity && snapshots.size < 64) break;
            snapshots.delete(item.id);
            used -= item.bytes;
          }
          const snapshot = {
            id: randomUUID(),
            resource,
            entries,
            bytes,
            selection: selectionKey,
            expires: clock() + 120000,
            changesCursor: temporary ? "" : changes(journal.head),
          };
          snapshots.set(snapshot.id, snapshot);
          return page(snapshot, 0);
        }),
      ),
    );
  const remove = (
    op: ViewerDelete,
    input: AutomationInput,
    automationId: string,
  ) => {
    return owner.batch(
      (apply) =>
        workflow(
          Effect.gen(function* () {
            const { resource, roster } = yield* selection(op);
            const snapshot = snapshots.get(op.preview);
            if (
              !snapshot ||
              snapshot.expires <= clock() ||
              snapshot.resource !== resource
            )
              throw expired();
            const conflicts: string[] = [];
            for (const row of op.rows) {
              if (
                !snapshot.entries.some(
                  (e) => e.userId === row.userId && e.revision === row.revision,
                )
              )
                throw expired();
              const member =
                !viewerPopulation(op.population).roster ||
                (yield* db
                  .select({ id: users.userId })
                  .from(users)
                  .where(and(roster, eq(users.userId, row.userId)))
                  .get());
              if (
                !member ||
                (yield* owner.versioned(scope(op) + row.userId, op.key))
                  ?.mutationId !== row.revision
              )
                conflicts.push(row.userId);
            }
            if (conflicts.length) return { deleted: 0, conflicts };
            for (const row of op.rows)
              yield* apply(scope(op) + row.userId, op.key, () => undefined);
            return { deleted: op.rows.length, conflicts };
          }),
        ),
      { input, automationId },
    );
  };
  return { query, remove };
}
