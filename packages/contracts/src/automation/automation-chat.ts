import * as Schema from "effect/Schema";
import {
  isChatAssetUrl,
  ChatMentionSchema,
  emoteProviders,
  type ChatMessage,
} from "../integrations/chat";
import { AutomationRuntimeTextSchema } from "./automation-value";

export const automationChatLimits = {
  fragments: 24,
  badges: 8,
  bytes: 12288,
} as const;
const image = Schema.optional(
  Schema.String.check(Schema.makeFilter(isChatAssetUrl)),
);
export const AutomationChatMetadataSchema = Schema.Struct({
  status: Schema.Literals(["complete", "limited"]),
  color: Schema.optional(
    Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/i)),
  ),
  fragments: Schema.mutable(
    Schema.Array(
      Schema.Struct({
        text: AutomationRuntimeTextSchema,
        mention: Schema.optional(ChatMentionSchema),
        size: Schema.optional(Schema.Literal("gigantified")),
        image,
        staticImage: image,
        animated: Schema.optional(Schema.Boolean),
        suffix: Schema.optional(Schema.String.check(Schema.isMaxLength(20))),
      }),
    ),
  ).check(Schema.isMaxLength(automationChatLimits.fragments)),
  badges: Schema.mutable(
    Schema.Array(
      Schema.Struct({
        label: Schema.String.check(Schema.isMaxLength(40)),
        kind: Schema.optional(Schema.String.check(Schema.isMaxLength(40))),
        image,
      }),
    ),
  ).check(Schema.isMaxLength(automationChatLimits.badges)),
});
export type AutomationChatMetadata = Schema.Schema.Type<
  typeof AutomationChatMetadataSchema
>;
export type ChatAssetResolver = (path: string) => string | undefined;

/** Display metadata only: never feeds user identity, role or trigger authorization. */
export function automationChatMetadata(
  message: ChatMessage,
  resolve?: ChatAssetResolver,
): AutomationChatMetadata {
  let limited =
    message.fragments.length > automationChatLimits.fragments ||
    message.badges.length > automationChatLimits.badges;
  const asset = (path: string | undefined) => {
    if (!path) return undefined;
    const url = /^\/chat-assets\/[a-f0-9]{64}$/.test(path)
      ? resolve?.(path)
      : path;
    if (url && isChatAssetUrl(url)) return url;
    limited = true;
    return undefined;
  };
  const fragments =
    message.fragments.length > automationChatLimits.fragments
      ? []
      : message.fragments.map((fragment) => {
          const selected = fragment.image
            ? fragment
            : (emoteProviders
                .map((provider) => fragment.emotes?.[provider])
                .find((candidate) => candidate?.image) ?? fragment);
          const image = asset(selected.image),
            staticImage = asset(selected.staticImage);
          return {
            text: fragment.text,
            ...(fragment.mention ? { mention: fragment.mention } : {}),
            ...(fragment.size ? { size: fragment.size } : {}),
            ...(image ? { image } : {}),
            ...(staticImage ? { staticImage } : {}),
            ...(image && selected.animated !== undefined
              ? { animated: selected.animated }
              : {}),
            ...(image && fragment.suffix
              ? { suffix: fragment.suffix.slice(0, 20) }
              : {}),
          };
        });
  const badges = message.badges
    .slice(0, automationChatLimits.badges)
    .map((badge) => {
      const image = asset(badge.image);
      return {
        label: badge.label.slice(0, 40),
        ...(badge.kind ? { kind: badge.kind.slice(0, 40) } : {}),
        ...(image ? { image } : {}),
      };
    });
  const result: AutomationChatMetadata = {
    status: limited ? "limited" : "complete",
    fragments,
    badges,
    ...(message.color && /^#[0-9a-f]{6}$/i.test(message.color)
      ? { color: message.color }
      : {}),
  };
  if (
    new TextEncoder().encode(JSON.stringify(result)).byteLength <=
    automationChatLimits.bytes
  )
    return result;
  return {
    status: "limited",
    fragments: [],
    badges: badges.map(({ label, kind }) => ({
      label,
      ...(kind ? { kind } : {}),
    })),
  };
}
