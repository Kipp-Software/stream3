import { TwitchActivePollResultSchema } from "@stream3/contracts";
import * as Schema from "effect/Schema";
import type {
  AccountConnection,
  AutomationPlatformResult,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import { isProviderTimestamp } from "@stream3/providers/provider-time";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(100).check(Schema.isMinLength(1));
const integer = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const statusSchema = Schema.Struct({
  broadcaster_id: id,
  status: Schema.Literals([
    "ACTIVE",
    "COMPLETED",
    "TERMINATED",
    "ARCHIVED",
    "MODERATED",
    "INVALID",
  ]),
});
const pollSchema = Schema.Struct({
  id,
  title: text(60),
  duration: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 15, maximum: 1800 }),
  ),
  started_at: text(64).check(Schema.makeFilter(isProviderTimestamp)),
  ended_at: Schema.optional(Schema.Null),
  choices: Schema.Array(
    Schema.Struct({
      id,
      title: text(25),
      votes: integer,
      channel_points_votes: integer,
      bits_votes: Schema.Literal(0),
    }),
  ).check(Schema.isMinLength(2), Schema.isMaxLength(5)),
});
export class TwitchActivePollError extends RequestError {
  readonly outcome = "failure" as const;
  constructor(_outcome: "failure" | "unknown", message: string) {
    super(message);
  }
}
export function activePollFailure(error: unknown): never {
  if (error instanceof TwitchActivePollError) throw error;
  throw new TwitchActivePollError(
    "failure",
    "Could not read the active Twitch poll. Check the connection, poll permissions, and provider response before trying again.",
  );
}
export function projectTwitchActivePoll(
  payload: unknown,
  accountId: string,
  now: number,
): AutomationPlatformResult {
  const envelope = Schema.decodeUnknownSync(
    Schema.Struct({
      data: Schema.Array(Schema.Unknown).check(Schema.isMaxLength(1)),
    }),
  )(payload);
  if (!envelope.data.length) return { active: false };
  const raw = envelope.data[0];
  const identity = Schema.decodeUnknownSync(statusSchema)(raw);
  if (identity.broadcaster_id !== accountId)
    throw new TwitchActivePollError(
      "failure",
      "Twitch returned a poll for another channel.",
    );
  if (identity.status !== "ACTIVE") return { active: false };
  const poll = Schema.decodeUnknownSync(pollSchema)(raw);
  const started = Date.parse(poll.started_at),
    durationMs = poll.duration * 1000;
  const end = started + durationMs;
  if (
    !Number.isSafeInteger(now) ||
    !Number.isSafeInteger(started) ||
    !Number.isSafeInteger(end) ||
    started < 0 ||
    !Number.isFinite(new Date(end).getTime())
  )
    throw new TwitchActivePollError(
      "failure",
      "Twitch returned an invalid poll time.",
    );
  if (
    new Set(poll.choices.map((choice) => choice.id)).size !==
    poll.choices.length
  )
    throw new TwitchActivePollError(
      "failure",
      "Twitch returned duplicate poll choices.",
    );
  const result: AutomationPlatformResult = {
    active: true,
    "poll.Id": poll.id,
    "poll.Title": poll.title,
    "poll.StartedAt": poll.started_at,
    "poll.EndsAt": new Date(end).toISOString(),
    "poll.Duration": poll.duration,
    "poll.DurationRemaining": Math.max(0, Math.min(durationMs, end - now)),
    "poll.choices.count": poll.choices.length,
  };
  let total = 0,
    rewards = 0;
  poll.choices.forEach((choice, index) => {
    if (choice.channel_points_votes > choice.votes)
      throw new TwitchActivePollError(
        "failure",
        "Twitch returned inconsistent poll vote counts.",
      );
    total += choice.votes;
    rewards += choice.channel_points_votes;
    if (!Number.isSafeInteger(total) || !Number.isSafeInteger(rewards))
      throw new TwitchActivePollError(
        "failure",
        "Twitch poll vote totals exceed the supported range.",
      );
    result[`poll.choice${index}.id`] = choice.id;
    result[`poll.choice${index}.title`] = choice.title;
    result[`poll.choice${index}.votes`] =
      choice.votes - choice.channel_points_votes;
    result[`poll.choice${index}.rewardVotes`] = choice.channel_points_votes;
    result[`poll.choice${index}.totalVotes`] = choice.votes;
  });
  return Schema.decodeUnknownSync(TwitchActivePollResultSchema)({
    ...result,
    "poll.votes": total - rewards,
    "poll.rewardVotes": rewards,
    "poll.totalVotes": total,
  });
}
export async function executeTwitchActivePoll(
  account: AccountConnection,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  now = Date.now,
): Promise<AutomationPlatformResult> {
  if (!account.accountId || !/^[1-9][0-9]{0,99}$/.test(account.accountId))
    throw new TwitchActivePollError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  if (
    !account.scopes.some(
      (scope) =>
        scope === "channel:read:polls" || scope === "channel:manage:polls",
    )
  )
    throw new TwitchActivePollError(
      "failure",
      "Reconnect Twitch in Connections to grant poll read or management access.",
    );
  check();
  const response = await request(
    `https://api.twitch.tv/helix/polls?${new URLSearchParams({ broadcaster_id: account.accountId, first: "1" })}`,
  );
  check();
  return projectTwitchActivePoll(response, account.accountId, now());
}
