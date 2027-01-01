import { createHash, timingSafeEqual } from "node:crypto";
import {
  validatePluginJson,
  type CustomEventDefinition,
  type PlatformEvent,
} from "@stream3/contracts";

export const kofiWebhookMaxBytes = 65_536;
export class KofiWebhookError extends Error {
  constructor(
    readonly code: "invalid" | "unauthorized",
    message: string,
  ) {
    super(message);
    this.name = "KofiWebhookError";
  }
}
export const kofiEventDefinitions: readonly CustomEventDefinition[] = [
  ["merch.order", "Ko-fi shop order"],
  ["kofi.commission", "Ko-fi commission"],
].map(([type, label]) => ({
  type,
  label,
  sample:
    '{"name": string, "amount": number, "currency": string, "message": string, "detail": string, "is_public": boolean, "message_id": string, "timestamp": string}',
  mapping: {
    name: "name",
    amount: "amount",
    currency: "currency",
    message: "message",
    detail: "detail",
  },
}));
const invalid = (field: string): never => {
  throw new KofiWebhookError("invalid", `Invalid Ko-fi ${field}`);
};
const boundedText = (
  value: unknown,
  field: string,
  maximum: number,
): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maximum)
    return invalid(field);
  return value;
};
/** Pure ingress adapter. A caller must persist/dedupe before acknowledging Ko-fi. */
export function normalizeKofiWebhook(
  body: string,
  verificationToken: string | { digest: string },
  sourceId: string,
): PlatformEvent | null {
  if (Buffer.byteLength(body, "utf8") > kofiWebhookMaxBytes)
    return invalid("body size");
  const form = new URLSearchParams(body);
  const entries = form.getAll("data");
  if (entries.length !== 1) return invalid("form data");
  let input: unknown;
  try {
    input = validatePluginJson(JSON.parse(entries[0]));
  } catch {
    return invalid("JSON payload");
  }
  if (!input || typeof input !== "object" || Array.isArray(input))
    return invalid("payload");
  const data = input as Record<string, unknown>;
  if (
    typeof data.verification_token !== "string" ||
    !data.verification_token ||
    (typeof verificationToken === "string"
      ? !verificationToken || verificationToken.length > 4096
      : !/^[a-f0-9]{64}$/.test(verificationToken.digest)) ||
    data.verification_token.length > 4096
  ) {
    throw new KofiWebhookError("unauthorized", "Ko-fi verification failed");
  }
  const digest = (token: string) =>
    createHash("sha256").update(token, "utf8").digest();
  if (
    !timingSafeEqual(
      digest(data.verification_token),
      typeof verificationToken === "string"
        ? digest(verificationToken)
        : Buffer.from(verificationToken.digest, "hex"),
    )
  )
    throw new KofiWebhookError("unauthorized", "Ko-fi verification failed");
  const providerType = boundedText(data.type, "event type", 80);
  let type: string;
  switch (providerType) {
    case "Donation":
      type = "tip";
      break;
    case "Subscription":
      type =
        data.is_first_subscription_payment === false ? "resub" : "subscription";
      break;
    case "Commission":
      type = "kofi.commission";
      break;
    case "Shop Order":
      type = "merch.order";
      break;
    default:
      return null;
  }
  if (!/^[a-z][a-z0-9_]{0,39}$/.test(sourceId)) return invalid("source ID");
  const messageId = boundedText(data.message_id, "message ID", 200);
  const timestamp = boundedText(data.timestamp, "timestamp", 80);
  // Require an explicit timezone; locale-dependent parsing would reorder event history.
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?(?:Z|[+-]\d{2}:\d{2})$/.test(
      timestamp,
    )
  )
    return invalid("timestamp");
  const observedAt = Date.parse(timestamp);
  if (!Number.isFinite(observedAt)) return invalid("timestamp");
  const date = timestamp.slice(0, 10);
  if (
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date ||
    Number(timestamp.slice(11, 13)) > 23
  )
    return invalid("timestamp");
  const decimal = boundedText(data.amount, "amount", 24);
  if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,6})?$/.test(decimal))
    return invalid("amount");
  const amount = Number(decimal);
  if (!(amount > 0) || !Number.isSafeInteger(Math.round(amount * 1_000_000)))
    return invalid("amount");
  const currency = boundedText(data.currency, "currency", 3);
  if (!/^[A-Z]{3}$/.test(currency)) return invalid("currency");
  const name = boundedText(data.from_name, "supporter name", 500);
  if (
    data.message !== undefined &&
    data.message !== null &&
    (typeof data.message !== "string" || data.message.length > 2000)
  )
    return invalid("message");
  for (const field of [
    "is_public",
    "is_first_subscription_payment",
    "is_subscription_payment",
  ] as const) {
    if (data[field] !== undefined && typeof data[field] !== "boolean")
      return invalid(field);
  }
  return {
    id: `kofi:${createHash("sha256")
      .update(JSON.stringify([messageId, providerType]))
      .digest("hex")}`,
    sourceId,
    type,
    observedAt,
    payload: {
      name,
      amount,
      currency,
      message: data.is_public === false ? "" : (data.message ?? ""),
      detail: `Ko-fi ${providerType.toLowerCase()}`,
      provider_type: providerType,
      is_public: data.is_public !== false,
      message_id: messageId,
      timestamp,
      amount_decimal: decimal,
    },
  };
}
