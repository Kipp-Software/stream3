import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { AutomationInputSchema, type PlatformEvent } from "@stream3/contracts";
import type { AccountEventAuthority } from "@stream3/live/accounts/event-authority";
import {
  AutomationInputAdmissionError,
  type ActivityJournal,
} from "@stream3/live/activity-journal";
import { projectTwitchNotification } from "@stream3/providers/twitch-notifications";
import { workflow } from "@stream3/workflows";

type ChannelAuthority = Extract<
  AccountEventAuthority,
  {
    kind: "chatSettings" | "channelCoordination" | "chatNotification";
  }
>;

export function twitchChannelIntake({
  events,
  maintenance,
  display,
}: {
  events: Pick<
    ActivityJournal,
    "acceptChatSettings" | "acceptEnrichedInput" | "acceptTwitchNotification"
  >;
  maintenance: () => boolean;
  display: (event: PlatformEvent) => void;
}) {
  return Effect.fn(function* (
    event: PlatformEvent,
    authority: ChannelAuthority,
  ) {
    if (
      event.sourceId !== "twitch" ||
      authority.channelId !== authority.accountId ||
      !event.id ||
      event.id.length > 512 ||
      !Number.isSafeInteger(event.observedAt) ||
      event.observedAt < 0
    )
      throw new AutomationInputAdmissionError(
        "invalid",
        "Invalid Twitch channel event or authority.",
      );
    const inputId = (family: string) =>
      createHash("sha256")
        .update(JSON.stringify([family, authority.accountId, event.id]))
        .digest("hex");
    const isCurrent = () => !maintenance() && authority.isCurrent();
    if (authority.kind === "chatSettings") {
      if (event.type !== "channel.chat_settings.update")
        throw new AutomationInputAdmissionError(
          "invalid",
          "Chat settings authority does not match the incoming event.",
        );
      return yield* events.acceptChatSettings(
        inputId("twitch-chat-settings"),
        event.payload,
        event.observedAt,
        { accountId: authority.accountId, epoch: authority.epoch, isCurrent },
      );
    }
    if (authority.kind === "channelCoordination") {
      const projection = authority.projection;
      const matches =
        projection.eventType === "channel.raid.send"
          ? event.type === "channel.raid"
          : projection.eventType === "channel.raid.start" ||
              projection.eventType === "channel.raid.cancelled"
            ? event.type === "channel.moderate"
            : event.type === projection.eventType;
      if (
        !matches ||
        projection.channelId !== authority.accountId ||
        !authority.isCurrent()
      )
        throw new AutomationInputAdmissionError(
          "invalid",
          "Channel coordination authority does not match the incoming event.",
        );
      let input;
      try {
        input = Schema.decodeUnknownSync(AutomationInputSchema)({
          id: inputId("twitch-coordination"),
          type: "event",
          source: "twitch",
          event: projection.eventType,
          userId: projection.userId,
          fields: { ...projection.fields, account_id: authority.accountId },
        });
      } catch {
        throw new AutomationInputAdmissionError(
          "invalid",
          "Twitch channel coordination exceeds supported input bounds.",
        );
      }
      return yield* events.acceptEnrichedInput(
        input,
        event.observedAt,
        async (signal) => {
          const enriched = await authority.enrich(signal);
          return {
            ...input,
            event: enriched.eventType,
            userId: enriched.userId,
            fields: { ...enriched.fields, account_id: authority.accountId },
          };
        },
        { isCurrent },
      );
    }
    if (event.type !== "channel.chat.notification")
      throw new AutomationInputAdmissionError(
        "invalid",
        "Notification authority does not match the incoming event.",
      );
    let projection: ReturnType<typeof projectTwitchNotification>;
    try {
      projection = projectTwitchNotification(event.payload);
      if (projection.channelId !== authority.accountId)
        throw Error("Invalid notification identity.");
    } catch {
      throw new AutomationInputAdmissionError(
        "invalid",
        "Twitch returned an invalid chat notification.",
      );
    }
    if (projection.kind === "selected") {
      let input;
      try {
        input = Schema.decodeUnknownSync(AutomationInputSchema)({
          id: inputId("twitch-notification"),
          type: "event",
          source: "twitch",
          event: projection.eventType,
          userId: projection.userId,
          fields: {
            ...projection.fields,
            account_id: authority.accountId,
            channel_id: authority.channelId,
          },
        });
      } catch {
        throw new AutomationInputAdmissionError(
          "invalid",
          "Twitch notification exceeds automation input bounds.",
        );
      }
      yield* events.acceptTwitchNotification(
        input,
        event.observedAt,
        { isCurrent },
        authority.capture,
      );
    }
    if (!isCurrent()) return;
    display(event);
    return;
  }, workflow);
}
