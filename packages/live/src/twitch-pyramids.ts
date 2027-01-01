import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { createHash } from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  AutomationInputSchema,
  TwitchPyramidStateSchema,
  TwitchPyramidConfigureSchema,
  TwitchPyramidRowSchema,
  TwitchPyramidBrokenFieldsSchema,
  TwitchPyramidSuccessFieldsSchema,
  twitchPyramidAccountLimit,
  twitchPyramidUserLimit,
  twitchPyramidAttemptLifetimeMs,
  twitchPyramidEvents,
  type TwitchPyramidConfigure,
  type TwitchPyramidRow,
  type TwitchConnectionProfile,
  type TwitchChatMessageOriginFields,
  type AutomationInput,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import { TwitchPyramidAdmissionError } from "./twitch-pyramid-error.ts";
import { twitchPyramidAccounts, twitchPyramidUsers } from "./event-schema.ts";

export type TwitchPyramidObservation = {
  readonly row: TwitchPyramidRow;
  readonly incarnation: string;
  readonly settingsRevision: number;
  readonly isCurrent: () => boolean;
  readonly profile: TwitchConnectionProfile;
};
const safe = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const text = (maximum: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maximum));
const AttemptSchema = Schema.Struct({
  incarnation: text(200),
  settingsRevision: safe,
  startedAt: safe,
  emote: TwitchPyramidRowSchema,
  owner: Schema.Struct({ id: text(512), login: text(100), name: text(200) }),
  lastWidth: safe,
  peak: safe,
  direction: Schema.Literals(["up", "down"]),
}).check(
  Schema.makeFilter(
    (value) =>
      value.emote.kind === "row" &&
      value.lastWidth >= 1 &&
      value.lastWidth <= value.peak &&
      value.peak <= 100,
  ),
);
type Attempt = typeof AttemptSchema.Type;
function fence(current: () => boolean) {
  if (!current())
    throw new RequestError(
      "Twitch pyramid account or request changed. Refresh before trying again.",
      409,
    );
}
export const readTwitchPyramid = (
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  current: () => boolean = () => true,
) =>
  Effect.gen(function* () {
    fence(current);
    const row = yield* db
      .select()
      .from(twitchPyramidAccounts)
      .where(eq(twitchPyramidAccounts.accountId, accountId))
      .get();
    fence(current);
    if (!row) return undefined;
    const state = Schema.decodeUnknownSync(TwitchPyramidStateSchema)(row.json);
    if (state.accountId !== accountId)
      throw new RequestError(
        "Stored pyramid settings do not match this account.",
        409,
      );
    return Object.freeze(state);
  });
export const configureTwitchPyramid = (
  db: EffectSQLiteNodeDatabase,
  value: TwitchPyramidConfigure,
  current: () => boolean,
) =>
  Effect.gen(function* () {
    const input = Schema.decodeUnknownSync(TwitchPyramidConfigureSchema)(
      structuredClone(value),
    );
    const prior = yield* readTwitchPyramid(db, input.accountId, current);
    if ((prior?.settingsRevision ?? null) !== input.expectedSettingsRevision)
      throw new RequestError(
        "Pyramid settings changed. Refresh before saving.",
        409,
      );
    if (
      !prior &&
      ((yield* db.select({ n: count() }).from(twitchPyramidAccounts).get())
        ?.n ?? 0) >= twitchPyramidAccountLimit
    )
      throw new RequestError(
        "Pyramid account limit reached (32). Existing settings and counts are retained; use a previously tracked account.",
        409,
      );
    if (
      prior &&
      prior.enabled === input.enabled &&
      prior.minimumWidth === input.minimumWidth &&
      prior.sharedChatParticipation === input.sharedChatParticipation
    )
      return prior;
    if (prior?.settingsRevision === Number.MAX_SAFE_INTEGER)
      throw new RequestError("Pyramid settings revision range exhausted.", 409);
    const state = Schema.decodeUnknownSync(TwitchPyramidStateSchema)({
      ...input,
      settingsRevision: (prior?.settingsRevision ?? 0) + 1,
    });
    yield* db
      .insert(twitchPyramidAccounts)
      .values({ accountId: input.accountId, json: state, attempt: null })
      .onConflictDoUpdate({
        target: twitchPyramidAccounts.accountId,
        set: { json: state, attempt: null },
      });
    fence(current);
    return Object.freeze(state);
  });

/** The authenticated raw origin transaction owns attempt, counts and source intent. */
export const observeTwitchPyramid = (
  db: EffectSQLiteNodeDatabase,
  origin: AutomationInput,
  fields: TwitchChatMessageOriginFields,
  observedAt: number,
  observation: TwitchPyramidObservation,
  now = Date.now(),
) =>
  Effect.gen(function* () {
    const accountId = fields.broadcaster_user_id;
    const row = yield* db
      .select()
      .from(twitchPyramidAccounts)
      .where(eq(twitchPyramidAccounts.accountId, accountId))
      .get();
    if (!row) return { applied: false } as const;
    const settings = Schema.decodeUnknownSync(TwitchPyramidStateSchema)(
      row.json,
    );
    let attempt =
      row.attempt == null
        ? undefined
        : Schema.decodeUnknownSync(AttemptSchema)(row.attempt);
    const clear = () =>
      db
        .update(twitchPyramidAccounts)
        .set({ attempt: null })
        .where(eq(twitchPyramidAccounts.accountId, accountId));
    if (
      !observation.isCurrent() ||
      settings.settingsRevision !== observation.settingsRevision ||
      !settings.enabled
    ) {
      if (
        attempt?.incarnation === observation.incarnation &&
        attempt.settingsRevision === observation.settingsRevision
      )
        yield* clear();
      return { applied: false } as const;
    }
    if (
      fields.source_broadcaster_user_id &&
      fields.source_broadcaster_user_id !== accountId &&
      !settings.sharedChatParticipation
    )
      return { applied: false } as const;
    if (
      attempt &&
      (attempt.incarnation !== observation.incarnation ||
        attempt.settingsRevision !== settings.settingsRevision ||
        now - attempt.startedAt >= twitchPyramidAttemptLifetimeMs ||
        now < attempt.startedAt)
    )
      attempt = undefined;
    const selected = observation.row;
    const owner = {
      id: fields.chatter_user_id,
      login: fields.chatter_user_login,
      name: fields.chatter_user_name,
    };
    const seed = (): Attempt | undefined =>
      selected.kind === "row" && selected.width === 1
        ? {
            incarnation: observation.incarnation,
            settingsRevision: settings.settingsRevision,
            startedAt: now,
            emote: selected,
            owner,
            lastWidth: 1,
            peak: 1,
            direction: "up",
          }
        : undefined;
    let outcome: "broken" | "success" | undefined;
    const prior = attempt;
    if (selected.kind === "unknown") attempt = undefined;
    else if (!attempt) attempt = seed();
    else {
      const same =
        selected.kind === "row" &&
        attempt.emote.kind === "row" &&
        selected.provider === attempt.emote.provider &&
        selected.emoteId === attempt.emote.emoteId &&
        selected.emoteName === attempt.emote.emoteName &&
        owner.id === attempt.owner.id;
      if (
        same &&
        selected.kind === "row" &&
        attempt.direction === "up" &&
        selected.width === attempt.lastWidth + 1
      )
        attempt = {
          ...attempt,
          lastWidth: selected.width,
          peak: selected.width,
        };
      else if (
        same &&
        selected.kind === "row" &&
        selected.width === attempt.lastWidth - 1
      ) {
        if (selected.width === 1) {
          if (attempt.peak >= settings.minimumWidth) outcome = "success";
          attempt = undefined;
        } else
          attempt = {
            ...attempt,
            direction: "down",
            lastWidth: selected.width,
          };
      } else {
        if (attempt.peak >= settings.minimumWidth) outcome = "broken";
        attempt = seed();
      }
    }
    let source: AutomationInput | undefined;
    if (outcome && prior && prior.emote.kind === "row") {
      const key = and(
        eq(twitchPyramidUsers.accountId, accountId),
        eq(twitchPyramidUsers.userId, owner.id),
      );
      const previous = yield* db
        .select()
        .from(twitchPyramidUsers)
        .where(key)
        .get();
      if (
        !previous &&
        ((yield* db.select({ n: count() }).from(twitchPyramidUsers).get())?.n ??
          0) >= twitchPyramidUserLimit
      )
        throw new TwitchPyramidAdmissionError(
          "capacity",
          "Pyramid user count capacity reached (10000 total). Counts are retained; disable Pyramid recognition to continue chat without this observation.",
        );
      const successes = previous?.successes ?? 0,
        broken = previous?.broken ?? 0;
      if (
        !Number.isSafeInteger(successes) ||
        successes < 0 ||
        !Number.isSafeInteger(broken) ||
        broken < 0 ||
        (outcome === "success" ? successes : broken) === Number.MAX_SAFE_INTEGER
      )
        throw new TwitchPyramidAdmissionError(
          "range",
          "Pyramid count range exhausted; this observation was not admitted.",
        );
      const next = {
        accountId,
        userId: owner.id,
        successes: successes + (outcome === "success" ? 1 : 0),
        broken: broken + (outcome === "broken" ? 1 : 0),
      };
      yield* db
        .insert(twitchPyramidUsers)
        .values(next)
        .onConflictDoUpdate({
          target: [twitchPyramidUsers.accountId, twitchPyramidUsers.userId],
          set: { successes: next.successes, broken: next.broken },
        });
      const common = {
        account_id: accountId,
        channel_id: accountId,
        broadcaster_user_id: accountId,
        message_id: fields.message_id,
        observed_at: new Date(observedAt).toISOString(),
        userId: owner.id,
        user: owner.name,
        userName: owner.login,
        pyramidWidth: prior.peak,
        pyramidEmote: prior.emote.emoteName,
        emote_provider: prior.emote.provider,
        emote_id: prior.emote.emoteId,
        ...observation.profile,
      };
      const event =
        outcome === "success"
          ? twitchPyramidEvents.success
          : twitchPyramidEvents.broken;
      const projected =
        outcome === "success"
          ? Schema.decodeUnknownSync(TwitchPyramidSuccessFieldsSchema)({
              ...common,
              totalPyramids: next.successes,
            })
          : Schema.decodeUnknownSync(TwitchPyramidBrokenFieldsSchema)({
              ...common,
              totalPyramidsBroken: next.broken,
              pyramidOwnerId: prior.owner.id,
              pyramidOwnerUsername: prior.owner.login,
              pyramidOwnerDisplayName: prior.owner.name,
            });
      source = Schema.decodeUnknownSync(AutomationInputSchema)({
        id: createHash("sha256")
          .update(JSON.stringify(["twitch-pyramid", origin.id, event]))
          .digest("hex"),
        type: "event",
        source: "twitch",
        event,
        userId: owner.id,
        fields: projected,
      });
    }
    yield* db
      .update(twitchPyramidAccounts)
      .set({ attempt: attempt ?? null })
      .where(eq(twitchPyramidAccounts.accountId, accountId));
    if (!observation.isCurrent())
      throw new TwitchPyramidAdmissionError(
        "superseded",
        "Pyramid authority changed before admission committed.",
      );
    return { applied: true, input: source } as const;
  });
