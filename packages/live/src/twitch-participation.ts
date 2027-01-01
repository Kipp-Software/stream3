import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import {
  twitchKnownAccountLimit,
  twitchKnownUserLimit,
  type Activity,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

const retention = 48 * 3600 * 1000;

// Called only by primary Twitch event admission, in its existing transaction.
// Chat stays in observed_known_users. No extra write on the chat path.
export function observeTwitchParticipation(
  db: Db,
  accountId: string,
  activity: Activity,
  now: number,
) {
  return Effect.gen(function* () {
    if (
      activity.test ||
      activity.origin !== "live" ||
      activity.platform !== "twitch" ||
      activity.channelId !== accountId ||
      activity.sourceId !== "twitch"
    )
      return;
    const at = Date.parse(activity.createdAt);
    if (!Number.isSafeInteger(at) || at < now - retention) return;
    if (
      activity.type === "stream_online" ||
      activity.type === "stream_offline"
    ) {
      yield* db.run(
        sql`delete from twitch_participation where boundary<${now - retention}`,
      );
      const updated = yield* db.get<{ account_id: string }>(sql`
      insert into twitch_participation(account_id,boundary,online) values(${accountId},${at},${activity.type === "stream_online" ? 1 : 0})
      on conflict(account_id) do update set boundary=excluded.boundary,online=excluded.online,total=0,overflow=0
      where excluded.boundary>boundary returning account_id`);
      if (!updated) return;
      yield* db.run(
        sql`delete from twitch_participants where account_id=${accountId}`,
      );
      yield* db.run(
        sql`delete from twitch_participation where account_id in (select account_id from twitch_participation order by boundary desc,account_id limit -1 offset ${twitchKnownAccountLimit})`,
      );
      return;
    }
    if (
      !["subscription", "resub", "gift", "reward", "cheer"].includes(
        activity.type,
      ) ||
      activity.providerType?.endsWith(".update") ||
      activity.anonymous ||
      activity.actor?.provider !== "twitch"
    )
      return;
    const id = activity.actor.userId;
    if (!id) return;
    const inserted = yield* db.get<{ user_id: string }>(sql`
    insert or ignore into twitch_participants(account_id,user_id)
    select account_id,${id} from twitch_participation where account_id=${accountId} and online=1 and overflow=0 and boundary between ${now - retention} and ${at} and total<${twitchKnownUserLimit}
    returning user_id`);
    if (inserted) {
      yield* db.run(
        sql`update twitch_participation set total=total+1 where account_id=${accountId}`,
      );
    } else {
      yield* db.run(
        sql`update twitch_participation set overflow=1 where account_id=${accountId} and online=1 and boundary<=${at} and total>=${twitchKnownUserLimit} and not exists(select 1 from twitch_participants where account_id=${accountId} and user_id=${id})`,
      );
    }
  });
}

export function twitchParticipants(db: Db, accountId: string, now: number) {
  return db.transaction(() =>
    Effect.gen(function* () {
      const state = yield* db.get<{ boundary: number; overflow: number }>(
        sql`select boundary,overflow from twitch_participation where account_id=${accountId} and online=1 and boundary between ${now - retention} and ${now}`,
      );
      if (!state)
        throw new RequestError(
          "Active viewer selection needs an observed Twitch stream start. Enable Twitch events before going live.",
          409,
        );
      if (state.overflow)
        throw new RequestError(
          "This stream exceeded the participation limit. No viewers were drawn.",
          409,
        );
      const ids = yield* db.all<{ user_id: string }>(sql`
   select user_id from twitch_participants where account_id=${accountId}
   union all select user_id from observed_known_users where platform='twitch' and account_id=${accountId} and last_active_at between ${state.boundary} and ${now}`);
      return new Set(ids.map((row) => row.user_id));
    }),
  );
}
