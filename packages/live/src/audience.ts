import { setImmediate as yieldToLoop } from "node:timers/promises";
import { audienceRosterLimit } from "@stream3/contracts";
import type {
  AccountProvider,
  AudienceStats,
  AudienceHistory,
  StreamAttendance,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { sql, type SQL } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import { creditChat } from "./loyalty-chat.ts";
export { audienceSchemaSql } from "./audience-schema.ts";

export type AudienceChannel = { platform: AccountProvider; accountId: string };
export type AudienceViewer = AudienceChannel & { userId: string };
export type AudienceStream = AudienceChannel & {
  streamId: string;
  observedAt: number;
};
type ChannelState = {
  ordinal: number;
  enabled: number;
  observed_at: number | null;
  last_sample_at: number | null;
  generation: number;
};
type Stream = {
  id: number;
  stream_id: string;
  ordinal: number;
  first_live_at: number;
  last_live_at: number;
  last_sample_at: number | null;
};
const channelWhere = ({ platform, accountId }: AudienceChannel) =>
  sql`platform=${platform} and account_id=${accountId}`;
const viewerWhere = (p: AudienceViewer) =>
  sql`${channelWhere(p)} and user_id=${p.userId}`;
function channelState(db: Db, channel: AudienceChannel) {
  return db.get<ChannelState>(
    sql`select ordinal,enabled,observed_at,last_sample_at,generation from audience_channels where ${channelWhere(channel)}`,
  );
}
function openStream(db: Db, channel: AudienceChannel) {
  return db.get<Stream>(
    sql`select id,stream_id,ordinal,first_live_at,last_live_at,last_sample_at from audience_streams where ${channelWhere(channel)} and ended_at is null`,
  );
}
// A tracking pause keeps attendance open but revokes the last live observation.
function observedStream(db: Db, channel: AudienceChannel, state: ChannelState) {
  return state.observed_at === null
    ? Effect.succeed(undefined)
    : openStream(db, channel);
}

export function audienceTracking(db: Db, channel: AudienceChannel) {
  return workflow(
    channelState(db, channel).pipe(Effect.map((row) => row?.enabled === 1)),
  );
}
export function setAudienceTracking(
  db: Db,
  channel: AudienceChannel,
  enabled: boolean,
) {
  return workflow(
    db
      .run(sql`insert into audience_channels(platform,account_id,enabled) values (${channel.platform},${channel.accountId},${Number(enabled)})
    on conflict(platform,account_id) do update set enabled=excluded.enabled,generation=generation+1,observed_at=null,last_error=null
    where enabled!=excluded.enabled`)
      .pipe(Effect.asVoid),
  );
}

export function getChannelOrdinal(db: Db, channel: AudienceChannel) {
  return workflow(
    channelState(db, channel).pipe(Effect.map((row) => row?.ordinal ?? 0)),
  );
}

export function getAudienceStatus(db: Db, channel: AudienceChannel) {
  return workflow(
    Effect.gen(function* () {
      const row = yield* db.get<{
        enabled: number;
        streamId: string | null;
        lastSampleAt: number | null;
        lastError: string | null;
      }>(sql`
      select enabled,stream_id as streamId,c.last_sample_at as lastSampleAt,last_error as lastError from audience_channels c
      left join audience_streams s on s.platform=c.platform and s.account_id=c.account_id and s.ended_at is null and c.observed_at is not null
      where c.platform=${channel.platform} and c.account_id=${channel.accountId}`);
      return {
        enabled: row?.enabled === 1,
        streamId: row?.enabled ? row.streamId : null,
        lastSampleAt: row?.lastSampleAt ?? null,
        lastError: row?.lastError ?? null,
      };
    }),
  );
}

// The most recent range at a boundary carries the exact total at entry.
// Leave, later stream, and rule activation boundaries therefore require no viewer sweep.
function prefix(viewer: SQL, at?: number) {
  const end = at ?? Number.MAX_SAFE_INTEGER;
  return sql`coalesce((select r.prior + min(coalesce(r.through,s.ordinal),${end}) - r.joined
    from audience_ranges r join audience_streams s on s.id=r.stream
    where r.viewer=${viewer} and r.joined<${end} order by r.joined desc limit 1),0)`;
}

export function getWatchMinutes(
  db: Db,
  p: AudienceViewer & { from: number; to?: number },
) {
  return workflow(
    Effect.gen(function* () {
      const row = yield* db.get<{
        minutes: number;
      }>(sql`select ${prefix(sql`v.id`, p.to)}-${prefix(sql`v.id`, p.from)} as minutes
      from audience_viewers v where ${viewerWhere(p)}`);
      return Math.max(0, row?.minutes ?? 0);
    }),
  );
}
export const attendanceFields = sql`s.stream_id as streamId,
  a.watch_minutes+case when a.joined is null then 0 else s.ordinal-a.joined end as watchMinutes,
  a.messages,a.first_seen_at as firstSeenAt,
  case when a.joined is null then a.last_seen_at else max(a.last_seen_at,s.last_sample_at) end as lastSeenAt,
  a.first_chat_at as firstChatAt,a.last_chat_at as lastChatAt`;

export function getAudienceStats(db: Db, p: AudienceViewer) {
  return workflow(
    // Take one snapshot so a concurrent observation cannot make stream totals
    // appear larger than the lifetime totals returned alongside them.
    db.transaction(() =>
      Effect.gen(function* () {
        const viewer = yield* db.get<
          AudienceStats["lifetime"] & { id: number }
        >(sql`
      select v.id,${prefix(sql`v.id`)} as watchMinutes,messages,streams_attended as streamsAttended,
        first_seen_at as firstSeenAt,first_chat_at as firstChatAt,last_chat_at as lastChatAt,
        max(v.last_seen_at,coalesce((select case when r.through is null then s.last_sample_at end from audience_ranges r join audience_streams s on s.id=r.stream
          where r.viewer=v.id order by r.joined desc limit 1),0)) as lastSeenAt
      from audience_viewers v where ${viewerWhere(p)}`);
        if (!viewer)
          return {
            lifetime: {
              watchMinutes: 0,
              messages: 0,
              streamsAttended: 0,
              firstSeenAt: null,
              lastSeenAt: null,
              firstChatAt: null,
              lastChatAt: null,
            },
            currentStream: null,
          } satisfies AudienceStats;
        const { id, ...lifetime } = viewer;
        const currentStream = yield* db.get<StreamAttendance>(sql`
      select ${attendanceFields} from audience_streams s join audience_attendance a on a.stream=s.id
      join audience_channels c on c.platform=s.platform and c.account_id=s.account_id
      where s.platform=${p.platform} and s.account_id=${p.accountId} and s.ended_at is null and a.viewer=${id} and c.enabled=1 and c.observed_at is not null`);
        return {
          lifetime,
          currentStream: currentStream ?? null,
        } satisfies AudienceStats;
      }),
    ),
  );
}

export function audienceHistory(
  db: Db,
  p: AudienceViewer & { cursor?: number; limit?: number },
) {
  return workflow(
    Effect.gen(function* () {
      const limit = Math.min(50, Math.max(1, p.limit ?? 20));
      const rows = yield* db.all<StreamAttendance & { session: number }>(sql`
      select a.stream as session,${attendanceFields} from audience_attendance a join audience_streams s on s.id=a.stream
      where a.viewer=(select id from audience_viewers where ${viewerWhere(p)}) and a.stream<${p.cursor ?? Number.MAX_SAFE_INTEGER}
      order by a.stream desc limit ${limit + 1}`);
      const entries = rows
        .slice(0, limit)
        .map(({ session: _, ...entry }) => entry);
      return {
        entries,
        nextCursor: rows.length > limit ? rows[limit - 1].session : null,
      } satisfies AudienceHistory;
    }),
  );
}

/** Runs inside metric admission. YouTube can reselect a still-live video.
 * Other providers cannot reopen a completed stream with a late sample. */
export const observeAudienceStream = Effect.fn(function* (
  db: Db,
  input: AudienceChannel & { streamId: string | null; observedAt: number },
  state?: ChannelState,
) {
  const channel = state ?? (yield* channelState(db, input));
  const { streamId, observedAt } = input;
  if (!channel?.enabled || (channel.observed_at ?? -1) > observedAt) return;
  const active = yield* openStream(db, input);
  if (
    channel.observed_at === null &&
    active &&
    observedAt <= active.last_live_at
  )
    return;
  if (
    streamId &&
    input.platform !== "youtube" &&
    active?.stream_id !== streamId &&
    (yield* db.get(
      sql`select 1 from audience_streams where ${channelWhere(input)} and stream_id=${streamId}`,
    ))
  )
    return;
  yield* db.run(
    sql`update audience_channels set observed_at=${observedAt} where ${channelWhere(input)}`,
  );
  if (active && active.stream_id !== streamId)
    yield* db.run(
      sql`update audience_streams set ended_at=${observedAt} where id=${active.id}`,
    );
  if (!streamId) return;
  // Keep the attendance row, but exclude delayed chats from a gap in selection.
  const firstLiveAt =
    active?.stream_id === streamId && channel.observed_at !== null
      ? active.first_live_at
      : observedAt;
  return yield* db.get<Stream>(sql`insert into audience_streams(platform,account_id,stream_id,first_live_at,last_live_at,ordinal)
    values(${input.platform},${input.accountId},${streamId},${firstLiveAt},${observedAt},${channel.ordinal})
    on conflict(platform,account_id,stream_id) do update set ended_at=null,first_live_at=excluded.first_live_at,last_live_at=excluded.last_live_at
    returning id,stream_id,ordinal,first_live_at,last_live_at,last_sample_at`);
});

/** Revoke the old selection in the source transaction, even if its last poll's clock ran ahead. */
export const deselectAudienceVideo = Effect.fn(function* (
  db: Db,
  accountId: string,
  changedAt: number,
) {
  const channel = { platform: "youtube", accountId } as const;
  const state = yield* channelState(db, channel);
  if (!state?.enabled) return;
  yield* observeAudienceStream(
    db,
    {
      ...channel,
      streamId: null,
      observedAt: Math.max(changedAt, state.observed_at ?? 0),
    },
    state,
  );
});

export function endAudienceStream(db: Db, input: AudienceStream) {
  return workflow(
    db.transaction(() =>
      Effect.gen(function* () {
        const active = yield* openStream(db, input);
        if (active?.stream_id === input.streamId)
          yield* observeAudienceStream(db, { ...input, streamId: null });
      }),
    ),
  );
}

// One complete roster per Live owner. A mismatching stream/sample invalidates it;
// authoritative state is always restorable from SQLite. Never cache outside commit.
type Roster = { stream: number; ordinal: number; users: ReadonlySet<string> };
const rosters = new WeakMap<Db, Roster>();
// A large join (initial capture, raid, recovery) should not block the Live event
// loop. Keep one atomic transaction but yield between bounded native statements.
const batchSize = 1000;
const yieldBatch = Effect.promise(() => yieldToLoop());

const restoreRoster = Effect.fn(function* (db: Db, stream: Stream) {
  const users = new Set<string>();
  if (stream.last_sample_at === null) return users;
  let after = 0;
  for (;;) {
    const rows = yield* db.all<{ viewer: number; user_id: string }>(sql`
      select a.viewer,v.user_id from audience_attendance a join audience_viewers v on v.id=a.viewer
      where a.stream=${stream.id} and a.joined is not null and a.viewer>${after}
      order by a.viewer limit ${batchSize}`);
    for (const row of rows) users.add(row.user_id);
    if (rows.length < batchSize) return users;
    after = rows[rows.length - 1].viewer;
    yield* yieldBatch;
  }
});

export function recordPresence(
  db: Db,
  input: AudienceStream & {
    userIds: readonly string[];
    isCurrent?: () => boolean;
    generation?: number;
  },
) {
  return workflow(
    Effect.gen(function* () {
      if (
        input.platform !== "twitch" ||
        !Number.isSafeInteger(input.observedAt) ||
        input.observedAt < 0 ||
        !input.streamId ||
        input.streamId.length > 512 ||
        input.userIds.length > audienceRosterLimit ||
        input.userIds.some((id) => !id || id.length > 200)
      )
        throw new RequestError(
          "Invalid or incomplete audience observation.",
          422,
        );
      const incoming = new Set(input.userIds);
      const commit = yield* db.transaction(() =>
        Effect.gen(function* () {
          const state = yield* channelState(db, input);
          const now = input.observedAt;
          if (
            !state?.enabled ||
            (input.generation !== undefined &&
              input.generation !== state.generation) ||
            input.isCurrent?.() === false ||
            Math.floor((state.last_sample_at ?? -60000) / 60000) >=
              Math.floor(now / 60000)
          )
            return;
          const stream = yield* input.generation === undefined
            ? observeAudienceStream(db, input, state)
            : observedStream(db, input, state);
          if (
            !stream ||
            stream.stream_id !== input.streamId ||
            stream.first_live_at > now ||
            now - stream.last_live_at > 120000
          )
            return;
          const prior = rosters.get(db);
          const previous =
            prior?.stream === stream.id && prior.ordinal === state.ordinal
              ? prior.users
              : yield* restoreRoster(db, stream);
          if (incoming.size >= batchSize) yield* yieldBatch;
          const arrivals = [...incoming].filter((id) => !previous.has(id));
          const departures = [...previous].filter((id) => !incoming.has(id));
          const { platform, accountId } = input;
          const ordinal = state.ordinal;
          for (
            let offset = 0;
            offset < departures.length;
            offset += batchSize
          ) {
            yield* yieldBatch;
            const leaving = sql`select id from audience_viewers where ${channelWhere(input)}
          and user_id in(select value from json_each(${JSON.stringify(departures.slice(offset, offset + batchSize))}))`;
            yield* db.run(sql`update audience_ranges set through=${ordinal} where (viewer,joined) in
          (select viewer,joined from audience_attendance where stream=${stream.id} and viewer in (${leaving}))`);
            yield* db.run(sql`update audience_attendance set watch_minutes=watch_minutes+${ordinal}-joined,joined=null,
          last_seen_at=max(last_seen_at,${stream.last_sample_at}) where stream=${stream.id} and viewer in (${leaving})`);
            yield* db.run(
              sql`update audience_viewers set last_seen_at=max(last_seen_at,${stream.last_sample_at}) where id in(${leaving})`,
            );
          }
          for (let offset = 0; offset < arrivals.length; offset += batchSize) {
            yield* yieldBatch;
            const ids = JSON.stringify(
              arrivals.slice(offset, offset + batchSize),
            );
            const joining = sql`select id from audience_viewers where ${channelWhere(input)}
          and user_id in(select value from json_each(${ids}))`;
            yield* db.run(sql`insert into audience_viewers(platform,account_id,user_id,first_seen_at,last_seen_at)
          select ${platform},${accountId},value,${now},${now} from json_each(${ids}) where true
          on conflict(platform,account_id,user_id) do update set last_seen_at=max(last_seen_at,excluded.last_seen_at)`);
            yield* db.run(sql`update audience_viewers set streams_attended=streams_attended+1 where id in(${joining})
          and not exists(select 1 from audience_attendance a where a.stream=${stream.id} and a.viewer=audience_viewers.id)`);
            yield* db.run(sql`insert into audience_attendance(stream,viewer,first_seen_at,last_seen_at,joined)
          select ${stream.id},id,${now},${now},${ordinal} from (${joining}) where true
          on conflict(stream,viewer) do update set joined=excluded.joined,last_seen_at=max(last_seen_at,excluded.last_seen_at)`);
            yield* db.run(sql`insert into audience_ranges(viewer,joined,stream,prior)
          select v.id,${ordinal},${stream.id},${prefix(sql`v.id`, ordinal)} from (${joining}) v`);
          }
          yield* db.run(
            sql`update audience_streams set last_sample_at=${now},ordinal=ordinal+1 where id=${stream.id}`,
          );
          yield* db.run(
            sql`update audience_channels set last_sample_at=${now},ordinal=ordinal+1,last_error=null where ${channelWhere(input)}`,
          );
          if (input.isCurrent?.() === false)
            throw new RequestError(
              "Audience account changed before commit.",
              409,
            );
          return { stream: stream.id, ordinal: ordinal + 1, users: incoming };
        }),
      );
      if (commit) rosters.set(db, commit);
      return !!commit;
    }),
  );
}

/** Called once for a new authenticated message inside its journal transaction.
 * Command and rich-chat projections of the same origin share this credit. */
export function recordAudienceChat(
  db: Db,
  input: AudienceViewer & {
    observedAt: number;
    isCommand: boolean;
    broadcastId?: string;
  },
) {
  return workflow(
    Effect.gen(function* () {
      const state = yield* channelState(db, input);
      if (!state?.enabled) return;
      const { platform, accountId, userId, observedAt: at } = input;
      const stream = yield* observedStream(db, input, state);
      const live =
        stream &&
        (platform !== "youtube" || stream.stream_id === input.broadcastId) &&
        stream.first_live_at <= at &&
        at - stream.last_live_at <= 120000
          ? stream
          : undefined;
      const row = yield* db.get<{
        id: number;
      }>(sql`insert into audience_viewers(platform,account_id,user_id,first_seen_at,last_seen_at,first_chat_at,last_chat_at,messages)
      values(${platform},${accountId},${userId},${at},${at},${at},${at},1)
      on conflict(platform,account_id,user_id) do update set messages=messages+1,first_seen_at=min(first_seen_at,excluded.first_seen_at),
      last_seen_at=max(last_seen_at,excluded.last_seen_at),first_chat_at=min(coalesce(first_chat_at,${at}),${at}),last_chat_at=max(coalesce(last_chat_at,${at}),${at}) returning id`);
      if (live && row) {
        const seen = yield* db.get(
          sql`select 1 from audience_attendance where stream=${live.id} and viewer=${row.id}`,
        );
        if (!seen)
          yield* db.run(
            sql`update audience_viewers set streams_attended=streams_attended+1 where id=${row.id}`,
          );
        yield* db.run(sql`insert into audience_attendance(stream,viewer,first_seen_at,last_seen_at,first_chat_at,last_chat_at,messages)
        values(${live.id},${row.id},${at},${at},${at},${at},1)
        on conflict(stream,viewer) do update set messages=messages+1,first_seen_at=min(first_seen_at,${at}),last_seen_at=max(last_seen_at,${at}),
        first_chat_at=min(coalesce(first_chat_at,${at}),${at}),last_chat_at=max(coalesce(last_chat_at,${at}),${at})`);
      }
      yield* creditChat(db, { ...input, isLive: !!live });
    }),
  );
}

// Resolve the stream before network I/O so that a delayed page cannot be attributed
// to the next broadcaster, session, or tracking enrollment.
export function audienceCapture(
  db: Db,
  channel: AudienceChannel,
  wall: number,
) {
  return workflow(
    Effect.gen(function* () {
      const state = yield* channelState(db, channel);
      if (!state?.enabled) return;
      const stream = yield* observedStream(db, channel, state);
      if (
        !stream ||
        stream.last_live_at > wall ||
        wall - stream.last_live_at > 120000
      )
        return;
      return { generation: state.generation, streamId: stream.stream_id };
    }),
  );
}
export function reportAudienceError(
  db: Db,
  channel: AudienceChannel,
  generation: number,
  message: string,
) {
  return workflow(
    db
      .run(sql`update audience_channels set last_error=${message}
    where ${channelWhere(channel)} and generation=${generation} and enabled=1`)
      .pipe(Effect.asVoid),
  );
}
