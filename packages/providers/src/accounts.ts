import { providerFetch } from "./testing-transport.ts";
import * as Schema from "effect/Schema";
import { createHash, randomBytes } from "node:crypto";
import {
  twitchCustomPowerUpManageScope,
  alertProviderEvents,
  twitchOperationalDescriptors,
  type AccountProvider,
  type AccountRole,
} from "@stream3/contracts";
export const providers: AccountProvider[] = ["twitch", "youtube", "kick"];
export const twitchBotScopes = [
  "user:read:chat",
  "user:read:whispers",
  "user:manage:whispers",
  "moderator:manage:banned_users",
  "user:write:chat",
  "moderator:manage:announcements",
  "moderator:manage:chat_messages",
];
export const kickBotScopes = [
  "user:read",
  "chat:write",
  "moderation:ban",
  "moderation:chat_message:manage",
];
export const twitchScopes = [
  "user:read:follows",
  "channel:read:stream_key",
  "chat:read",
  "user:read:chat",
  "user:write:chat",
  "moderator:manage:chat_messages",
  "moderator:manage:announcements",
  "moderator:manage:blocked_terms",
  "user:manage:whispers",
  "moderator:manage:banned_users",
  "moderator:manage:chat_settings",
  "channel:manage:broadcast",
  twitchCustomPowerUpManageScope,
  "channel:manage:redemptions",
  "channel:manage:polls",
  "channel:manage:predictions",
  "clips:edit",
  "channel:manage:clips",
  "channel:manage:ads",
  "moderator:manage:shield_mode",
  "moderator:manage:shoutouts",
  "channel:manage:raids",
  "moderator:manage:warnings",
  "moderator:manage:suspicious_users",
  "channel:manage:moderators",
  "channel:manage:guest_star",
  "moderator:read:chatters",
  "channel:manage:vips",
  "channel:edit:commercial",
  ...new Set(
    twitchOperationalDescriptors.flatMap((item) =>
      item.authorization.map((alternatives) => alternatives[0]),
    ),
  ),
  ...new Set(
    alertProviderEvents
      .filter((event) => event.platform === "twitch")
      .flatMap((event) => (event.scope ? [event.scope] : [])),
  ),
];
export const youtubeScopes = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/youtube.force-ssl",
];
export const kickScopes = [
  "streamkey:read",
  "user:read",
  "channel:read",
  "events:subscribe",
  "chat:write",
  "moderation:ban",
  "moderation:chat_message:manage",
  "channel:write",
  "channel:rewards:read",
  "channel:rewards:write",
];
export type AccountSession = {
  provider: AccountProvider;
  clientId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scopes: string[];
  accountId: string;
  displayName: string;
  connectedAt: number;
};
export type Tokens = Pick<
  AccountSession,
  "accessToken" | "refreshToken" | "expiresAt" | "scopes"
>;
const signInMessages = {
  "no-channel":
    "No YouTube channel was found for this Google account. Create a channel on YouTube, or sign in with the Google account that owns your channel.",
  "no-account":
    "No streaming channel was found for this account. Sign in with the account that owns your channel.",
  "offline-access":
    "The platform did not grant offline access. Reconnect and approve access so stream3 can keep you signed in.",
  expired:
    "Sign-in expired or the code was already used. Start sign-in again in stream3.",
} as const;
export class SignInError extends Error {
  constructor(message: string) {
    super(message);
  }
}
export function signInMessage(error: unknown): string {
  if (error instanceof SignInError) return error.message;
  if (error instanceof ProviderError) {
    switch (error.reason) {
      case "invalid_client":
      case "unauthorized_client":
        return "The app's sign-in credentials were rejected. Check the OAuth client configuration, then try again.";
      case "redirect_uri_mismatch":
        return "The sign-in callback address does not match the OAuth client configuration. Check the app setup, then try again.";
      case "invalid_scope":
        return "The platform rejected the requested permissions. Check the app's OAuth permissions, then try again.";
      case "kick-bot-relay-outdated":
        return "Update and restart the account relay before connecting a separate Kick bot account.";
      case "invalid_grant":
      case "expired_token":
        return signInMessages.expired;
      case "access_denied":
      case "authorization_declined":
        return "Sign-in was declined. Start again and approve access when ready.";
      case "accessNotConfigured":
      case "SERVICE_DISABLED":
        return "YouTube Data API v3 is disabled for this app. Enable it in the Google Cloud project, then try again.";
      case "network":
        return "Could not reach the sign-in service. Check your internet connection and try again.";
    }
    if (error.status === 401 || error.status === 403)
      return "The platform denied account access. Check the account's permissions and any test-user or organization restrictions, then sign in again.";
    if (error.status === 429)
      return "Too many sign-in requests. Wait a few minutes, then try again.";
    if (error.status >= 500)
      return "The sign-in service is temporarily unavailable or returned an invalid response. Try again shortly.";
  }
  return "Sign-in could not finish. Return to stream3 and try again.";
}
export class ProviderError extends Error {
  constructor(
    public status: number,
    public reason: string,
    public retryAfterMs = 0,
  ) {
    super(
      reason === "stream-first-response-timeout"
        ? "YouTube chat did not send its first response before the deadline. Reconnecting from the last committed cursor."
        : reason === "quotaExceeded" ||
            reason === "dailyLimitExceeded" ||
            reason === "dailyLimitExceededUnreg"
          ? "YouTube reported that its API quota is exhausted. Try again later."
          : reason === "liveStreamingNotEnabled"
            ? "Live streaming is not enabled for this YouTube channel. Open YouTube Studio → Create → Go live to enable it. First-time activation may take up to 24 hours."
            : reason === "livePermissionBlocked"
              ? "YouTube has restricted live streaming for this channel. Check YouTube Studio for the restriction and next steps."
              : status === 401
                ? "Account authorization expired. Reconnect your account."
                : status === 403
                  ? "The account does not have permission for this feature."
                  : status === 429
                    ? "Platform rate limit reached. Retrying shortly."
                    : status >= 500
                      ? "Platform is temporarily unavailable. Retrying shortly."
                      : "Platform request could not complete.",
    );
  }
}
/** Curated operational reasons only; arbitrary provider bodies can contain private user input. */
export function providerFailureDetail(error: unknown): string | undefined {
  if (!(error instanceof ProviderError)) return;
  const details: Record<string, string> = {
    CREATE_CUSTOM_REWARD_PROMPT_AUTOMOD_FAILED:
      "Twitch rejected the reward prompt through AutoMod. Edit the prompt and try again.",
    UPDATE_CUSTOM_REWARD_PROMPT_AUTOMOD_FAILED:
      "Twitch rejected the reward prompt through AutoMod. Edit the prompt and try again.",
    CREATE_CUSTOM_REWARD_TITLE_AUTOMOD_FAILED:
      "Twitch rejected the reward title through AutoMod. Edit the title and try again.",
    UPDATE_CUSTOM_REWARD_TITLE_AUTOMOD_FAILED:
      "Twitch rejected the reward title through AutoMod. Edit the title and try again.",
  };
  for (const [code, detail] of Object.entries(details))
    if (error.reason === code || error.reason.startsWith(`${code}:`))
      return `${code}: ${detail}`;
  return;
}
/** Provider-directed retry timing; no request counters or application quotas. */
export function providerRetryDelay(
  url: string,
  headers: Headers,
  now = Date.now(),
) {
  const retry = headers.get("retry-after");
  const retryMs = retry
    ? /^\d+(?:\.\d+)?$/.test(retry)
      ? Number(retry) * 1000
      : Date.parse(retry) - now
    : 0;
  const reset =
    new URL(url).hostname === "api.twitch.tv"
      ? Number(headers.get("ratelimit-reset")) * 1000 - now
      : 0;
  return Math.max(
    0,
    Number.isFinite(retryMs) ? retryMs : 0,
    Number.isFinite(reset) ? reset : 0,
  );
}
export async function providerJson(
  url: string,
  init: RequestInit = {},
  signal?: AbortSignal,
  onResponse?: (status: number) => void,
  fetch = providerFetch,
): Promise<unknown> {
  // Caller cancellation and the owner of a shared read are independent.
  // Preserve both when adding the provider deadline.
  const owner =
    signal && init.signal
      ? AbortSignal.any([signal, init.signal])
      : (signal ?? init.signal);
  const deadline = AbortSignal.timeout(15000);
  const requestSignal = owner ? AbortSignal.any([owner, deadline]) : deadline;
  requestSignal.throwIfAborted();
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      redirect: "error",
      signal: requestSignal,
    });
  } catch {
    if (owner?.aborted) throw owner.reason;
    throw new ProviderError(503, "network");
  }
  onResponse?.(response.status);
  // No provider response (which may contain credentials) becomes a UI error or log.
  let body: unknown;
  try {
    const reader = response.body?.getReader();
    let text = "",
      bytes = 0;
    if (reader) {
      const decoder = new TextDecoder();
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          bytes += chunk.value.byteLength;
          if (bytes > 2000000) throw new ProviderError(502, "invalid-response");
          text += decoder.decode(chunk.value, { stream: true });
        }
        text += decoder.decode();
      } finally {
        await reader.cancel().catch(() => {});
      }
    }
    if (text.length > 2000000) throw new ProviderError(502, "invalid-response");
    try {
      body = text && text !== "OK" ? JSON.parse(text) : {};
    } catch {
      throw new ProviderError(502, "invalid-response");
    }
  } catch (error) {
    if (!response.ok)
      throw new ProviderError(
        response.status,
        "request",
        providerRetryDelay(url, response.headers),
      );
    throw error;
  }
  if (!response.ok) {
    // HTTP status still determines refresh/rate-limit policy if an error body
    // changes shape. Never promote an untrusted provider message to UI text.
    let reason = "request";
    try {
      const failure = decodeProvider(
        Schema.Struct({
          error: Schema.optional(
            Schema.Union([
              Schema.String,
              Schema.Struct({
                errors: Schema.optional(
                  Schema.Array(
                    Schema.Struct({ reason: Schema.optional(Schema.String) }),
                  ),
                ),
              }),
            ]),
          ),
          message: Schema.optional(Schema.String),
        }),
        body,
      );
      reason =
        typeof failure.error === "string"
          ? failure.error
          : (failure.error?.errors?.[0]?.reason ??
            failure.message ??
            "request");
    } catch {}
    throw new ProviderError(
      response.status,
      typeof reason === "string" ? reason : "request",
      providerRetryDelay(url, response.headers),
    );
  }
  return body;
}
export function formRequest(body: Record<string, string>): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  };
}
/** Decode only consumed provider fields; never include private payloads in failures. */
export function decodeProvider<A>(
  schema: Schema.ConstraintDecoder<A>,
  input: unknown,
): A {
  try {
    return Schema.decodeUnknownSync(schema)(input);
  } catch {
    throw new ProviderError(502, "invalid-response");
  }
}
const tokenResponse = Schema.Struct({
  access_token: Schema.String,
  refresh_token: Schema.optional(Schema.String),
  expires_in: Schema.Union([Schema.String, Schema.Number]),
  scope: Schema.optional(
    Schema.Union([Schema.String, Schema.Array(Schema.String)]),
  ),
});
export function decodeTokens(input: unknown, fallback?: Tokens): Tokens {
  const body = decodeProvider(tokenResponse, input);
  if (
    typeof body.access_token !== "string" ||
    !body.access_token ||
    body.access_token.length > 8192 ||
    !Number.isFinite(Number(body.expires_in)) ||
    Number(body.expires_in) <= 0
  )
    throw new ProviderError(502, "invalid-token-response");
  const refreshToken = body.refresh_token ?? fallback?.refreshToken;
  if (
    typeof refreshToken !== "string" ||
    !refreshToken ||
    refreshToken.length > 8192
  )
    throw new SignInError(signInMessages["offline-access"]);
  const scopes = Array.isArray(body.scope)
    ? body.scope
    : typeof body.scope === "string"
      ? body.scope.split(/\s+/)
      : (fallback?.scopes ?? []);
  if (!scopes.every((scope: unknown) => typeof scope === "string"))
    throw new ProviderError(502, "invalid-scopes");
  return {
    accessToken: body.access_token,
    refreshToken,
    expiresAt: Date.now() + Number(body.expires_in) * 1000,
    scopes: [...scopes],
  };
}
export function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return {
    verifier,
    challenge: createHash("sha256").update(verifier).digest("base64url"),
  };
}
export function relayOrigin(env: NodeJS.ProcessEnv): string | null {
  if (!env.STREAM3_RELAY_URL || !env.STREAM3_RELAY_KEY) return null;
  const url = new URL(env.STREAM3_RELAY_URL);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["127.0.0.1", "localhost"].includes(url.hostname)
      ))
  )
    return null;
  return url.origin;
}
/** Provider-verified identity; an account identifier supplied by a host is not proof. */
export async function kickIdentity(
  token: string,
  signal?: AbortSignal,
  request = providerJson,
) {
  const body = await request(
    "https://api.kick.com/public/v1/users",
    {
      headers: { Authorization: `Bearer ${token}` },
    },
    signal,
  );
  const account = decodeProvider(
    Schema.Struct({
      data: Schema.Array(
        Schema.Struct({
          user_id: Schema.Union([Schema.String, Schema.Number]),
          name: Schema.String,
        }),
      ),
    }),
    body,
  ).data[0];
  const accountId = String(account?.user_id ?? "");
  if (!/^\d{1,20}$/.test(accountId) || typeof account?.name !== "string")
    throw new SignInError(signInMessages["no-account"]);
  return { accountId, displayName: account.name };
}

export class AccountProviders {
  constructor(
    readonly env: NodeJS.ProcessEnv,
    readonly hostId: string,
    readonly callbackOrigin: string,
    readonly request = providerJson,
  ) {}
  clientId(provider: AccountProvider) {
    return (
      this.env[`STREAM3_${provider.toUpperCase()}_CLIENT_ID`] ??
      ""
    );
  }
  setupHint(provider: AccountProvider) {
    if (provider === "kick")
      return relayOrigin(this.env)
        ? null
        : "Configure the account relay to enable Kick sign-in and alerts.";
    return this.clientId(provider)
      ? null
      : provider === "twitch"
        ? "Configure a Twitch public OAuth client to enable sign-in."
        : "Configure a Google desktop OAuth client to enable sign-in.";
  }
  async broker(path: string, body: unknown, signal?: AbortSignal) {
    const origin = relayOrigin(this.env);
    if (!origin) throw new Error("The account relay is not configured");
    return this.request(
      `${origin}/oauth/kick/${path}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.env.STREAM3_RELAY_KEY}`,
          "X-Stream3-Host": this.hostId,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
      signal,
    ).catch((error: unknown) => {
      if (
        path.startsWith("bot/") &&
        error instanceof ProviderError &&
        error.status === 404
      )
        throw new ProviderError(
          404,
          "kick-bot-relay-outdated",
          error.retryAfterMs,
        );
      throw error;
    });
  }
  async identity(
    provider: AccountProvider,
    token: string,
    clientId: string,
    signal?: AbortSignal,
    role: AccountRole = "broadcaster",
  ): Promise<{ accountId: string; displayName: string }> {
    if (provider === "twitch") {
      const validation = decodeProvider(
        Schema.Struct({
          client_id: Schema.String,
          user_id: Schema.String,
          login: Schema.optional(Schema.String),
        }),
        await this.request(
          "https://id.twitch.tv/oauth2/validate",
          { headers: { Authorization: `OAuth ${token}` } },
          signal,
        ),
      );
      if (
        validation.client_id !== clientId ||
        typeof validation.user_id !== "string"
      )
        throw new Error("Twitch account validation failed");
      return {
        accountId: validation.user_id,
        displayName:
          typeof validation.login === "string"
            ? validation.login
            : validation.user_id,
      };
    }
    if (provider === "kick") {
      const identity = decodeProvider(
        Schema.Struct({ accountId: Schema.String, displayName: Schema.String }),
        await this.broker(
          role === "bot" ? "bot/identity" : "identity",
          { token, role },
          signal,
        ),
      );
      if (
        typeof identity.accountId !== "string" ||
        !/^\d{1,20}$/.test(identity.accountId) ||
        typeof identity.displayName !== "string"
      )
        throw new SignInError(signInMessages["no-account"]);
      return {
        accountId: identity.accountId,
        displayName: identity.displayName,
      };
    }
    const data = await this.request(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
      { headers: { Authorization: `Bearer ${token}` } },
      signal,
    );
    const account = decodeProvider(
      Schema.Struct({
        items: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            snippet: Schema.Struct({ title: Schema.String }),
          }),
        ),
      }),
      data,
    ).items[0];
    if (!account?.id) throw new SignInError(signInMessages["no-channel"]);
    return {
      accountId: String(account.id),
      displayName: account.snippet.title,
    };
  }

  async refresh(
    session: AccountSession,
    signal?: AbortSignal,
  ): Promise<AccountSession> {
    if (session.provider === "kick") {
      const body = await this.broker(
        "refresh",
        { refreshToken: session.refreshToken },
        signal,
      );
      return { ...session, ...decodeTokens(body, session) };
    }
    if (session.clientId !== this.clientId(session.provider))
      throw new Error("OAuth client changed. Reconnect your account.");
    const body = await this.request(
      session.provider === "twitch"
        ? "https://id.twitch.tv/oauth2/token"
        : "https://oauth2.googleapis.com/token",
      formRequest({
        grant_type: "refresh_token",
        client_id: session.clientId,
        refresh_token: session.refreshToken,
        ...(session.provider === "youtube" &&
        this.env.STREAM3_YOUTUBE_CLIENT_SECRET
          ? { client_secret: this.env.STREAM3_YOUTUBE_CLIENT_SECRET }
          : {}),
      }),
      signal,
    );
    return { ...session, ...decodeTokens(body, session) };
  }
  async revoke(
    session: AccountSession,
    role: AccountRole = "broadcaster",
    signal?: AbortSignal,
  ) {
    if (session.provider === "kick") {
      await this.broker(
        role === "bot" ? "bot/revoke" : "revoke",
        {
          role,
          token: session.accessToken,
          refreshToken: session.refreshToken,
        },
        signal,
      );
      return;
    }
    await this.request(
      session.provider === "twitch"
        ? "https://id.twitch.tv/oauth2/revoke"
        : "https://oauth2.googleapis.com/revoke",
      formRequest(
        session.provider === "twitch"
          ? { client_id: session.clientId, token: session.accessToken }
          : { token: session.refreshToken },
      ),
      signal,
    );
  }
}
