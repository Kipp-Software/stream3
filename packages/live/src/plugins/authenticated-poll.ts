import * as Effect from "effect/Effect";
import {
  validatePluginJson,
  type CommunityPollAuthorization,
  type PluginJson,
  type PluginSource,
} from "@stream3/contracts";

export type PollSecretBroker = (
  request: CommunityPollAuthorization & { appId: string },
  consume: (secret: string) => Effect.Effect<PluginJson, unknown>,
) => Effect.Effect<PluginJson, unknown>;

function containsSecret(
  value: PluginJson,
  secrets: readonly string[],
): boolean {
  if (typeof value === "string")
    return secrets.some((secret) => value.includes(secret));
  if (Array.isArray(value))
    return value.some((item) => containsSecret(item, secrets));
  if (value && typeof value === "object")
    return Object.entries(value).some(
      ([key, item]) =>
        secrets.some((secret) => key.includes(secret)) ||
        containsSecret(item, secrets),
    );
  return false;
}

/** Only this adapter receives a header value. Responses and failures cannot echo it into component data. */
export function authenticatedPluginPoll(
  withSecret: PollSecretBroker,
  download: (
    url: string,
    signal: AbortSignal,
    authorization: string,
  ) => Promise<string>,
) {
  return (
    pluginId: string,
    source: Extract<PluginSource, { kind: "poll" }>,
  ) => {
    if (!source.auth)
      return Effect.fail(new Error("Authenticated source declaration missing"));
    const { appId, settingKey, scheme } = source.auth;
    return withSecret(
      {
        appId,
        pluginId,
        sourceId: source.id,
        url: source.url,
        settingKey,
        scheme,
      },
      (secret) =>
        Effect.tryPromise(async (signal) => {
          const authorization =
            scheme === "bearer" ? `Bearer ${secret}` : secret;
          const text = await download(source.url, signal, authorization);
          const value = validatePluginJson(JSON.parse(text));
          if (containsSecret(value, [secret, encodeURIComponent(secret)]))
            throw new Error("Credential echo rejected");
          return value;
        }),
    ).pipe(
      Effect.catch(() =>
        Effect.fail(
          new Error(
            "Authenticated source unavailable. Check its configuration and direct URL.",
          ),
        ),
      ),
    );
  };
}
