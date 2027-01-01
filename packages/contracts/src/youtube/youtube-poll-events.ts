import * as Schema from "effect/Schema";
import { YoutubeModerationIdentitySchema } from "./youtube-moderation";
import { youtubeEventCommonFields } from "./youtube-support-events";
import { isProviderTimestamp } from "../integrations/provider-time";
import { isAutomationValue } from "../automation/automation-value";
export const youtubePollStartedEvent = "stream3.youtube.poll_started";
export const youtubePollUpdatedEvent = "stream3.youtube.poll_updated";
export const youtubePollClosedEvent = "stream3.youtube.poll_closed";
export const youtubePollEvents = {
  started: youtubePollStartedEvent,
  updated: youtubePollUpdatedEvent,
  closed: youtubePollClosedEvent,
} as const;
export type YoutubePollEvent =
  (typeof youtubePollEvents)[keyof typeof youtubePollEvents];
export function isYoutubePollEvent(event: string): event is YoutubePollEvent {
  return Object.values(youtubePollEvents).some((value) => value === event);
}
export const youtubePollTextLimit = 2000;
export const YoutubePollTextSchema = Schema.String.check(
  Schema.isMaxLength(youtubePollTextLimit),
);
export const YoutubePollVoteTextSchema = Schema.String.check(
  Schema.isMaxLength(19),
  Schema.makeFilter(
    (value) =>
      value.length <= 19 &&
      /^(0|[1-9][0-9]*)$/.test(value) &&
      BigInt(value) <= 9223372036854775807n,
  ),
);
const votes = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const time = Schema.String.check(
  Schema.isMaxLength(100),
  Schema.makeFilter(isProviderTimestamp),
);
export const YoutubePollStatusSchema = Schema.Literals([
  "active",
  "closed",
  "unknown",
]);
export const YoutubePollOptionSchema = Schema.Struct({
  text: Schema.optional(YoutubePollTextSchema),
  votes: Schema.optional(votes),
  votes_exact: Schema.optional(YoutubePollVoteTextSchema),
}).check(
  Schema.makeFilter((value) =>
    value.votes === undefined
      ? value.votes_exact === undefined
      : value.votes_exact === String(value.votes),
  ),
);
export type YoutubePollOption = typeof YoutubePollOptionSchema.Type;
export const YoutubePollOptionsSchema = Schema.mutable(
  Schema.Array(YoutubePollOptionSchema).check(
    Schema.isMinLength(2),
    Schema.isMaxLength(4),
  ),
);
export const YoutubePollBaseFieldsSchema = Schema.Struct({
  ...youtubeEventCommonFields,
  publishedAt: time,
  providerType: Schema.Literal("pollEvent"),
  eventId: YoutubeModerationIdentitySchema,
  poll_id: YoutubeModerationIdentitySchema,
  status: Schema.optional(YoutubePollStatusSchema),
});
export type YoutubePollBaseFields = typeof YoutubePollBaseFieldsSchema.Type;
export const YoutubePollObservationSchema = Schema.Struct({
  observation_kind: Schema.Literals(["initial", "update", "history-or-update"]),
  continuity: Schema.Literals(["continuous", "partial"]),
  provenance: Schema.Literals([
    "message",
    "active-snapshot",
    "message-and-snapshot",
    "conflicting-snapshot",
  ]),
  observed_at: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  ),
});
export type YoutubePollObservation = typeof YoutubePollObservationSchema.Type;
const common = {
  ...YoutubePollBaseFieldsSchema.fields,
  ...YoutubePollObservationSchema.fields,
};
const consistent = (value: YoutubePollBaseFields & YoutubePollObservation) =>
  value.account_id === value.broadcastUserId &&
  value.account_id === value.broadcaster_user_id &&
  value.broadcastId === value["broadcast.id"] &&
  value.poll_id === value.messageId &&
  value.eventId === value.messageId &&
  (value.observation_kind !== "update" || value.continuity === "continuous") &&
  (value.provenance !== "conflicting-snapshot" ||
    (value.continuity === "partial" &&
      value.observation_kind === "history-or-update")) &&
  isAutomationValue(value);
const optionCount = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 2, maximum: 4 }),
);
const totals = {
  totalVotes: Schema.optional(votes),
  totalVotesExact: Schema.optional(YoutubePollVoteTextSchema),
  totalOptions: Schema.optional(optionCount),
  question: Schema.optional(YoutubePollTextSchema),
  options: Schema.optional(YoutubePollOptionsSchema),
};
const completeTotals = (value: {
  totalVotes?: number;
  totalVotesExact?: string;
  totalOptions?: number;
  options?: readonly YoutubePollOption[];
}) => {
  if (value.options === undefined)
    return (
      value.totalOptions === undefined &&
      value.totalVotes === undefined &&
      value.totalVotesExact === undefined
    );
  if (value.totalOptions !== value.options.length) return false;
  if (value.options.some((option) => option.votes === undefined))
    return (
      value.totalVotes === undefined && value.totalVotesExact === undefined
    );
  const total = value.options.reduce(
    (sum, option) => sum + BigInt(option.votes!),
    0n,
  );
  return (
    total <= BigInt(Number.MAX_SAFE_INTEGER) &&
    value.totalVotes === Number(total) &&
    value.totalVotesExact === String(total)
  );
};
export const YoutubePollStartedFieldsSchema = Schema.Struct({
  ...common,
  poll_event: Schema.Literal("started"),
  ...totals,
}).check(
  Schema.makeFilter(
    (value) =>
      consistent(value) &&
      value.status === "active" &&
      value.observation_kind === "initial" &&
      completeTotals(value),
  ),
);
export const YoutubePollUpdatedFieldsSchema = Schema.Struct({
  ...common,
  poll_event: Schema.Literal("updated"),
  ...totals,
}).check(
  Schema.makeFilter((value) => consistent(value) && completeTotals(value)),
);
const closedOptions = {
  "poll.option0.text": Schema.optional(YoutubePollTextSchema),
  "poll.option0.votes": Schema.optional(votes),
  "poll.option0.votesExact": Schema.optional(YoutubePollVoteTextSchema),
  "poll.option1.text": Schema.optional(YoutubePollTextSchema),
  "poll.option1.votes": Schema.optional(votes),
  "poll.option1.votesExact": Schema.optional(YoutubePollVoteTextSchema),
  "poll.option2.text": Schema.optional(YoutubePollTextSchema),
  "poll.option2.votes": Schema.optional(votes),
  "poll.option2.votesExact": Schema.optional(YoutubePollVoteTextSchema),
  "poll.option3.text": Schema.optional(YoutubePollTextSchema),
  "poll.option3.votes": Schema.optional(votes),
  "poll.option3.votesExact": Schema.optional(YoutubePollVoteTextSchema),
};
const closed = Schema.Struct({
  ...common,
  poll_event: Schema.Literal("closed"),
  "poll.question": Schema.optional(YoutubePollTextSchema),
  "poll.totalVotes": Schema.optional(votes),
  "poll.totalVotesExact": Schema.optional(YoutubePollVoteTextSchema),
  "poll.options.count": Schema.optional(optionCount),
  ...closedOptions,
  "poll.winningOption.text": Schema.optional(YoutubePollTextSchema),
  "poll.winningOption.votes": Schema.optional(votes),
  "poll.winningOption.votesExact": Schema.optional(YoutubePollVoteTextSchema),
});
export const YoutubePollClosedFieldsSchema = closed.check(
  Schema.makeFilter((value) => {
    if (!consistent(value) || value.status !== "closed") return false;
    const options = ([0, 1, 2, 3] as const).map((index) => ({
      text: value[`poll.option${index}.text`],
      votes: value[`poll.option${index}.votes`],
      votes_exact: value[`poll.option${index}.votesExact`],
    }));
    const count = value["poll.options.count"];
    if (
      options.some(
        (option, index) =>
          (count === undefined || index >= count) &&
          (option.text !== undefined ||
            option.votes !== undefined ||
            option.votes_exact !== undefined),
      )
    )
      return false;
    if (options.some((option) => !Schema.is(YoutubePollOptionSchema)(option)))
      return false;
    const selected = count === undefined ? undefined : options.slice(0, count);
    if (
      !completeTotals({
        options: selected,
        totalOptions: count,
        totalVotes: value["poll.totalVotes"],
        totalVotesExact: value["poll.totalVotesExact"],
      })
    )
      return false;
    if (!selected || selected.some((option) => option.votes === undefined))
      return (
        value["poll.winningOption.text"] === undefined &&
        value["poll.winningOption.votes"] === undefined &&
        value["poll.winningOption.votesExact"] === undefined
      );
    const winner = selected.reduce((best, option) =>
      option.votes! > best.votes! ? option : best,
    );
    return (
      value["poll.winningOption.text"] === winner.text &&
      value["poll.winningOption.votes"] === winner.votes &&
      value["poll.winningOption.votesExact"] === winner.votes_exact
    );
  }),
);
export const YoutubePollFieldsSchema = Schema.Union([
  YoutubePollStartedFieldsSchema,
  YoutubePollUpdatedFieldsSchema,
  YoutubePollClosedFieldsSchema,
]);
export type YoutubePollFields = typeof YoutubePollFieldsSchema.Type;
export function youtubePollFieldsSchema(event: YoutubePollEvent) {
  switch (event) {
    case youtubePollStartedEvent:
      return YoutubePollStartedFieldsSchema;
    case youtubePollUpdatedEvent:
      return YoutubePollUpdatedFieldsSchema;
    case youtubePollClosedEvent:
      return YoutubePollClosedFieldsSchema;
  }
}
const baseExample = {
  account_id: "channel-owner",
  broadcaster_user_id: "channel-owner",
  broadcastUserId: "channel-owner",
  channel_id: "live-chat-example",
  messageId: "poll-example",
  eventId: "poll-example",
  poll_id: "poll-example",
  publishedAt: "2026-10-25T16:00:00Z",
  providerType: "pollEvent" as const,
  observed_at: 1792944000000,
  continuity: "continuous" as const,
  provenance: "message" as const,
};
export const youtubePollStartedExample = {
  ...baseExample,
  poll_event: "started",
  status: "active",
  observation_kind: "initial",
  question: "Choose the next game",
  totalOptions: 2,
  totalVotes: 0,
  totalVotesExact: "0",
  options: [
    { text: "First", votes: 0, votes_exact: "0" },
    { text: "Second", votes: 0, votes_exact: "0" },
  ],
} satisfies typeof YoutubePollStartedFieldsSchema.Type;
export const youtubePollUpdatedExample = {
  ...youtubePollStartedExample,
  poll_event: "updated",
  observation_kind: "update",
} satisfies typeof YoutubePollUpdatedFieldsSchema.Type;
export const youtubePollClosedExample = {
  ...baseExample,
  poll_event: "closed",
  status: "closed",
  observation_kind: "update",
  "poll.question": "Choose the next game",
  "poll.options.count": 2,
  "poll.totalVotes": 0,
  "poll.totalVotesExact": "0",
  "poll.option0.text": "First",
  "poll.option0.votes": 0,
  "poll.option0.votesExact": "0",
  "poll.option1.text": "Second",
  "poll.option1.votes": 0,
  "poll.option1.votesExact": "0",
  "poll.winningOption.text": "First",
  "poll.winningOption.votes": 0,
  "poll.winningOption.votesExact": "0",
} satisfies typeof YoutubePollClosedFieldsSchema.Type;
export function youtubePollExample(event: YoutubePollEvent): YoutubePollFields {
  switch (event) {
    case youtubePollStartedEvent:
      return {
        ...youtubePollStartedExample,
        options: youtubePollStartedExample.options.map((option) => ({
          ...option,
        })),
      };
    case youtubePollUpdatedEvent:
      return {
        ...youtubePollUpdatedExample,
        options: youtubePollUpdatedExample.options.map((option) => ({
          ...option,
        })),
      };
    case youtubePollClosedEvent:
      return { ...youtubePollClosedExample };
  }
}
export function youtubePollMinimalExample(
  event: YoutubePollEvent,
): YoutubePollFields {
  const base = {
    ...baseExample,
    observation_kind: "history-or-update" as const,
    continuity: "partial" as const,
    provenance: "active-snapshot" as const,
  };
  switch (event) {
    case youtubePollStartedEvent:
      return {
        ...base,
        poll_event: "started",
        status: "active",
        observation_kind: "initial",
      };
    case youtubePollUpdatedEvent:
      return { ...base, poll_event: "updated" };
    case youtubePollClosedEvent:
      return { ...base, poll_event: "closed", status: "closed" };
  }
}
