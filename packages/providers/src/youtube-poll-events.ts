import * as Schema from "effect/Schema";
import {
  YoutubeModerationIdentitySchema,
  YoutubePollTextSchema,
  YoutubePollVoteTextSchema,
  YoutubePollBaseFieldsSchema,
  youtubePollFieldsSchema,
  youtubePollStartedEvent,
  youtubePollUpdatedEvent,
  youtubePollClosedEvent,
  isProviderTimestamp,
  isAutomationValue,
  type Activity,
  type YoutubePollBaseFields,
  type YoutubePollEvent,
  type YoutubePollFields,
  type YoutubePollObservation,
  type YoutubePollOption,
} from "@stream3/contracts";
import {
  YoutubeEventAuthorSchema,
  youtubeEventAuthorId,
  youtubeEventFields,
  type YoutubeEventContext,
} from "./youtube-event-fields";
const status = Schema.String.check(
  Schema.isMaxLength(7),
  Schema.isPattern(/^(?:active|closed|unknown)$/i),
);
const rawMetadata = Schema.Struct({
  questionText: Schema.optional(YoutubePollTextSchema),
  options: Schema.optional(
    Schema.Array(
      Schema.Struct({
        optionText: Schema.optional(YoutubePollTextSchema),
        tally: Schema.optional(YoutubePollVoteTextSchema),
      }),
    ).check(Schema.isMinLength(2), Schema.isMaxLength(4)),
  ),
  status: Schema.optional(status),
});
const rawSchema = Schema.Struct({
  id: YoutubeModerationIdentitySchema,
  snippet: Schema.Struct({
    type: Schema.Literal("pollEvent"),
    liveChatId: YoutubeModerationIdentitySchema,
    publishedAt: Schema.optional(
      Schema.String.check(
        Schema.isMaxLength(100),
        Schema.makeFilter(isProviderTimestamp),
      ),
    ),
    authorChannelId: Schema.optional(YoutubeModerationIdentitySchema),
    displayMessage: Schema.optional(YoutubePollTextSchema),
    hasDisplayContent: Schema.optional(Schema.Boolean),
    pollDetails: Schema.optional(
      Schema.Struct({
        status: Schema.optional(status),
        metadata: Schema.optional(rawMetadata),
      }),
    ),
  }),
  authorDetails: Schema.optional(YoutubeEventAuthorSchema),
});
export class YoutubePollPayloadError extends Error {
  constructor() {
    super(
      "YouTube poll requires consistent supported public identity, timestamp, status, ordered options and exact vote totals within the native text and 64 KiB observation bounds.",
    );
  }
}
function normalizeStatus(value: string | undefined) {
  switch (value?.toLowerCase()) {
    case undefined:
      return undefined;
    case "active":
      return "active" as const;
    case "closed":
      return "closed" as const;
    case "unknown":
      return "unknown" as const;
    default:
      throw new YoutubePollPayloadError();
  }
}
/** One provider boundary shared by streaming observations and partial read/manage resources. */
export function decodeYoutubePoll(value: unknown) {
  try {
    const raw = Schema.decodeUnknownSync(rawSchema)(value),
      details = raw.snippet.pollDetails,
      metadata = details?.metadata;
    const directStatus = normalizeStatus(details?.status),
      nestedStatus = normalizeStatus(metadata?.status);
    if (
      directStatus !== undefined &&
      nestedStatus !== undefined &&
      directStatus !== nestedStatus
    )
      throw Error();
    const normalizedStatus = directStatus ?? nestedStatus;
    const options: YoutubePollOption[] | undefined = metadata?.options?.map(
      (option) => {
        const votes =
          option.tally === undefined ? undefined : Number(option.tally);
        if (
          votes !== undefined &&
          (!Number.isSafeInteger(votes) || String(votes) !== option.tally)
        )
          throw Error();
        return {
          ...(option.optionText === undefined
            ? {}
            : { text: option.optionText }),
          ...(votes === undefined ? {} : { votes, votes_exact: option.tally! }),
        };
      },
    );
    let totalVotes: number | undefined,
      totalVotesExact: string | undefined,
      winningIndex: number | undefined;
    if (options && options.every((option) => option.votes !== undefined)) {
      const total = options.reduce(
        (sum, option) => sum + BigInt(option.votes!),
        0n,
      );
      if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw Error();
      totalVotes = Number(total);
      totalVotesExact = String(total);
      winningIndex = 0;
      for (let index = 1; index < options.length; index++)
        if (options[index]!.votes! > options[winningIndex]!.votes!)
          winningIndex = index;
    }
    const { pollDetails: _, ...snippet } = raw.snippet;
    const selectedMetadata =
      metadata?.questionText === undefined && metadata?.options === undefined
        ? undefined
        : {
            ...(metadata.questionText === undefined
              ? {}
              : { questionText: metadata.questionText }),
            ...(metadata.options === undefined
              ? {}
              : { options: metadata.options.map((option) => ({ ...option })) }),
          };
    const { authorDetails, ...root } = raw;
    const payload = {
      ...root,
      ...(authorDetails === undefined || Object.keys(authorDetails).length === 0
        ? {}
        : { authorDetails }),
      snippet: {
        ...snippet,
        ...(normalizedStatus === undefined && selectedMetadata === undefined
          ? {}
          : {
              pollDetails: {
                ...(normalizedStatus === undefined
                  ? {}
                  : { status: normalizedStatus }),
                ...(selectedMetadata === undefined
                  ? {}
                  : { metadata: selectedMetadata }),
              },
            }),
      },
    };
    const authorId = youtubeEventAuthorId(payload);
    return {
      payload,
      authorId,
      status: normalizedStatus,
      question: metadata?.questionText,
      options,
      totalVotes,
      totalVotesExact,
      winningIndex,
    };
  } catch {
    throw new YoutubePollPayloadError();
  }
}
export type YoutubePollDecoded = ReturnType<typeof decodeYoutubePoll>;
export type YoutubePollIdentity = {
  readonly accountId: string;
  readonly liveChatId: string;
  readonly messageId: string;
  readonly publishedAt: string;
  readonly authorId?: string;
};
export type YoutubePollProjection = Omit<YoutubePollDecoded, "payload"> & {
  readonly payload: YoutubePollDecoded["payload"] & {
    readonly snippet: YoutubePollDecoded["payload"]["snippet"] & {
      readonly publishedAt: string;
    };
  };
  readonly identity: YoutubePollIdentity;
  readonly baseFields: YoutubePollBaseFields;
};
export function projectYoutubePoll(
  decoded: YoutubePollDecoded,
  context: YoutubeEventContext,
): YoutubePollProjection {
  try {
    const publishedAt = decoded.payload.snippet.publishedAt;
    if (publishedAt === undefined) throw Error();
    const payload = {
      ...decoded.payload,
      snippet: { ...decoded.payload.snippet, publishedAt },
    };
    const baseFields = Schema.decodeUnknownSync(YoutubePollBaseFieldsSchema)({
      ...youtubeEventFields(payload, context),
      providerType: "pollEvent",
      eventId: payload.id,
      poll_id: payload.id,
      ...(decoded.status === undefined ? {} : { status: decoded.status }),
    });
    const projection = {
      ...decoded,
      payload,
      baseFields,
      identity: {
        accountId: context.accountId,
        liveChatId: context.liveChatId,
        messageId: payload.id,
        publishedAt,
        ...(decoded.authorId === undefined
          ? {}
          : { authorId: decoded.authorId }),
      },
    };
    const observation = {
      observation_kind: "history-or-update",
      continuity: "partial",
      provenance: "conflicting-snapshot",
      observed_at: Number.MAX_SAFE_INTEGER,
    } as const;
    // Reserve each event's complete namespace, including indexed winner text, before admission.
    if (
      !isAutomationValue(
        buildFields(projection, youtubePollClosedEvent, observation),
      ) ||
      !isAutomationValue(
        buildFields(projection, youtubePollUpdatedEvent, observation),
      )
    )
      throw Error();
    return projection;
  } catch {
    throw new YoutubePollPayloadError();
  }
}
export function youtubePollSelectionEqual(
  left: YoutubePollProjection,
  right: YoutubePollProjection,
): boolean {
  return (
    left.identity.accountId === right.identity.accountId &&
    JSON.stringify(left.payload) === JSON.stringify(right.payload)
  );
}
function buildFields(
  projection: YoutubePollProjection,
  event: YoutubePollEvent,
  observation: YoutubePollObservation,
): Record<string, unknown> {
  const { question, options, totalVotes, totalVotesExact, winningIndex } =
    projection;
  const fields: Record<string, unknown> = {
    ...projection.baseFields,
    ...observation,
    poll_event:
      event === youtubePollStartedEvent
        ? "started"
        : event === youtubePollClosedEvent
          ? "closed"
          : "updated",
  };
  if (event === youtubePollClosedEvent) {
    if (question !== undefined) fields["poll.question"] = question;
    if (options !== undefined) {
      fields["poll.options.count"] = options.length;
      for (const [index, option] of options.entries()) {
        if (option.text !== undefined)
          fields[`poll.option${index}.text`] = option.text;
        if (option.votes !== undefined) {
          fields[`poll.option${index}.votes`] = option.votes;
          fields[`poll.option${index}.votesExact`] = option.votes_exact;
        }
      }
    }
    if (totalVotes !== undefined) {
      fields["poll.totalVotes"] = totalVotes;
      fields["poll.totalVotesExact"] = totalVotesExact;
    }
    if (winningIndex !== undefined) {
      const winner = options![winningIndex]!;
      if (winner.text !== undefined)
        fields["poll.winningOption.text"] = winner.text;
      fields["poll.winningOption.votes"] = winner.votes;
      fields["poll.winningOption.votesExact"] = winner.votes_exact;
    }
  } else {
    if (question !== undefined) fields.question = question;
    if (options !== undefined) {
      fields.options = options.map((option) => ({ ...option }));
      fields.totalOptions = options.length;
    }
    if (totalVotes !== undefined) {
      fields.totalVotes = totalVotes;
      fields.totalVotesExact = totalVotesExact;
    }
  }
  return fields;
}
export function youtubePollFields(
  projection: YoutubePollProjection,
  event: YoutubePollEvent,
  observation: YoutubePollObservation,
): YoutubePollFields {
  try {
    return Schema.decodeUnknownSync(youtubePollFieldsSchema(event))(
      buildFields(projection, event, observation),
    );
  } catch {
    throw new YoutubePollPayloadError();
  }
}
export type YoutubePollActivity = Partial<Activity> & {
  type: "poll_begin" | "poll_end";
};
/** The SQL owner, not the raw status decoder, decides whether a canonical lifecycle fact is proven. */
export function youtubePollActivity(
  projection: YoutubePollProjection,
  kind: "begin" | "end",
): YoutubePollActivity {
  if (projection.status !== (kind === "begin" ? "active" : "closed"))
    throw new YoutubePollPayloadError();
  return {
    type: kind === "begin" ? "poll_begin" : "poll_end",
    detail: kind === "begin" ? "Poll started" : "Poll ended",
    status: projection.status,
    channelId: projection.identity.liveChatId,
    resourceId: projection.identity.messageId,
    actor:
      projection.identity.authorId === undefined
        ? null
        : { provider: "youtube", userId: projection.identity.authorId },
    ...(projection.payload.authorDetails?.displayName === undefined
      ? {}
      : { name: projection.payload.authorDetails.displayName }),
    fields:
      projection.question === undefined ? {} : { title: projection.question },
  };
}
