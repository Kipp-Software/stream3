import * as Schema from "effect/Schema";
import type { CommunitySetting } from "./settings";
import type { CommunityRequest } from "./requests";

const field = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9_.-]{0,79}$/u),
);
export const WhisperDeclarationSchema = Schema.Struct({
  account: field,
  code: field,
  capacity: field,
});
export type WhisperDeclaration = typeof WhisperDeclarationSchema.Type;
export function whisperDeclarationError(
  rule: WhisperDeclaration | undefined,
  settings: readonly CommunitySetting[],
  requests: readonly CommunityRequest[],
  hueCredential?: string,
) {
  if (!rule) return;
  if (
    !settings.some(
      (f) => f.type === "secret" && f.key === rule.code && f.required,
    ) ||
    !settings.some(
      (f) =>
        f.type === "account" &&
        f.provider === "twitch" &&
        f.key === rule.account &&
        f.required,
    ) ||
    !settings.some(
      (f) =>
        f.type === "number" &&
        f.key === rule.capacity &&
        f.required &&
        f.integer &&
        !f.visibleWhen &&
        f.minimum !== undefined &&
        f.minimum >= 1 &&
        f.maximum !== undefined &&
        f.maximum <= 40,
    )
  )
    return "Declare a required Twitch account, dedicated secret code and integer capacity between 1 and 40.";
  if (
    hueCredential === rule.code ||
    requests.some((r) => r.secret?.settingKey === rule.code)
  )
    return "Reserve the lobby code exclusively for Twitch whispers.";
}
export const validLobbyCode = (code: string) =>
  /^[A-Za-z0-9-]{2,24}$/u.test(code);
