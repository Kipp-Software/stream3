import * as Schema from "effect/Schema";
import {
  TwitchKnownUserSchema,
  rosterPageSize,
  TwitchPresenceUserIdSchema,
  twitchKnownUserLimit,
  audienceRosterLimit,
  type TwitchKnownUser,
} from "@stream3/contracts";
export const twitchChattersPageLimit = 16;
export const twitchChattersPageSize = 1000;
// Tracking has a separate bounded roster. Selection operations retain their smaller payload budget.

const audiencePages = 128;
const audienceBytes = 64 * 1024 * 1024;
export const twitchChattersByteLimit = 4 * 1024 * 1024;
export const twitchChattersDurationMs = 20000;
export const twitchAudienceDurationMs = 55_000;
const pageByteLimit = 2000000;
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const cursor = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(2000),
  Schema.makeFilter((value) => !/[\p{Cc}\p{Cf}]/u.test(value)),
);
const rosterUsers = Schema.Array(
  Schema.Struct({
    user_id: TwitchKnownUserSchema.fields.id,
    user_login: TwitchKnownUserSchema.fields.login,
    user_name: TwitchKnownUserSchema.fields.name,
  }),
);
const pageSchema = Schema.Struct({
  data: rosterUsers.check(Schema.isMaxLength(twitchChattersPageSize)),
  total: count,
  pagination: Schema.Struct({ cursor: Schema.optional(cursor) }),
});
export class TwitchChattersError extends Error {
  constructor() {
    super(
      "The complete Twitch chat connection list is unavailable. Check permission, connection and supported collection bounds.",
    );
  }
}
export type TwitchChattersPage = {
  readonly users: readonly TwitchKnownUser[];
  readonly total: number;
  readonly cursor?: string;
};
export function projectTwitchChattersPage(value: unknown): TwitchChattersPage {
  try {
    const page = Schema.decodeUnknownSync(pageSchema)(value);
    return {
      users: page.data.map((user) => ({
        id: user.user_id,
        login: user.user_login,
        name: user.user_name,
        platform: "twitch",
      })),
      total: page.total,
      ...(page.pagination.cursor !== undefined
        ? { cursor: page.pagination.cursor }
        : {}),
    };
  } catch {
    throw new TwitchChattersError();
  }
}
export type TwitchChattersSnapshot = {
  readonly accountId: string;
  readonly observedAt: number;
  readonly users: readonly TwitchKnownUser[];
};
/** The existing account request owner enforces exact HTTP 200, credentials, actual cancellation and the whole traversal deadline. No detached wait or second request owner. */
export async function collectTwitchChatters(options: {
  accountId: string;
  request: (url: string, init?: RequestInit) => Promise<unknown>;
  check: () => void;
  signal?: AbortSignal;
  now?: () => number;
  monotonic?: () => number;
  purpose?: "audience" | "selection";
}): Promise<TwitchChattersSnapshot> {
  const now = options.now ?? Date.now,
    monotonic = options.monotonic ?? (() => performance.now());
  const started = monotonic();
  const audience = options.purpose === "audience";
  const check = () => {
    options.check();
    if (options.signal?.aborted) throw new TwitchChattersError();
    const elapsed = monotonic() - started;
    if (
      !Number.isFinite(elapsed) ||
      elapsed < 0 ||
      elapsed >=
        (audience ? twitchAudienceDurationMs : twitchChattersDurationMs)
    )
      throw new TwitchChattersError();
  };
  try {
    Schema.decodeUnknownSync(TwitchPresenceUserIdSchema)(options.accountId);
    const users = new Map<string, TwitchKnownUser>(),
      cursors = new Set<string>();
    let after: string | undefined,
      bytes = 0;
    for (
      let pageNumber = 0;
      pageNumber < (audience ? audiencePages : twitchChattersPageLimit);
      pageNumber++
    ) {
      check();
      const query = new URLSearchParams({
        broadcaster_id: options.accountId,
        moderator_id: options.accountId,
        first: String(twitchChattersPageSize),
        ...(after !== undefined ? { after } : {}),
      });
      const value = await options.request(
        `https://api.twitch.tv/helix/chat/chatters?${query}`,
      );
      check();
      const encoded = JSON.stringify(value);
      if (encoded === undefined) throw new TwitchChattersError();
      const size = new TextEncoder().encode(encoded).byteLength;
      bytes += size;
      if (
        size > pageByteLimit ||
        bytes > (audience ? audienceBytes : twitchChattersByteLimit)
      )
        throw new TwitchChattersError();
      const page = projectTwitchChattersPage(value);
      for (const user of page.users) {
        const previous = users.get(user.id);
        if (
          previous &&
          (previous.login !== user.login || previous.name !== user.name)
        )
          throw new TwitchChattersError();
        users.set(user.id, user);
        if (
          users.size > (audience ? audienceRosterLimit : twitchKnownUserLimit)
        )
          throw new TwitchChattersError();
      }
      if (page.cursor === undefined) {
        check();
        const observedAt = now();
        if (!Number.isSafeInteger(observedAt) || observedAt < 0)
          throw new TwitchChattersError();
        return Object.freeze({
          accountId: options.accountId,
          observedAt,
          users: Object.freeze(
            [...users.values()]
              .sort((left, right) =>
                left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
              )
              .map((user) => Object.freeze(user)),
          ),
        });
      }
      if (cursors.has(page.cursor)) throw new TwitchChattersError();
      cursors.add(page.cursor);
      after = page.cursor;
    }
    throw new TwitchChattersError();
  } catch {
    throw new TwitchChattersError();
  }
}

export type TwitchDrawRoster = {
  readonly accountId: string;
  readonly moderators?: ReadonlySet<string>;
  readonly vips?: ReadonlySet<string>;
};
const rolePage = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({ user_id: TwitchPresenceUserIdSchema }),
  ).check(Schema.isMaxLength(100)),
  pagination: Schema.Struct({ cursor: Schema.optional(cursor) }),
});
function roleUrl(
  accountId: string,
  role: "moderator" | "vip",
  first: number,
  after?: string,
) {
  const path = role === "moderator" ? "moderation/moderators" : "channels/vips";
  const query = new URLSearchParams({
    broadcaster_id: accountId,
    first: String(first),
    ...(after ? { after } : {}),
  });
  return `https://api.twitch.tv/helix/${path}?${query}`;
}
const rosterPage = Schema.Struct({
  data: rosterUsers.check(Schema.isMaxLength(rosterPageSize)),
  pagination: rolePage.fields.pagination,
});
export async function readTwitchRosterPage(
  accountId: string,
  role: "moderator" | "vip",
  after: string | undefined,
  request: (url: string) => Promise<unknown>,
  check: () => void,
) {
  Schema.decodeUnknownSync(TwitchPresenceUserIdSchema)(accountId);
  check();
  const payload = await request(
    roleUrl(accountId, role, rosterPageSize, after),
  );
  check();
  const page = Schema.decodeUnknownSync(rosterPage)(payload);
  if (
    (after && page.pagination.cursor === after) ||
    new Set(page.data.map((row) => row.user_id)).size !== page.data.length
  )
    throw new TwitchChattersError();
  return {
    users: page.data.map(
      ({ user_id: id, user_name: name, user_login: login }) => ({
        id,
        name,
        login,
      }),
    ),
    after: page.pagination.cursor,
  };
}
/** The account caller owns the deadline, HTTP status and credential lease. Never permit a draw with a partial roster. */
export async function collectTwitchDrawRoster(
  accountId: string,
  role: "moderator" | "vip",
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<ReadonlySet<string>> {
  const users = new Set<string>(),
    cursors = new Set<string>();
  let after: string | undefined,
    bytes = 0;
  Schema.decodeUnknownSync(TwitchPresenceUserIdSchema)(accountId);
  for (let i = 0; i < 100; i++) {
    check();
    const response = await request(roleUrl(accountId, role, 100, after));
    check();
    const size = new TextEncoder().encode(JSON.stringify(response)).byteLength;
    bytes += size;
    if (size > pageByteLimit || bytes > twitchChattersByteLimit)
      throw new TwitchChattersError();
    const page = Schema.decodeUnknownSync(rolePage)(response);
    for (const { user_id } of page.data) {
      if (users.has(user_id)) throw new TwitchChattersError();
      users.add(user_id);
    }
    after = page.pagination.cursor;
    if (!after) return users;
    if (cursors.has(after)) throw new TwitchChattersError();
    cursors.add(after);
  }
  throw new TwitchChattersError();
}
