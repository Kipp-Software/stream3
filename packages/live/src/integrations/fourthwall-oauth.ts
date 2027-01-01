import {
  providerFetch as fetch,
  providerEndpoint,
} from "@stream3/providers/testing-transport";
import * as Schema from "effect/Schema";
import { fourthwallTypes } from "@stream3/providers/signed-webhooks";
import { RequestError } from "@stream3/workflows/errors";
import type { NativeOAuthStrategy } from "./oauth.ts";
import { oauthJson, oauthDecode } from "./oauth-http.ts";

const nonempty = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(4096),
);
const tokenSchema = Schema.Struct({ access_token: nonempty });
const webhookSchema = Schema.Struct({
  id: nonempty,
  url: nonempty,
  secret: Schema.optional(nonempty),
  allowedTypes: Schema.Array(Schema.String),
});
const listSchema = Schema.Struct({
  results: Schema.Array(webhookSchema).check(Schema.isMaxLength(100)),
  totalPages: Schema.optional(
    Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
  ),
  total: Schema.optional(
    Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
  ),
});
const allowedTypes = Object.keys(fourthwallTypes);
const api = "https://api.fourthwall.com/open-api/v1.0";
/** OAuth provisions one webhook; tokens are not retained for unrelated shop access. */
export function createFourthwallOAuthStrategy(
  fetcher: typeof fetch = fetch,
): NativeOAuthStrategy {
  return {
    authorize({ clientId, redirectUri, state }) {
      const url = new URL(
        `https://my-shop.fourthwall.com/admin/platform-apps/${encodeURIComponent(clientId)}/connect`,
      );
      url.search = new URLSearchParams({
        redirect_uri: redirectUri,
        state,
      }).toString();
      return providerEndpoint(url.href);
    },
    async provision(input, signal) {
      const tokens = oauthDecode(
        "Fourthwall",
        Schema.decodeUnknownSync(tokenSchema),
        await oauthJson(
          fetcher,
          `${api}/platform/token`,
          {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              grant_type: "authorization_code",
              client_id: input.clientId,
              client_secret: input.clientSecret,
              redirect_uri: input.redirectUri,
              code: input.code,
            }).toString(),
          },
          signal,
        ),
      );
      const headers = {
        authorization: `Bearer ${tokens.access_token}`,
        "content-type": "application/json",
      };
      const existing = oauthDecode(
        "Fourthwall",
        Schema.decodeUnknownSync(listSchema),
        await oauthJson(fetcher, `${api}/webhooks`, { headers }, signal),
      );
      if (
        (existing.totalPages ?? 1) > 1 ||
        (existing.total ?? existing.results.length) > existing.results.length
      )
        throw new RequestError(
          "Fourthwall has more webhooks than can be inspected safely. Use manual setup.",
          409,
        );
      const matches = existing.results.filter(
        (hook) => hook.url === input.endpoint,
      );
      if (matches.length > 1)
        throw new RequestError(
          "Several Fourthwall webhooks use this endpoint. Review them in Fourthwall before reconnecting.",
          409,
        );
      const hook =
        matches[0] ??
        oauthDecode(
          "Fourthwall",
          Schema.decodeUnknownSync(webhookSchema),
          await oauthJson(
            fetcher,
            `${api}/webhooks`,
            {
              method: "POST",
              headers,
              body: JSON.stringify({ url: input.endpoint, allowedTypes }),
            },
            signal,
          ),
        );
      if (
        hook.url !== input.endpoint ||
        !allowedTypes.every((type) => hook.allowedTypes.includes(type))
      )
        throw new RequestError(
          "The Fourthwall webhook does not match the requested endpoint and events. Review it in Fourthwall and use manual setup.",
          409,
        );
      if (!hook.secret)
        throw new RequestError(
          "Fourthwall created or found your webhook but did not return its signing secret. Copy the secret from Fourthwall into manual setup; do not create another webhook.",
          409,
        );
      return { remoteId: hook.id, secret: hook.secret };
    },
  };
}
