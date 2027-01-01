import * as stylex from "@stylexjs/stylex";
import { platformNames, type AccountProvider } from "@stream3/contracts";
import { Kick, Twitch, Youtube } from "./platform-icons";
import { brands, broadcastBrands } from "./tokens.stylex";
const icons = { twitch: Twitch, youtube: Youtube, kick: Kick };
export function PlatformIcon({
  platform,
  size = 14,
  decorative = false,
  appearance = "workspace",
  xstyle,
}: {
  platform: AccountProvider;
  size?: number | string;
  appearance?: "workspace" | "broadcast";
  xstyle?: stylex.StyleXStyles;
  decorative?: boolean;
}) {
  const Icon = icons[platform];
  return (
    <Icon
      size={size}
      {...stylex.props(
        styles.base,
        appearance === "broadcast"
          ? broadcastStyles[platform]
          : styles[platform],
        xstyle,
      )}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : platformNames[platform]}
      role={decorative ? undefined : "img"}
    />
  );
}
const styles = stylex.create({
  base: { flexShrink: 0 },
  twitch: { color: brands.twitch },
  youtube: { color: brands.youtube },
  kick: { color: brands.kick },
});

const broadcastStyles = stylex.create({
  twitch: { color: broadcastBrands.twitch },
  youtube: { color: broadcastBrands.youtube },
  kick: { color: broadcastBrands.kick },
});
