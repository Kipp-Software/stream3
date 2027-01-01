import {
  providerFetch as fetch,
  providerEndpoint,
} from "@stream3/providers/testing-transport";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
import { oauthJson } from "./oauth-http.ts";
const tokenText = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(16384),
  Schema.makeFilter(
    (value) =>
      !/\s/.test(value) &&
      !Array.from(value).some(
        (character) =>
          character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      ),
  ),
);
const tokenSchema = Schema.Struct({
  access_token: tokenText,
  token_type: Schema.String,
  scope: Schema.optional(Schema.String.check(Schema.isMaxLength(4096))),
  expires_in: Schema.optional(
    Schema.Number.check(
      Schema.isFinite(),
      Schema.isGreaterThan(0),
      Schema.isLessThanOrEqualTo(315360000),
    ),
  ),
});
const userSchema = Schema.Struct({
  streamlabs: Schema.Struct({
    id: Schema.Number.check(
      Schema.isInt(),
      Schema.isGreaterThan(0),
      Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
    ),
    display_name: Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(200),
    ),
  }),
});
export function streamlabsWheelAuthorize(
  clientId: string,
  redirectUri: string,
  state: string,
) {
  const url = new URL("https://streamlabs.com/api/v2.0/authorize");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "wheel.write",
    state,
  }).toString();
  return providerEndpoint(url.href);
}
export async function exchangeStreamlabsWheel(
  input: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    code: string;
  },
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
) {
  try {
    const token = Schema.decodeUnknownSync(tokenSchema)(
      await oauthJson(
        fetcher,
        "https://streamlabs.com/api/v2.0/token",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            grant_type: "authorization_code",
            client_id: input.clientId,
            client_secret: input.clientSecret,
            redirect_uri: input.redirectUri,
            code: input.code,
          }),
        },
        signal,
      ),
    );
    if (
      token.token_type.toLowerCase() !== "bearer" ||
      (token.scope !== undefined &&
        !token.scope.split(/\s+/).includes("wheel.write"))
    )
      throw new Error("Wheel authorization was not granted");
    signal.throwIfAborted();
    const user = Schema.decodeUnknownSync(userSchema)(
      await oauthJson(
        fetcher,
        "https://streamlabs.com/api/v2.0/user",
        { headers: { Authorization: `Bearer ${token.access_token}` } },
        signal,
      ),
    );
    signal.throwIfAborted();
    return {
      token: token.access_token,
      accountId: String(user.streamlabs.id),
      name: user.streamlabs.display_name,
      expiresIn: token.expires_in ?? null,
    };
  } catch {
    throw new RequestError(
      "Streamlabs wheel authorization could not be verified. Check the app registration and wheel.write permission, then sign in again.",
      502,
    );
  }
}
