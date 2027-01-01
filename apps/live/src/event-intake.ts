import * as Effect from "effect/Effect";
import type { PlatformEvent } from "@stream3/contracts";
import type { AccountEventAuthority } from "@stream3/live/accounts/event-authority";
import type { ActivityJournal } from "@stream3/live/activity-journal";
import type { Metrics } from "@stream3/live/metrics/service";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { chatIntake, type ChatIntakeOptions } from "./chat-intake.ts";
import { kickRelayIntake, type KickRelayOptions } from "./kick-intake.ts";
import { checkEventAuthority } from "./provider-intake.ts";
import { twitchChannelIntake } from "./twitch-channel-intake.ts";
import { isTwitchActivity, twitchActivityIntake } from "./twitch-intake.ts";
import { youtubeDeletionInput, youtubeIntake } from "./youtube-intake.ts";

/** Both the local event API and authenticated accounts enter here. Only accounts can supply authority. */
export function makeProviderIntake(
  options: ChatIntakeOptions &
    KickRelayOptions & {
      events: ActivityJournal;
      metrics: Pick<
        typeof Metrics.Service,
        "event" | "guardedEvent" | "guardedMetadata" | "hypeTrainStatus"
      >;
    },
) {
  const { events, metrics, chat, maintenance } = options;
  const display = (event: PlatformEvent) => chat.ingest(event);
  const admitChat = chatIntake(options);
  const admitChannel = twitchChannelIntake({ events, maintenance, display });
  const admitTwitch = twitchActivityIntake({
    guardedEvent: metrics.guardedEvent,
    hypeTrainStatus: metrics.hypeTrainStatus,
    maintenance,
  });
  const admitYoutube = youtubeIntake({
    guardedEvent: metrics.guardedEvent,
    display,
    maintenance,
  });

  const acceptKick = kickRelayIntake({ ...options, display });
  const admitEvent = Effect.fnUntraced(function* (
    event: PlatformEvent,
    authority?: AccountEventAuthority,
  ) {
    if (
      authority?.kind === "youtubeSupport" &&
      (event.type === "tombstone" || event.type === "messageDeletedEvent")
    ) {
      const current = () => !maintenance() && authority.isCurrent();
      const input = yield* workflow(
        Effect.sync(() => youtubeDeletionInput(event, authority)),
      );
      if (authority.display !== false && current())
        display({
          ...event,
          payload: {
            message_id: input.fields.message_id,
            snippet: { liveChatId: authority.liveChatId },
          },
        });
      if (event.observedAt >= authority.workerStartedAt)
        yield* events.acceptUniqueInputs([input], event.observedAt, {
          isCurrent: current,
        });
      return;
    }
    if (
      authority?.kind === "youtubeSupport" ||
      authority?.kind === "youtubePoll"
    )
      return yield* admitYoutube(event, authority);
    yield* workflow(Effect.sync(() => checkEventAuthority(event, authority)));
    if (maintenance())
      return yield* Effect.fail(
        new RequestError("Live maintenance is in progress", 503),
      );
    if (authority && isTwitchActivity(authority))
      return yield* admitTwitch(event, authority);
    if (authority && authority.kind !== "chat")
      return yield* admitChannel(event, authority);
    return yield* admitChat(event, authority);
  });
  return { admitEvent, acceptKick };
}
