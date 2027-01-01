import { randomBytes } from "node:crypto";
import * as Effect from "effect/Effect";
import {
  nativeWebhookIdentity,
  type PluginRelayStatus,
  type ApiInput,
} from "@stream3/contracts";
import type { makePluginWebhooks } from "../plugins/webhooks.ts";
import { pluginWebhookId } from "../plugins/webhooks.ts";
import { RequestError } from "@stream3/workflows/errors";
import { workflow, external } from "@stream3/workflows";
import { effectApiRouter, type RouteHandlers } from "../api-router.ts";

export type NativeOAuthProvider = "patreon" | "fourthwall";
export type OAuthApp = { clientId: string; clientSecret: string };
export type OAuthProvisionInput = OAuthApp & {
  redirectUri: string;
  code: string;
  endpoint: string;
};
export type NativeOAuthStrategy = {
  authorize(input: {
    clientId: string;
    redirectUri: string;
    state: string;
  }): string;
  provision(
    input: OAuthProvisionInput,
    signal: AbortSignal,
  ): Promise<{ remoteId: string; secret: string }>;
};
type Owner = Effect.Success<ReturnType<typeof makePluginWebhooks>>;
type Status = {
  status: "idle" | "authorizing" | "connected" | "error";
  error: string | null;
};
const providers = ["patreon", "fourthwall"] as const;
const lifetime = 10 * 60_000;
export function makeNativeOAuth(options: {
  origin: string;
  webhooks: Owner;
  relayStatus?: (id: string, revision: number) => PluginRelayStatus | undefined;
  changed: () => void;
  strategies: Record<NativeOAuthProvider, NativeOAuthStrategy>;
  apps?: Partial<Record<NativeOAuthProvider, OAuthApp>>;
  now?: () => number;
}) {
  return Effect.gen(function* () {
    const now = options.now ?? Date.now;
    const apps =
      options.apps ??
      Object.fromEntries(
        providers.flatMap((provider) => {
          const prefix = `STREAM3_${provider.toUpperCase()}`;
          const clientId = process.env[`${prefix}_CLIENT_ID`],
            clientSecret = process.env[`${prefix}_CLIENT_SECRET`];
          return clientId && clientSecret
            ? [[provider, { clientId, clientSecret }]]
            : [];
        }),
      );
    type Pending = OAuthApp & {
      provider: NativeOAuthProvider;
      createdAt: number;
      redirectUri: string;
      endpoint: string;
      revision: number;
      controller: AbortController;
    };
    const pending = new Map<string, Pending>();
    const active = new Map<NativeOAuthProvider, AbortController>();
    const states = new Map<NativeOAuthProvider, Status>();
    const redirectUri = (provider: NativeOAuthProvider) =>
      `${options.origin}/oauth/integrations/${provider}/callback`;
    const set = (provider: NativeOAuthProvider, value: Status) => {
      states.set(provider, value);
      options.changed();
    };
    const cancel = (provider: NativeOAuthProvider) => {
      active.get(provider)?.abort();
      active.delete(provider);
      for (const [state, request] of pending)
        if (request.provider === provider) pending.delete(state);
    };
    const expire = () => {
      for (const [state, request] of pending)
        if (now() - request.createdAt >= lifetime) {
          pending.delete(state);
          cancel(request.provider);
          set(request.provider, {
            status: "error",
            error: "Sign-in expired. Start again.",
          });
        }
    };
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        for (const provider of providers) cancel(provider);
      }),
    );
    const configuration = Effect.sync(() => {
      expire();
      return {
        providers: providers.map((provider) => ({
          provider,
          available: !!apps[provider],
          redirectUri: redirectUri(provider),
          ...(states.get(provider) ?? { status: "idle" as const, error: null }),
        })),
      };
    });
    const begin = (input: ApiInput<"/api/integrations/oauth/begin">) =>
      workflow(
        Effect.suspend(() => {
          const controller = new AbortController();
          return Effect.gen(function* () {
            expire();
            const app = input.app ?? apps[input.provider];
            if (!app)
              return yield* Effect.fail(
                new RequestError(
                  "Configure the provider client ID and client secret, or use manual webhook setup.",
                ),
              );
            cancel(input.provider);
            active.set(input.provider, controller);
            set(input.provider, { status: "authorizing", error: null });
            const identity = nativeWebhookIdentity(input.provider),
              id = pluginWebhookId(identity.pluginId, identity.sourceId);
            let current: { revision: number } | undefined = (yield* options
              .webhooks.list).find((row) => row.id === id);
            if ((current?.revision ?? 0) !== input.expectedRevision)
              return yield* Effect.fail(
                new RequestError(
                  "Connection changed. Refresh before signing in.",
                  409,
                ),
              );
            if (!current) {
              current = yield* options.webhooks.configure({
                ...identity,
                enabled: false,
                expectedRevision: 0,
              });
              options.changed();
            }
            let relay = options.relayStatus?.(id, current.revision);
            for (let attempt = 0; !relay?.url && attempt < 40; attempt++) {
              if (controller.signal.aborted)
                return yield* Effect.fail(
                  new RequestError("Sign-in was cancelled", 409),
                );
              yield* Effect.sleep("250 millis");
              relay = options.relayStatus?.(id, current.revision);
            }
            if (!relay?.url || !relay.url.startsWith("https://"))
              return yield* Effect.fail(
                new RequestError(
                  "Connect a public HTTPS webhook relay before signing in. The provider cannot reach a loopback address.",
                  409,
                ),
              );
            if (controller.signal.aborted)
              return yield* Effect.fail(
                new RequestError("Sign-in was cancelled", 409),
              );
            const state = randomBytes(32).toString("base64url");
            pending.set(state, {
              ...app,
              provider: input.provider,
              createdAt: now(),
              redirectUri: redirectUri(input.provider),
              endpoint: relay.url,
              revision: current.revision,
              controller,
            });
            return {
              url: options.strategies[input.provider].authorize({
                clientId: app.clientId,
                redirectUri: redirectUri(input.provider),
                state,
              }),
            };
          }).pipe(
            Effect.tapError((error) =>
              Effect.sync(() => {
                if (active.get(input.provider) === controller) {
                  active.delete(input.provider);
                  set(input.provider, {
                    status: "error",
                    error: error.message,
                  });
                }
              }),
            ),
          );
        }),
      );
    const callback = (provider: NativeOAuthProvider, url: URL) =>
      workflow(
        Effect.suspend(() => {
          let controller: AbortController | undefined;
          return Effect.gen(function* () {
            expire();
            const state = url.searchParams.get("state") ?? "",
              request = pending.get(state);
            if (!request || request.provider !== provider)
              return yield* Effect.fail(
                new RequestError(
                  "Sign-in expired or was already completed. Start again.",
                  400,
                ),
              );
            controller = request.controller;
            pending.delete(state);
            const current = () =>
              active.get(provider) === request.controller &&
              !request.controller.signal.aborted;
            if (url.searchParams.has("error")) {
              cancel(provider);
              set(provider, {
                status: "error",
                error: "Sign-in was declined.",
              });
              return "Sign-in declined. Return to stream3.";
            }
            const code = url.searchParams.get("code");
            if (!code || code.length > 8192)
              return yield* Effect.fail(
                new RequestError(
                  "The provider did not return a valid authorization code.",
                ),
              );
            const identity = nativeWebhookIdentity(provider),
              id = pluginWebhookId(identity.pluginId, identity.sourceId);
            const before = (yield* options.webhooks.list).find(
              (row) => row.id === id,
            );
            if (before?.revision !== request.revision)
              return yield* Effect.fail(
                new RequestError(
                  "Connection changed during sign-in. Start again.",
                  409,
                ),
              );
            const result = yield* external((signal) =>
              options.strategies[provider].provision(
                { ...request, code },
                AbortSignal.any([signal, request.controller.signal]),
              ),
            );
            if (!current())
              return yield* Effect.fail(
                new RequestError(
                  `Sign-in was cancelled after remote setup. Review webhook ${result.remoteId} in ${provider} before retrying.`,
                  409,
                ),
              );
            yield* options.webhooks
              .configure(
                {
                  ...identity,
                  token: result.secret,
                  enabled: true,
                  expectedRevision: request.revision,
                },
                current,
              )
              .pipe(
                Effect.mapError(
                  () =>
                    new RequestError(
                      `Provider webhook ${result.remoteId} was created, but local setup changed or failed. Review that webhook in ${provider}, then refresh and retry.`,
                      409,
                    ),
                ),
              );
            if (current()) {
              active.delete(provider);
              set(provider, { status: "connected", error: null });
            } else options.changed();
            return "Connection ready. Return to stream3.";
          }).pipe(
            Effect.tapError((error) =>
              Effect.sync(() => {
                if (controller && active.get(provider) === controller) {
                  active.delete(provider);
                  set(provider, { status: "error", error: error.message });
                }
              }),
            ),
          );
        }),
      );
    const router = effectApiRouter({
      "/api/integrations/oauth/configuration": () => configuration,
      "/api/integrations/oauth/begin": begin,
      "/api/integrations/oauth/cancel": ({ provider }) =>
        Effect.sync(() => {
          cancel(provider);
          set(provider, { status: "idle", error: null });
          return { ok: true };
        }),
    } satisfies RouteHandlers<"oauth">);
    return { configuration, begin, callback, request: router.request };
  });
}
