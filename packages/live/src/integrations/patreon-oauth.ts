import {
  providerFetch as fetch,
  providerEndpoint,
} from "@stream3/providers/testing-transport";
import * as Schema from "effect/Schema";
import type { NativeOAuthStrategy } from "./oauth.ts";
import { oauthJson, oauthDecode } from "./oauth-http.ts";
const text = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(4096),
);
const tokenSchema = Schema.Struct({ access_token: text });
const campaignSchema = Schema.Struct({
  data: Schema.Array(Schema.Struct({ id: text })).check(
    Schema.isMaxLength(100),
  ),
  links: Schema.optional(
    Schema.Struct({ next: Schema.optional(Schema.NullOr(Schema.String)) }),
  ),
});
const hookSchema = Schema.Struct({
  id: text,
  attributes: Schema.Struct({
    uri: Schema.String,
    secret: Schema.optional(text),
    paused: Schema.optional(Schema.Boolean),
    triggers: Schema.optional(
      Schema.Array(Schema.String).check(Schema.isMaxLength(100)),
    ),
  }),
});
const hooksSchema = Schema.Struct({
  data: Schema.Array(hookSchema).check(Schema.isMaxLength(100)),
  links: Schema.optional(
    Schema.Struct({ next: Schema.optional(Schema.NullOr(Schema.String)) }),
  ),
});
const triggers = [
  "members:create",
  "members:update",
  "members:delete",
  "members:pledge:create",
  "members:pledge:update",
  "members:pledge:delete",
];
export function createPatreonOAuthStrategy(
  fetcher: typeof fetch = fetch,
): NativeOAuthStrategy {
  return {
    authorize({ clientId, redirectUri, state }) {
      const url = new URL("https://www.patreon.com/oauth2/authorize");
      url.search = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        state,
        scope: "campaigns campaigns.members w:campaigns.webhook",
      }).toString();
      return providerEndpoint(url.toString());
    },
    async provision(input, signal) {
      const token = oauthDecode(
        "Patreon",
        Schema.decodeUnknownSync(tokenSchema),
        await oauthJson(
          fetcher,
          "https://www.patreon.com/api/oauth2/token",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              "User-Agent": "stream3 - Creator Webhooks",
            },
            body: new URLSearchParams({
              grant_type: "authorization_code",
              code: input.code,
              client_id: input.clientId,
              client_secret: input.clientSecret,
              redirect_uri: input.redirectUri,
            }).toString(),
          },
          signal,
        ),
      );
      const headers = {
        Authorization: `Bearer ${token.access_token}`,
        "Content-Type": "application/json",
        "User-Agent": "stream3 - Creator Webhooks",
      };
      const base = "https://www.patreon.com/api/oauth2/v2";
      const webhookUrl = (id?: string) => {
        const url = new URL(
          `${base}/webhooks${id ? `/${encodeURIComponent(id)}` : ""}`,
        );
        url.searchParams.set("fields[webhook]", "uri,secret,paused,triggers");
        return providerEndpoint(url.href);
      };
      const campaigns = oauthDecode(
        "Patreon",
        Schema.decodeUnknownSync(campaignSchema),
        await oauthJson(fetcher, `${base}/campaigns`, { headers }, signal),
      );
      if (campaigns.data.length !== 1 || campaigns.links?.next)
        throw new Error(
          "Select a single creator campaign through manual Patreon webhook setup; automatic setup requires exactly one campaign.",
        );
      const hooks = oauthDecode(
        "Patreon",
        Schema.decodeUnknownSync(hooksSchema),
        await oauthJson(fetcher, webhookUrl(), { headers }, signal),
      );
      if (hooks.links?.next)
        throw new Error(
          "Patreon webhook list requires additional pages. Use manual webhook setup.",
        );
      const existing = hooks.data.filter(
        (hook) => hook.attributes.uri === input.endpoint,
      );
      if (existing.length > 1)
        throw new Error(
          "Multiple Patreon webhooks target this endpoint. Remove duplicates in Patreon before connecting.",
        );
      const previous = existing[0];
      const body = {
        data: {
          type: "webhook",
          ...(previous ? { id: previous.id } : {}),
          attributes: { uri: input.endpoint, triggers, paused: false },
          relationships: {
            campaign: { data: { type: "campaign", id: campaigns.data[0].id } },
          },
        },
      };
      // A timed-out create is deliberately not retried: a subsequent sign-in lists and reuses the endpoint.
      const response = oauthDecode(
        "Patreon",
        Schema.decodeUnknownSync(Schema.Struct({ data: hookSchema })),
        await oauthJson(
          fetcher,
          webhookUrl(previous?.id),
          {
            method: previous ? "PATCH" : "POST",
            headers,
            body: JSON.stringify(body),
          },
          signal,
        ),
      );
      const secret =
        response.data.attributes.secret ?? previous?.attributes.secret;
      if (
        response.data.attributes.uri !== input.endpoint ||
        response.data.attributes.paused !== false ||
        !triggers.every((trigger) =>
          response.data.attributes.triggers?.includes(trigger),
        )
      )
        throw new Error(
          "Patreon did not confirm an active webhook for this endpoint and all requested events. Review its webhook settings before connecting again.",
        );
      if (!secret)
        throw new Error(
          `Patreon webhook ${response.data.id} exists but no signing secret was returned. Copy its secret from Patreon into manual setup.`,
        );
      return { remoteId: response.data.id, secret };
    },
  };
}
