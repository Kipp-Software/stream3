import { createLucideIcon } from "lucide-react";
import {
  siDiscord,
  siKick,
  siTwitch,
  siYoutube,
  type SimpleIcon,
} from "simple-icons";

const brandIcon = (icon: SimpleIcon) =>
  createLucideIcon(icon.title, [
    [
      "path",
      { d: icon.path, fill: "currentColor", stroke: "none", key: icon.slug },
    ],
  ]);

export const Discord = brandIcon(siDiscord);
export const Kick = brandIcon(siKick);
export const Twitch = brandIcon(siTwitch);
export const Youtube = brandIcon(siYoutube);
