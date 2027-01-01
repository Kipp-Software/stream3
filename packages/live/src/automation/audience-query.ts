import { randomUUID } from "node:crypto";
import { attendanceFields } from "../audience.ts";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { DataCommand } from "@stream3/contracts";

type Snapshot = { id: string; created: number; total: number };
type Person = {
  userId: string;
  login: string;
  name: string;
  observedAt: number;
  role: string;
  subscriber: number | null;
};
const stale = () =>
  new RequestError(
    "Audience selection expired or changed. Request a new snapshot.",
    409,
  );
const retention = 300000;
export const pruneAudience = (db: Db, now: number) =>
  db.run(
    sql`delete from automation_audience_snapshots where created<=${now - retention}`,
  );
/** Retain a compact, account-specific snapshot. No provider totals or presence are inferred. */
export function queryAudience(
  db: Db,
  op: DataCommand<"audience-query">,
  clock: () => number = Date.now,
) {
  return workflow(
    db.transaction(() =>
      Effect.gen(function* () {
        const now = clock();
        const { platform, accountId, source, since, cursor, limit } = op;
        const account = yield* db.get<{ epoch: string }>(
          sql`select epoch from observed_user_accounts where platform=${platform} and account_id=${accountId}`,
        );
        const stream =
          op.source === "stream"
            ? yield* db.get<{ id: number }>(
                sql`select id from audience_streams where platform=${platform} and account_id=${accountId} and stream_id=${op.streamId}`,
              )
            : undefined;
        if (op.source === "stream" && !stream)
          throw new RequestError(
            "Choose a recorded stream on this account.",
            404,
          );
        const names = [...new Set(op.excludeGroups ?? [])].sort();
        const groups = names.length
          ? yield* db.all<{ id: string; epoch: number }>(
              sql`select g.id,coalesce(e.version,0) epoch from user_groups g left join user_group_epochs e on g.id=e.group_id where g.name in ${names} order by g.id`,
            )
          : [];
        if (groups.length !== names.length)
          throw new RequestError(
            "An excluded group no longer exists. Review audience settings.",
            409,
          );
        const roles = [...new Set(op.excludeRoles ?? [])].sort();
        const scope = JSON.stringify([
          platform,
          accountId,
          account?.epoch ?? null,
          source,
          since,
          groups,
          roles,
          !!op.subscribedOnly,
          ...(op.source === "stream"
            ? [stream?.id, op.minimumMessages, op.minimumMinutes]
            : []),
        ]);
        let snapshot: Snapshot | undefined;
        let after = "";
        if (cursor) {
          const id = cursor.slice(0, 36);
          after = cursor.slice(37);
          if (cursor[36] !== ":" || !after) throw stale();
          snapshot = yield* db.get<Snapshot>(
            sql`select s.id,s.created,s.total from automation_audience_snapshots s inner join automation_audience_rows r on s.id=r.snapshot where s.id=${id} and s.scope=${scope} and s.created>${now - retention} and r.user_id=${after}`,
          );
          if (!snapshot) throw stale();
        } else {
          yield* pruneAudience(db, now);
          snapshot = yield* db.get<Snapshot>(
            sql`select id,created,total from automation_audience_snapshots where scope=${scope} and created>${now - 1000} order by created desc limit 1`,
          );
        }
        if (!snapshot) {
          const id = randomUUID();
          yield* db.run(
            sql`insert into automation_audience_snapshots values (${id},${scope},${now},0)`,
          );
          const observed =
            op.source === "stream"
              ? sql`select v.user_id,u.login,u.name,h.lastSeenAt observed,u.role,u.is_subscribed
              from (select a.viewer,${attendanceFields} from audience_attendance a join audience_streams s on s.id=a.stream
                where a.stream=${stream!.id}) h
              join audience_viewers v on v.id=h.viewer and v.platform=${platform} and v.account_id=${accountId}
              left join observed_known_users u on u.platform=v.platform and u.account_id=v.account_id and u.user_id=v.user_id
              where h.lastSeenAt between ${since} and ${now} and h.watchMinutes>=${op.minimumMinutes} and h.messages>=${op.minimumMessages}`
              : source === "rewards"
                ? sql`
   select r.user_id,u.login,u.name,r.observed,u.role,u.is_subscribed from
   (select user_id,max(received) observed from reward_counter_observations where provider=${platform} and account_id=${accountId} and received between ${since} and ${now} group by user_id) r
   left join observed_known_users u on u.platform=${platform} and u.account_id=${accountId} and u.user_id=r.user_id`
                : sql`select user_id,login,name,last_active_at observed,role,is_subscribed from observed_known_users where platform=${platform} and account_id=${accountId} and last_active_at between ${since} and ${now}`;
          const groupFilter = groups.length
            ? sql`and not exists(select 1 from user_group_members m where m.platform=${platform} and m.user_id=q.user_id and m.group_id in ${groups.map((g) => g.id)})`
            : sql``;
          const roleFilter = roles.length
            ? sql`and label!='unknown' and label not in ${roles}`
            : sql``;
          const subFilter = op.subscribedOnly
            ? sql`and is_subscribed=1`
            : sql``;
          yield* db.run(sql`insert into automation_audience_rows
   with seen as (${observed}),people as (select *,case when user_id=${accountId} then 'broadcaster' when role=4 then 'broadcaster' when role=3 then 'moderator' when role=2 then 'vip' when role=1 then 'viewer' else 'unknown' end label from seen)
   select ${id},user_id,substr(coalesce(login,''),1,100),substr(coalesce(name,''),1,100),observed,label,is_subscribed
   from people q where length(user_id) between 1 and 200 ${groupFilter} ${roleFilter} ${subFilter} order by user_id limit 10001`);
          const total = (yield* db.get<{ n: number }>(
            sql`select count(*) n from automation_audience_rows where snapshot=${id}`,
          ))!.n;
          const usage = yield* db.get<{ n: number; total: number }>(
            sql`select count(*) n,sum(total) total from automation_audience_snapshots`,
          );
          if (
            total > 10000 ||
            (usage?.n ?? 0) > 128 ||
            (usage?.total ?? 0) + total > 150000
          )
            throw new RequestError(
              "Audience snapshot capacity reached. Narrow the time range or let older pages expire.",
              409,
            );
          yield* db.run(
            sql`update automation_audience_snapshots set total=${total} where id=${id}`,
          );
          snapshot = { id, total, created: now };
        }
        const rows = yield* db.all<Person>(
          sql`select user_id userId,login,name,observed observedAt,role,subscriber from automation_audience_rows where snapshot=${snapshot.id} and user_id>${after} order by user_id limit ${limit + 1}`,
        );
        const entries = rows
          .slice(0, limit)
          .map(({ subscriber, ...person }) => ({
            ...person,
            isSubscribed: subscriber === null ? null : !!subscriber,
          }));
        const missing = ["provider-total", "unobserved-viewers"];
        if (!account) missing.push("chat-history");
        if (source === "rewards") missing.push("unretained-redemptions");
        if (roles.length) missing.push("unknown-roles-excluded");
        if (op.subscribedOnly) missing.push("unknown-memberships-excluded");
        return {
          platform,
          accountId,
          userIds: entries.map((entry) => entry.userId),
          entries,
          nextCursor:
            rows.length > limit
              ? snapshot.id + ":" + entries.at(-1)!.userId
              : null,
          snapshot: snapshot.id,
          total: snapshot.total,
          asOf: snapshot.created,
          complete: false,
          missing,
        };
      }),
    ),
  );
}

/** Promote a fresh, complete snapshot's membership while the caller holds the
 * write transaction. A job never has to follow a cursor after writing balances. */
export function audienceRecipients(
  db: Db,
  selection: { platform: string; accountId: string; snapshot: string },
  now: number,
) {
  return workflow(
    Effect.gen(function* () {
      const { platform, accountId, snapshot } = selection;
      const row =
        yield* db.get<Snapshot>(sql`select id,created,total from automation_audience_snapshots where id=${snapshot}
      and created>${now - retention}
      and json_extract(scope,'$[0]')=${platform} and json_extract(scope,'$[1]')=${accountId}`);
      if (!row) throw stale();
      const users = yield* db.all<{ userId: string }>(
        sql`select user_id userId from automation_audience_rows where snapshot=${snapshot} order by user_id limit 10001`,
      );
      if (users.length !== row.total) throw stale();
      return { users, asOf: row.created };
    }),
  );
}
