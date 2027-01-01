import { isDeepStrictEqual } from "node:util";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  AutomationInputSchema,
  isTwitchOperationalEvent,
  isTwitchConnectionEvent,
  isTwitchBotEvent,
  TwitchBotConnectionFieldsSchema,
  TwitchConnectionFieldsSchema,
  isTwitchEmoteEvent,
  TwitchEmoteFieldsSchema,
  TwitchWhisperFieldsSchema,
  TwitchBotWhisperBaseFieldsSchema,
  TwitchBotWhisperFieldsSchema,
  TwitchWhisperCapturedFieldsSchema,
  type AutomationInput,
  type TwitchOperationalGap,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import type { DatabaseConnection, Workflow } from "@stream3/workflows";
import { AutomationInputAdmissionError } from "../activity-journal.ts";
import type { TwitchOperationalObservation } from "./twitch-operational.ts";
import { makeObservationIntake } from "../observation-intake.ts";
import { twitchMarkers } from "../observation-markers.ts";

export type TwitchWhisperProjection = {
  kind: "whisper";
  routes: readonly AutomationInput[];
  enrich: (signal?: AbortSignal) => Promise<readonly AutomationInput[]>;
  isCurrent: () => boolean;
};
type Observation = {
  accountId: string;
  weight: number;
  admit: () => Workflow<unknown>;
  receipt?: { resolve: () => void; reject: (error: Error) => void };
};
export const makeTwitchOperationalIntake = Effect.fn(function* (options: {
  accept: (
    inputs: readonly AutomationInput[],
    observedAt: number,
    fence?: { isCurrent: () => boolean },
  ) => Workflow<unknown>;
  acceptWhisperRoutes?: (
    input: AutomationInput,
    observedAt: number,
    enrich: (signal: AbortSignal) => Promise<readonly AutomationInput[]>,
    fence: { isCurrent: () => boolean },
  ) => Workflow<unknown>;
  orm: DatabaseConnection["Service"];
}) {
  const intake = yield* makeObservationIntake({
    name: "Twitch operational",
    orm: options.orm,
    markers: twitchMarkers,
    countPending: true,
    weight: (item: Observation) => item.weight,
    admit: (item) => item.admit(),
    settle: ({ receipt }, error) => {
      if (error) receipt?.reject(error);
      else receipt?.resolve();
    },
    loss: ({ accountId }, reason) =>
      reason === "superseded"
        ? undefined
        : {
            reason:
              reason === "overload" || reason === "expired"
                ? reason
                : "invalid",
            accountId,
          },
  });
  const latch = (reason: TwitchOperationalGap["reason"], accountId?: string) =>
    intake.latch({ reason, accountId });
  const request = (
    accountId: string,
    weight: number,
    admit: Observation["admit"],
  ) =>
    new Promise<void>((resolve, reject) => {
      if (
        !intake.offer({
          accountId,
          weight,
          admit,
          receipt: { resolve, reject },
        })
      )
        reject(
          new RequestError("Twitch operational queue exceeded capacity.", 503),
        );
    });
  const prepare = (
    event: TwitchOperationalObservation,
    kind: "provider" | "lifecycle" | "emotes",
  ): TwitchOperationalObservation => {
    const { open, gap } = intake;
    if (
      !open ||
      (gap &&
        kind !== "lifecycle" &&
        !(
          kind === "emotes" &&
          (gap.reason === "disconnected" || gap.reason === "restart")
        ))
    )
      throw new RequestError(
        "Twitch operational observations are paused. Resume the current intake gap in Connections.",
        409,
      );
    let copied: TwitchOperationalObservation;
    try {
      const input = Schema.decodeUnknownSync(AutomationInputSchema)(
        event.input,
      );
      if (
        !Number.isSafeInteger(event.observedAt) ||
        event.observedAt < 0 ||
        typeof event.accountId !== "string" ||
        !event.accountId ||
        event.accountId.length > 100 ||
        input.source !== "twitch" ||
        input.type !== "event" ||
        !isTwitchOperationalEvent(input.event) ||
        input.fields.account_id !== event.accountId ||
        input.fields.broadcaster_user_id !== event.accountId
      )
        throw new Error("Invalid operational observation.");
      if (
        (kind === "lifecycle") !==
          (isTwitchConnectionEvent(input.event) ||
            isTwitchBotEvent(input.event)) ||
        (kind === "emotes") !== isTwitchEmoteEvent(input.event)
      )
        throw Error("Operational delivery kind mismatch.");
      if (kind === "emotes") {
        const fields = Schema.decodeUnknownSync(TwitchEmoteFieldsSchema)(
          input.fields,
        );
        if (
          input.event !==
            `stream3.twitch.${fields.emote_provider}.emote.added` &&
          input.event !==
            `stream3.twitch.${fields.emote_provider}.emote.removed`
        )
          throw Error("Emote provider/event mismatch.");
      }
      if (kind !== "provider") {
        if (kind === "lifecycle")
          Schema.decodeUnknownSync(
            isTwitchBotEvent(input.event)
              ? TwitchBotConnectionFieldsSchema
              : TwitchConnectionFieldsSchema,
          )(input.fields);
        if (
          input.userId !== "" ||
          input.fields.observed_at !== new Date(event.observedAt).toISOString()
        )
          throw Error("Invalid lifecycle observation identity or time.");
      }
      copied = {
        input: structuredClone(input),
        observedAt: event.observedAt,
        accountId: event.accountId,
      };
    } catch {
      latch("invalid");
      throw new RequestError("Invalid Twitch operational observation.", 400);
    }
    return copied;
  };
  return {
    snapshot: intake.snapshot,
    resume: intake.resume,
    drain: intake.drain,
    gap: latch,
    accept: async (
      event: TwitchOperationalObservation,
      projection?: TwitchWhisperProjection,
    ): Promise<void> => {
      const copied = prepare(event, "provider");
      if (
        (copied.input.event === "user.whisper.message") !==
        (projection?.kind === "whisper")
      )
        throw new RequestError(
          "Whisper delivery requires its captured account projection.",
          400,
        );
      if (!projection)
        return request(copied.accountId, 1, () =>
          options.accept([copied.input], copied.observedAt),
        );
      const { acceptWhisperRoutes } = options;
      if (!acceptWhisperRoutes || !projection.isCurrent())
        throw new RequestError("Whisper authority changed.", 409);
      if (
        projection.routes.length < 1 ||
        projection.routes.length > 2 ||
        projection.routes.some(
          (input) =>
            !Schema.is(
              input.event === "user.whisper.message"
                ? TwitchWhisperFieldsSchema
                : TwitchBotWhisperBaseFieldsSchema,
            )(input.fields),
        )
      )
        throw new RequestError("Invalid captured Whisper projection.", 400);
      const routes = structuredClone(projection.routes);
      const load = projection.enrich;
      let result: Promise<readonly AutomationInput[]> | undefined;
      const enrich = (signal: AbortSignal) =>
        (result ??= load(signal).then((inputs) => {
          const snapshot = structuredClone(inputs);
          if (
            snapshot.length !== routes.length ||
            snapshot.some((route, index) => {
              const captured = routes[index]!;
              return !isDeepStrictEqual(
                {
                  ...route,
                  fields: Object.fromEntries(
                    Object.keys(captured.fields).map((key) => [
                      key,
                      route.fields[key],
                    ]),
                  ),
                },
                captured,
              );
            }) ||
            snapshot.some(
              (input) =>
                !Schema.is(
                  input.event === "user.whisper.message"
                    ? TwitchWhisperCapturedFieldsSchema
                    : TwitchBotWhisperFieldsSchema,
                )(input.fields),
            )
          )
            throw new AutomationInputAdmissionError(
              "invalid",
              "Invalid captured Whisper context.",
            );
          return snapshot;
        }));
      // Once retained, account retirement cannot discard a private delivery.
      return request(copied.accountId, routes.length, () =>
        acceptWhisperRoutes(copied.input, copied.observedAt, enrich, {
          isCurrent: () => true,
        }),
      );
    },
    acceptEmotes: async (
      events: readonly TwitchOperationalObservation[],
      isCurrent: () => boolean,
    ): Promise<void> => {
      if (!isCurrent())
        throw new RequestError("Emote observation was superseded.", 409);
      if (!events.length || events.length > 100)
        throw new RequestError("Invalid emote observation batch size.", 400);
      const copied = events.map((event) => prepare(event, "emotes"));
      const first = copied[0]!;
      if (
        copied.some(
          (event) =>
            event.accountId !== first.accountId ||
            event.observedAt !== first.observedAt,
        )
      )
        throw new RequestError("Emote batch identity mismatch.", 400);
      const batch = copied.map((event) => event.input);
      return request(first.accountId, batch.length, () =>
        options.accept(batch, first.observedAt, { isCurrent }),
      );
    },
    retainLifecycle: (event: TwitchOperationalObservation): boolean => {
      try {
        const copied = prepare(event, "lifecycle");
        return intake.offer({
          accountId: copied.accountId,
          weight: 1,
          admit: () => options.accept([copied.input], copied.observedAt),
        });
      } catch {
        return false;
      }
    },
  };
});
