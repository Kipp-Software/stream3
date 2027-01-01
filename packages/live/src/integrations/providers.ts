import { providerFetch as fetch } from "@stream3/providers/testing-transport";
import { OperationError } from "@stream3/workflows/errors";
import { createHash } from "node:crypto";
import * as Schema from "effect/Schema";

import type {
  AutomationStep,
  PlatformEvent,
  CustomEventDefinition,
} from "@stream3/contracts";

const text = Schema.String.check(Schema.isMaxLength(2000));
const tip = Schema.Struct({
  id: Schema.Union([Schema.String, Schema.Number]),
  name: text,
  amount: Schema.Union([Schema.String, Schema.Number]),
  currency: Schema.String,
  message: Schema.optional(Schema.NullOr(text)),
});
const streamlabsFlags = {
  isTest: Schema.optional(Schema.Boolean),
  isPreview: Schema.optional(Schema.Boolean),
  repeat: Schema.optional(Schema.Boolean),
};
const streamlabsTip = Schema.Struct({ ...tip.fields, ...streamlabsFlags });
const streamlabs = Schema.Struct({
  type: Schema.String,
  for: Schema.optional(Schema.String.check(Schema.isMaxLength(100))),
  message: Schema.Array(Schema.Unknown).check(Schema.isMaxLength(100)),
  isTest: Schema.optional(Schema.Boolean),
});
const charityId = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(80),
);
const charityDonation = Schema.Struct({
  ...streamlabsFlags,
  charityDonationId: charityId,
  campaignId: charityId,
  from: text,
  amount: Schema.String.check(Schema.isMaxLength(100)),
  currency: Schema.String.check(Schema.isPattern(/^[A-Z]{3}$/)),
  message: Schema.optional(Schema.NullOr(text)),
  formattedAmount: Schema.optional(Schema.NullOr(text)),
  formatted_amount: Schema.optional(Schema.NullOr(text)),
  createdAt: Schema.optional(Schema.NullOr(text)),
});
export const streamlabsEventDefinitions: CustomEventDefinition[] = [
  {
    type: "streamlabs.charity.donation",
    label: "Streamlabs Charity Donation",
    sample:
      '{"name": string, "detail": string, "amount": number, "currency": string, "message": string, "formatted_amount": string, "created_at": string, "donation_id": string, "campaign_id": string}',
    mapping: { name: "name", detail: "detail" },
  },
];
const elements = Schema.Struct({
  type: Schema.String,
  topic: Schema.optional(Schema.String),
  room: Schema.optional(Schema.String),
  data: Schema.Unknown,
});
const elementTip = Schema.Struct({
  _id: Schema.String,
  channel: Schema.String,
  status: Schema.String,
  approved: Schema.String,
  donation: Schema.Struct({
    user: Schema.Struct({ username: text }),
    message: text,
    amount: Schema.Number,
    currency: Schema.String,
  }),
});
function event(
  sourceId: string,
  value: Schema.Schema.Type<typeof tip>,
  observedAt: number,
  test = false,
): PlatformEvent {
  const amount =
    typeof value.amount === "number"
      ? value.amount
      : /^\d+(?:\.\d+)?$/.test(value.amount)
        ? Number(value.amount)
        : NaN;
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !/^[A-Z]{3}$/.test(value.currency) ||
    String(value.id).length > 200 ||
    !String(value.id)
  )
    throw new Error("Invalid donation data");
  return {
    id: String(value.id),
    sourceId,
    type: "tip",
    observedAt,
    test,
    payload: {
      name: value.name,
      amount,
      currency: value.currency,
      message: value.message ?? "",
    },
  };
}
/** Public provider projections only. Charity is a distinct event, never a personal tip. */
export function normalizeIntegrationEvents(
  provider: "streamelements" | "streamlabs",
  payload: unknown,
  accountId: string,
  observedAt = Date.now(),
): PlatformEvent[] {
  if (provider === "streamlabs") {
    const data = Schema.decodeUnknownSync(streamlabs)(payload);
    if (data.type === "streamlabscharitydonation")
      return data.message.flatMap((item) => {
        const value = Schema.decodeUnknownSync(charityDonation)(item);
        const amount = /^\d+(?:\.\d+)?$/.test(value.amount)
          ? Number(value.amount)
          : NaN;
        if (
          !Number.isFinite(amount) ||
          amount < 0 ||
          amount > Number.MAX_SAFE_INTEGER
        )
          throw new Error("Invalid charity donation amount");
        if (value.repeat === true) return [];
        return [
          {
            id: `charity:${createHash("sha256")
              .update(
                JSON.stringify([value.campaignId, value.charityDonationId]),
              )
              .digest("hex")}`,
            sourceId: provider,
            type: "streamlabs.charity.donation",
            observedAt,
            test:
              data.isTest === true ||
              value.isTest === true ||
              value.isPreview === true,
            payload: {
              name: value.from,
              detail: "Streamlabs Charity Donation",
              amount,
              currency: value.currency,
              message: value.message ?? "",
              formatted_amount:
                value.formattedAmount ?? value.formatted_amount ?? "",
              created_at: value.createdAt ?? "",
              donation_id: value.charityDonationId,
              campaign_id: value.campaignId,
            },
          },
        ];
      });
    if (data.type !== "donation" || (data.for && data.for !== "streamlabs"))
      return [];
    return data.message.flatMap((item) => {
      const value = Schema.decodeUnknownSync(streamlabsTip)(item);
      // Provider replays are presentation requests, not new donation receipts.
      if (value.repeat === true) return [];
      return [
        event(
          provider,
          value,
          observedAt,
          data.isTest === true ||
            value.isTest === true ||
            value.isPreview === true,
        ),
      ];
    });
  }
  const message = Schema.decodeUnknownSync(elements)(payload);
  if (message.type !== "message" || message.topic !== "channel.tips") return [];
  const data = Schema.decodeUnknownSync(elementTip)(message.data);
  if (message.room !== accountId || data.channel !== accountId)
    throw new Error("Integration event belongs to a different channel");
  if (data.status !== "success" || data.approved !== "allowed") return [];
  return [
    event(
      provider,
      {
        id: data._id,
        name: data.donation.user.username,
        amount: data.donation.amount,
        currency: data.donation.currency,
        message: data.donation.message,
      },
      observedAt,
    ),
  ];
}

export function discordWebhookUrl(secret: string): URL {
  const url = new URL(secret);
  if (
    url.protocol !== "https:" ||
    url.hostname !== "discord.com" ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/api(?:\/v10)?\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(url.pathname)
  )
    throw new Error(
      "Use a Discord webhook URL from Server Settings → Integrations.",
    );
  url.searchParams.set("wait", "true");
  return url;
}
export type DiscordMessageOptions = Pick<
  Extract<AutomationStep, { type: "discord" }>,
  | "username"
  | "avatarUrl"
  | "tts"
  | "allowedMentions"
  | "forumAction"
  | "threadId"
  | "messageId"
  | "threadName"
> & {
  attachment?: {
    data: Uint8Array;
    mime: "image/png" | "image/jpeg";
    expectedRevision: number;
    valid: () => boolean;
  };
};
/** Provider-owned acknowledgement; an uncertain write must never be retried automatically. */
export class DiscordDeliveryError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export async function sendDiscord(
  secret: string,
  content: string,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
  options: DiscordMessageOptions = {},
): Promise<{ message_id: string; confirmed: boolean; thread_id?: string }> {
  if (!content.trim() || content.length > 2000)
    throw new DiscordDeliveryError(
      "failure",
      "Discord messages require 1–2000 characters.",
    );
  if (
    options.username &&
    (!options.username.trim() || options.username.length > 80)
  )
    throw new DiscordDeliveryError(
      "failure",
      "Discord usernames require 1–80 characters, or leave the override empty.",
    );
  if (options.avatarUrl) {
    let valid = false;
    try {
      const avatar = new URL(options.avatarUrl);
      valid =
        ["http:", "https:"].includes(avatar.protocol) &&
        !avatar.username &&
        !avatar.password;
    } catch {
      /* Report a bounded, credential-free validation error. */
    }
    if (!valid)
      throw new DiscordDeliveryError(
        "failure",
        "Use an HTTP or HTTPS avatar URL, or leave the override empty.",
      );
  }
  let url: URL;
  try {
    url = discordWebhookUrl(secret);
  } catch {
    throw new DiscordDeliveryError(
      "failure",
      "Reconnect a valid Discord webhook in Connections.",
    );
  }
  const snowflake = /^[1-9][0-9]{0,19}$/;
  const editing = options.forumAction === "edit";
  if (editing) {
    if (
      !snowflake.test(options.threadId ?? "") ||
      !snowflake.test(options.messageId ?? "") ||
      options.threadName ||
      options.avatarUrl ||
      options.username ||
      options.tts
    )
      throw new DiscordDeliveryError(
        "failure",
        "Editing a forum message needs its thread and message IDs. Author overrides and TTS are unavailable.",
      );
    url.pathname += "/messages/" + options.messageId;
    url.search = "";
    url.searchParams.set("thread_id", options.threadId!);
  } else if (options.forumAction === "create") {
    if (
      !options.threadName?.trim() ||
      options.threadName.length > 100 ||
      options.threadId ||
      options.messageId
    )
      throw new DiscordDeliveryError(
        "failure",
        "Choose a forum thread name of 1–100 characters.",
      );
  } else if (options.threadName || options.threadId || options.messageId)
    throw new DiscordDeliveryError(
      "failure",
      "Choose create or edit for forum messages.",
    );
  if (signal.aborted)
    throw new DiscordDeliveryError(
      "failure",
      "Discord delivery was cancelled before dispatch.",
    );
  const attachment = options.attachment;
  if (
    attachment &&
    (!attachment.valid() ||
      attachment.data.byteLength > 8 * 1024 * 1024 ||
      !attachment.data.byteLength ||
      options.forumAction)
  )
    throw new DiscordDeliveryError(
      "failure",
      "Image approval expired. Review sharing settings before sending.",
    );
  const filename =
    attachment?.mime === "image/png" ? "stream3.png" : "stream3.jpg";
  try {
    const payload = JSON.stringify({
      ...(attachment ? { attachments: [{ id: 0, filename }] } : {}),
      content,
      ...(options.username ? { username: options.username } : {}),
      ...(options.avatarUrl ? { avatar_url: options.avatarUrl } : {}),
      ...(!editing ? { tts: options.tts ?? false } : {}),
      ...(options.forumAction === "create"
        ? { thread_name: options.threadName }
        : {}),
      allowed_mentions: {
        parse: (["users", "roles", "everyone"] as const).filter(
          (kind) => options.allowedMentions?.[kind] === true,
        ),
      },
    });
    const form = attachment ? new FormData() : null;
    if (form && attachment) {
      form.set("payload_json", payload);
      form.set(
        "files[0]",
        new Blob([new Uint8Array(attachment.data)], { type: attachment.mime }),
        filename,
      );
    }
    const response = await fetcher(url, {
      method: editing ? "PATCH" : "POST",
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      ...(form ? {} : { headers: { "Content-Type": "application/json" } }),
      body: form ?? payload,
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      const rejected = [400, 401, 403, 404, 429].includes(response.status);
      throw new DiscordDeliveryError(
        rejected ? "failure" : "unknown",
        response.status === 429
          ? "Discord rate limit reached. This message was not retried."
          : [401, 403, 404].includes(response.status)
            ? "Discord rejected this webhook. Check its permissions or reconnect it in Connections."
            : response.status === 400
              ? "Discord rejected this message. Check its content, username and avatar URL."
              : "Discord did not confirm delivery. Check the channel before retrying.",
      );
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Discord did not confirm delivery.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const item = await reader.read();
        if (item.done) break;
        size += item.value.byteLength;
        if (size > 65536)
          throw new Error("Discord response exceeded its limit.");
        chunks.push(item.value);
      }
    } finally {
      await reader.cancel();
    }
    const result = Schema.decodeUnknownSync(
      Schema.Struct({
        id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
        channel_id: Schema.optional(Schema.String),
        webhook_id: Schema.optional(Schema.String),
        attachments: Schema.optional(
          Schema.Array(
            Schema.Struct({ filename: Schema.String, size: Schema.Number }),
          ),
        ),
      }),
    )(JSON.parse(Buffer.concat(chunks).toString()));
    if (
      attachment &&
      (!snowflake.test(result.id) ||
        result.webhook_id !==
          url.pathname.split("/webhooks/")[1].split("/")[0] ||
        result.attachments?.length !== 1 ||
        result.attachments[0].filename !== filename ||
        result.attachments[0].size !== attachment.data.byteLength)
    )
      throw new Error("Unconfirmed Discord attachment");
    if (options.forumAction) {
      if (
        !result.channel_id ||
        !snowflake.test(result.channel_id) ||
        !snowflake.test(result.id) ||
        result.webhook_id !==
          url.pathname.split("/webhooks/")[1].split("/")[0] ||
        (editing &&
          (result.channel_id !== options.threadId ||
            result.id !== options.messageId))
      )
        throw new Error("Discord returned an unconfirmed forum message");
      return {
        message_id: result.id,
        thread_id: result.channel_id,
        confirmed: true,
      };
    }
    return { message_id: result.id, confirmed: true };
  } catch (error) {
    if (error instanceof DiscordDeliveryError) throw error;
    // Never retain transport errors or response bodies: either can contain credentials.
    throw new DiscordDeliveryError(
      "unknown",
      "Discord did not confirm delivery. Check the channel before retrying.",
    );
  }
}
