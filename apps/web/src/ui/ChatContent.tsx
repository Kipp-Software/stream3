import * as stylex from "@stylexjs/stylex";
import { memo, useState } from "react";
import {
  ShieldCheck,
  Crown,
  Star,
  Gift,
  Wrench,
  BadgeCheck,
  Diamond,
} from "lucide-react";
import {
  emoteProviders,
  type EmoteProvider,
  type ChatFragment,
  type ChatBadge,
} from "@stream3/contracts";
import { colors } from "./tokens.stylex";
type Appearance = "overlay" | "workspace";
export const ChatMessageContent = memo(function ChatMessageContent({
  fragments,
  providers = emoteProviders,
  animated,
  size,
  assetOrigin,
  animationBudget = Infinity,
  appearance = "overlay",
}: {
  fragments: ChatFragment[];
  appearance?: Appearance;
  animationBudget?: number;
  providers?: readonly EmoteProvider[];
  animated: boolean;
  size: number;
  assetOrigin: string;
}) {
  const content = [];
  let remainingAnimations = animationBudget;
  for (const [index, fragment] of fragments.entries()) {
    const hasImage = fragment.image || fragment.staticImage || fragment.emotes;
    const animate = animated && (!hasImage || remainingAnimations-- > 0);
    content.push(
      <ChatEmote
        key={index}
        fragment={
          fragment.image || fragment.staticImage
            ? fragment
            : {
                ...fragment,
                ...emoteProviders
                  .map((provider) =>
                    providers.includes(provider)
                      ? fragment.emotes?.[provider]
                      : undefined,
                  )
                  .find((asset) => asset?.image),
              }
        }
        appearance={appearance}
        animated={animate}
        size={size}
        assetOrigin={assetOrigin}
      />,
    );
  }
  return <>{content}</>;
});

export function AuthorBadge({
  badge,
  assetOrigin,
  appearance = "overlay",
}: {
  badge: ChatBadge;
  appearance?: Appearance;
  assetOrigin: string;
}) {
  const [failed, setFailed] = useState(false);
  if (badge.image && !failed)
    return (
      <img
        {...stylex.props(
          styles.badge,
          styles.badgeImage,
          appearance === "workspace" && styles.workspaceBadge,
        )}
        src={assetOrigin + badge.image}
        alt={badge.label}
        title={badge.label}
        draggable={false}
        onError={() => setFailed(true)}
      />
    );
  const kind = (badge.kind ?? badge.label).toLowerCase().replaceAll(" ", "_");
  const Icon = ["moderator", "global_mod"].includes(kind)
    ? ShieldCheck
    : ["staff", "admin"].includes(kind)
      ? Wrench
      : ["owner", "broadcaster"].includes(kind)
        ? Crown
        : ["member", "subscriber", "founder", "premium", "turbo"].includes(kind)
          ? Star
          : ["sub_gifter", "sub-gifter", "bits"].includes(kind)
            ? Gift
            : kind === "vip"
              ? Diamond
              : BadgeCheck;
  return (
    <span
      {...stylex.props(
        styles.badge,
        appearance === "workspace" && styles.workspaceBadge,
      )}
      title={badge.label}
    >
      <Icon size="1em" aria-label={badge.label} />
    </span>
  );
}
export function ChatEmote({
  fragment,
  appearance = "overlay",
  animated,
  size,
  assetOrigin,
}: {
  fragment: ChatFragment;
  appearance?: Appearance;
  animated: boolean;
  size: number;
  assetOrigin: string;
}) {
  const height =
    fragment.size === "gigantified"
      ? Math.min(appearance === "workspace" ? 96 : 384, size * 3)
      : size;
  const preferred = animated
    ? fragment.image
    : (fragment.staticImage ??
      (fragment.animated ? undefined : fragment.image));
  const [failed, setFailed] = useState<string[]>([]);
  const source =
    preferred && failed.includes(preferred) ? fragment.staticImage : preferred;
  if (!source || failed.includes(source)) return <>{fragment.text}</>;
  return (
    <>
      <img
        {...stylex.props(
          styles.emote,
          styles.emoteHeight(height),
          appearance === "workspace" && styles.workspaceEmote,
        )}
        src={assetOrigin + source}
        alt={fragment.text}
        title={fragment.text}
        height={height}
        draggable={false}
        onError={() => setFailed((sources) => [...sources, source])}
      />
      {fragment.suffix && <span aria-hidden="true">{fragment.suffix}</span>}
    </>
  );
}

const styles = stylex.create({
  badge: {
    display: "inline-block",
    verticalAlign: "-0.12em",
    marginRight: "0.25em",
  },
  badgeImage: { width: "1em", height: "1em" },
  workspaceBadge: {
    color: colors["--muted"],
    verticalAlign: "-0.1em",
    marginRight: 4,
  },
  emote: {
    display: "inline-block",
    verticalAlign: "middle",
    objectFit: "contain",
    width: "auto",
    maxWidth: "100%",
    marginBlock: 0,
    marginInline: "0.08em",
  },
  emoteHeight: (height: number) => ({ height }),
  workspaceEmote: { maxWidth: 96 },
});
