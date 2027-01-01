import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { providerFetch } from "@stream3/providers/testing-transport";
import { external } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { PluginWebhookVault } from "../plugins/vault.ts";
import { responseData } from "./joysticktv.ts";

export const joystickGrantPrefix = "integration:joysticktv:renewable:";
export class RenewalDue extends RequestError {
  constructor() {
    super("Renewing JoystickTV authorization.", 401);
  }
}
const credential = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(8192),
);
const oauthPair = Schema.Struct({
  access_token: credential,
  refresh_token: credential,
  expires_in: Schema.Int.check(
    Schema.isBetween({ minimum: 120, maximum: 864000 }),
  ),
});
const stored = Schema.Struct({
  clientId: credential,
  refreshToken: credential,
  access: Schema.optional(
    Schema.Struct({ token: credential, renewAt: Schema.Int }),
  ),
});
export function joystickGrant(clientId: string, refreshToken: string) {
  return JSON.stringify({
    clientId,
    refreshToken,
  } satisfies typeof stored.Type);
}
const reconnect = () =>
  new RequestError(
    "JoystickTV authorization could not be renewed safely. Authorize again and save a fresh refresh token.",
    401,
  );

// The connection worker is the sole owner. Incoming saves allocate a fresh
// keychain reference and await the old worker's finalization before deletion.
// Rotating a second time with a spent refresh token revokes the installation.
export function joystickAccess(
  vault: PluginWebhookVault,
  reference: string,
  request: typeof fetch = providerFetch,
) {
  return Effect.gen(function* () {
    const grant = yield* external(async () => {
      try {
        return Schema.decodeUnknownSync(stored)(
          JSON.parse((await vault.read(reference)) ?? "null"),
        );
      } catch {
        throw reconnect();
      }
    });
    if (grant.access && grant.access.renewAt > Date.now()) return grant.access;
    // Commit both keychain transitions to completion. During the network wait
    // the retired marker is authoritative even if cancellation wins the race.
    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        yield* external(() =>
          vault.write(reference, JSON.stringify({ rotating: true })),
        );
        const issued = Date.now();
        const pair = yield* restore(
          external(async (signal) => {
            const response = await request(
              "https://api.joystick.tv/api/oauth/token",
              {
                method: "POST",
                redirect: "error",
                signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
                headers: {
                  Accept: "application/json",
                  "Content-Type": "application/x-www-form-urlencoded",
                },
                body: new URLSearchParams({
                  grant_type: "refresh_token",
                  client_id: grant.clientId,
                  refresh_token: grant.refreshToken,
                }),
              },
            );
            if (!response.ok) {
              await response.body?.cancel();
              throw reconnect();
            }
            const pair = Schema.decodeUnknownSync(oauthPair)(
              await responseData(response),
            );
            if (pair.refresh_token === grant.refreshToken) throw reconnect();
            return pair;
          }),
        );
        const access = {
          token: pair.access_token,
          renewAt: issued + (pair.expires_in - 60) * 1000,
        };
        yield* external(() =>
          vault.write(
            reference,
            JSON.stringify({
              clientId: grant.clientId,
              refreshToken: pair.refresh_token,
              access,
            } satisfies typeof stored.Type),
          ),
        );
        return access;
      }),
    ).pipe(Effect.mapError(reconnect));
  });
}
