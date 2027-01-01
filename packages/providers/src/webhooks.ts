import { createHash, timingSafeEqual } from "node:crypto";
import {
  canonicalJson,
  validatePluginJson,
  type WebhookProvider,
  type WebhookHeaders,
  type PlatformEvent,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

import { normalizeSignedWebhook } from "./signed-webhooks.ts";
import { KofiWebhookError, normalizeKofiWebhook } from "./kofi.ts";

export function webhookFingerprint(event: PlatformEvent): string {
  return createHash("sha256")
    .update(canonicalJson([event.type, event.observedAt, event.payload]))
    .digest("hex");
}

export function verifyWebhookBearer(
  tokenDigest: string,
  authorization?: string,
) {
  if (
    !authorization?.startsWith("Bearer ") ||
    authorization.length > 4103 ||
    !timingSafeEqual(
      createHash("sha256").update(authorization.slice(7)).digest(),
      Buffer.from(tokenDigest, "hex"),
    )
  )
    throw new RequestError("Webhook verification failed", 401);
}

/** Shared authenticated boundary for direct host intake and the public relay.
 * Only normalized events reach the durable inbox; verification tokens do not. */
export function normalizePluginWebhook(
  provider: WebhookProvider,
  body: string,
  sourceId: string,
  tokenDigest: string,
  authorization?: string,
  signed?: { key: string; headers: WebhookHeaders },
): PlatformEvent | null {
  if (Buffer.byteLength(body) > 65536)
    throw new RequestError("Webhook payload exceeds 64 KB", 413);
  if (!/^[a-f0-9]{64}$/.test(tokenDigest))
    throw new RequestError("Webhook verification unavailable", 503);
  if (provider === "patreon" || provider === "fourthwall") {
    if (!signed?.key)
      throw new RequestError(
        "Webhook verification unavailable; reconnect the host and retry delivery",
        503,
      );
    return normalizeSignedWebhook(
      provider,
      body,
      sourceId,
      signed.key,
      signed.headers,
    );
  }
  if (provider === "kofi") {
    try {
      return normalizeKofiWebhook(body, { digest: tokenDigest }, sourceId);
    } catch (error) {
      throw new RequestError(
        error instanceof KofiWebhookError
          ? error.message
          : "Invalid webhook payload",
        error instanceof KofiWebhookError && error.code === "unauthorized"
          ? 401
          : 400,
      );
    }
  }
  verifyWebhookBearer(tokenDigest, authorization);
  let input;
  try {
    input = validatePluginJson(JSON.parse(body));
  } catch {
    throw new RequestError("Invalid webhook payload");
  }
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new RequestError("Invalid webhook event");
  const { id, type, observedAt, payload } = input;
  if (
    Object.keys(input).some(
      (key) => !["id", "type", "observedAt", "payload"].includes(key),
    ) ||
    typeof id !== "string" ||
    !id ||
    id.length > 200 ||
    typeof type !== "string" ||
    !/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/.test(type) ||
    type.length > 120 ||
    typeof observedAt !== "number" ||
    !Number.isSafeInteger(observedAt) ||
    observedAt < 0 ||
    payload === undefined
  )
    throw new RequestError(
      "Use an event id, dotted type, timestamp, and JSON payload",
    );
  return { id, sourceId, type, observedAt, payload };
}
