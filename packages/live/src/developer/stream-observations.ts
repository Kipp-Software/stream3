import { snapshotRevision } from "@stream3/contracts";
import type {
  DeveloperAutomationEventGrant,
  DeveloperAutomationEventId,
  DeveloperEvent,
  StreamSnapshot,
} from "@stream3/contracts";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import { RequestError } from "@stream3/workflows/errors";

type DB = EffectSQLiteNodeDatabase;
type Fact = Pick<
  StreamSnapshot,
  "provider" | "sessionId" | "state" | "audience" | "activeChat" | "visibility"
>;
const observations = sqliteTable(
  "developer_stream_observations",
  {
    sequence: integer().primaryKey(),
    accountId: text("account_id").notNull(),
    event: text().$type<DeveloperAutomationEventId>().notNull(),
    observedAt: integer("observed_at").notNull(),
    facts: text({ mode: "json" }).$type<Fact>().notNull(),
  },
  (t) => [unique().on(t.accountId, t.event)],
);

const transitions = {
  twitch: ["twitch:stream_online", "twitch:stream_offline"],
  kick: ["kick:stream_online", "kick:stream_offline"],
  youtube: [
    "youtube:stream3.youtube.broadcast_started",
    "youtube:stream3.youtube.broadcast_ended",
  ],
} as const satisfies Record<
  StreamSnapshot["provider"],
  readonly DeveloperAutomationEventId[]
>;
const supported = new Set<DeveloperAutomationEventId>([
  ...Object.values(transitions).flat(),
  "twitch:stream3.twitch.present_viewers",
  "kick:stream3.kick.present_viewers",
  "youtube:stream3.youtube.present_viewers",
  "twitch:stream3.twitch.viewer_count.updated",
  "kick:stream3.kick.viewer_count.updated",
]);
const horizon = 24 * 60 * 60 * 1000;
export const hasStreamAccess = (
  rules: readonly DeveloperAutomationEventGrant[],
) =>
  rules.some(
    (rule) => supported.has(rule.event) && rule.resource.type === "account",
  );
const at = (raw: unknown, fallback: number) => {
  const parsed = typeof raw === "string" ? Date.parse(raw) : raw;
  return typeof parsed === "number" &&
    Number.isSafeInteger(parsed) &&
    parsed > 0
    ? Math.min(fallback, parsed)
    : fallback;
};
const count = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
const identifier = (value: unknown) =>
  typeof value === "string" && value.length > 0 && value.length <= 200
    ? value
    : null;

/** Store only the latest bounded facts, never viewer lists, display names or raw bodies.
 * The event owner calls this after duplicate rejection in the same transaction. */
export const recordStreamObservation = (
  db: DB,
  event: Extract<DeveloperEvent, { type: "automation.event" }>,
  sequence: number,
) =>
  Effect.gen(function* () {
    const { event: id, resource } = event.data;
    if (!supported.has(id) || resource.type !== "account") return;
    const fields: Readonly<Record<string, unknown>> = event.data.fields;
    if (fields.isTest === true) return;
    const provider = id.startsWith("twitch:")
      ? "twitch"
      : id.startsWith("kick:")
        ? "kick"
        : "youtube";
    const [on, off] = transitions[provider];
    const presence = id.endsWith(".present_viewers");
    const observedAt = at(fields.observed_at, event.occurredAt);
    const facts: Fact = {
      provider,
      visibility: null,
      sessionId: null,
      state: "unknown",
      audience: null,
      activeChat: null,
    };
    if (id === on || id === off) {
      facts.state = id === on ? "live" : "offline";
      const visibility = fields["broadcast.privacy"];
      if (
        visibility === "public" ||
        visibility === "private" ||
        visibility === "unlisted"
      )
        facts.visibility = visibility;
      facts.sessionId = identifier(fields.stream_id ?? fields.broadcastId);
    } else if (presence) {
      if (
        fields.live_status === "available" &&
        typeof fields.isLive === "boolean"
      )
        facts.state = fields.isLive ? "live" : "offline";
      const chat = count(fields.active_chat_count);
      if (chat !== null)
        facts.activeChat = {
          count: chat,
          observedAt,
          withinMinutes: count(fields.within_minutes),
        };
      facts.sessionId = identifier(fields.broadcastId);
    }
    const viewers =
      presence && fields.viewer_count_status !== "available"
        ? null
        : count(fields.viewer_count ?? fields.viewerCount);
    if (viewers !== null)
      facts.audience = {
        count: viewers,
        observedAt: at(fields.viewer_count_observed_at, observedAt),
      };
    // Delivery order can differ from broadcast order, especially after a
    // reconnect. A late start for a previous session must not make it live.
    const eventTime = presence
      ? fields.live_observed_at
      : id === on
        ? (fields.actual_start_time ?? fields.started_at ?? fields.startedAt)
        : id === off
          ? (fields.actual_end_time ?? fields.ended_at ?? fields.endedAt)
          : undefined;
    const stamp = at(eventTime, observedAt);
    yield* db
      .insert(observations)
      .values({
        event: id,
        accountId: resource.accountId,
        sequence,
        observedAt: stamp,
        facts,
      })
      .onConflictDoUpdate({
        target: [observations.accountId, observations.event],
        set: { sequence, observedAt: stamp, facts },
        setWhere: sql`${observations.observedAt} <= ${stamp}`,
      });
    yield* db
      .delete(observations)
      .where(
        sql`${observations.observedAt} < ${Date.now() - horizon} OR ${observations.sequence} IN (SELECT sequence FROM developer_stream_observations ORDER BY sequence DESC LIMIT -1 OFFSET 256)`,
      );
  });

export const readStreamObservations = (
  db: DB,
  rules: readonly DeveloperAutomationEventGrant[],
  selectedAccount?: string,
) =>
  Effect.gen(function* () {
    if (!hasStreamAccess(rules))
      throw new RequestError("No stream observation grant", 403);
    const accounts = new Map<string, StreamSnapshot>();
    const facts = yield* db
      .select()
      .from(observations)
      .where(
        and(
          gt(observations.observedAt, Date.now() - horizon),
          selectedAccount === undefined
            ? undefined
            : eq(observations.accountId, selectedAccount),
        ),
      )
      .orderBy(asc(observations.observedAt), asc(observations.sequence));
    for (const { accountId, event, observedAt, facts: f } of facts) {
      const allows = (id: DeveloperAutomationEventId) =>
        rules.some(
          (rule) =>
            rule.resource.type === "account" &&
            rule.resource.accountId === accountId &&
            rule.event === id,
        );
      if (!allows(event)) continue;
      const lifecycle = transitions[f.provider];
      if (
        (lifecycle[0] === event || lifecycle[1] === event) &&
        !lifecycle.every(allows)
      )
        continue;
      const identity = f.provider + ":" + accountId;
      const current: StreamSnapshot = accounts.get(identity) ?? {
        provider: f.provider,
        accountId,
        state: "unknown",
        visibility: null,
        sessionId: null,
        observedAt: null,
        audience: null,
        activeChat: null,
      };
      if (f.state !== "unknown") {
        if (
          f.state === "offline" &&
          current.sessionId &&
          f.sessionId &&
          current.sessionId !== f.sessionId
        )
          continue;
        if (
          f.state === "offline" ||
          (event === lifecycle[0] && !f.sessionId) ||
          (f.sessionId && f.sessionId !== current.sessionId)
        ) {
          current.audience = null;
          current.activeChat = null;
          current.visibility = null;
        }
        current.state = f.state;
        if (f.visibility) current.visibility = f.visibility;
        current.observedAt = observedAt;
        current.sessionId =
          f.state === "live" ? (f.sessionId ?? current.sessionId) : null;
      }
      if (f.activeChat) current.activeChat = f.activeChat;
      if (
        f.audience &&
        current.state !== "offline" &&
        (!current.audience ||
          current.audience.observedAt <= f.audience.observedAt)
      )
        current.audience = f.audience;
      accounts.set(identity, current);
    }
    return [...accounts.values()];
  });

/** The operation grant is bound to one connected account. Read only its normalized observations. */
export const readBroadcastSnapshot = (
  db: DB,
  provider: StreamSnapshot["provider"],
  accountId: string,
) =>
  Effect.gen(function* () {
    const rules: DeveloperAutomationEventGrant[] = [];
    for (const event of supported)
      if (event.startsWith(provider + ":"))
        rules.push({ event, resource: { type: "account", accountId } });
    const [observed] = yield* readStreamObservations(db, rules, accountId);
    const snapshot: StreamSnapshot = observed ?? {
      provider,
      accountId,
      state: "unknown",
      sessionId: null,
      visibility: null,
      audience: null,
      activeChat: null,
      observedAt: null,
    };
    return { ...snapshot, revision: snapshotRevision(snapshot) };
  });
