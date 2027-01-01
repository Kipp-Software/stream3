import {
  Bell,
  CalendarClock,
  FolderOpen,
  Hash,
  History,
  Image,
  MessagesSquare,
  Monitor,
  Clapperboard,
  Radio,
  ShieldCheck,
  Triangle,
  Users,
  Video,
  Drama,
  Mic,
  Speech,
  Smartphone,
  Coffee,
  Heart,
  ShoppingBag,
  Layers,
  MessageCircle,
  CircleDot,
  Database,
  Gift,
  type LucideIcon,
} from "lucide-react";
import { Discord, Kick, Twitch, Youtube } from "../ui/platform-icons";

export const connectionPages = [
  { icon: Monitor, id: "obs", name: "Capture & devices", group: "Studio" },
  { icon: Smartphone, id: "remote", name: "iPhone remote", group: "Studio" },
  { icon: Twitch, id: "twitch", name: "Twitch", group: "Channels" },
  { icon: Youtube, id: "youtube", name: "YouTube", group: "Channels" },
  { icon: Kick, id: "kick", name: "Kick", group: "Channels" },
  { icon: Coffee, id: "kofi", name: "Ko-fi", group: "Services" },
  { icon: Heart, id: "patreon", name: "Patreon", group: "Services" },
  {
    icon: ShoppingBag,
    id: "fourthwall",
    name: "Fourthwall",
    group: "Services",
  },
  {
    icon: Layers,
    id: "streamelements",
    name: "StreamElements",
    group: "Services",
  },
  {
    icon: MessageCircle,
    id: "streamlabs",
    name: "Streamlabs",
    group: "Services",
  },
  {
    icon: Clapperboard,
    id: "obs-studio",
    name: "OBS Studio",
    group: "Services",
  },
  {
    icon: Monitor,
    id: "streamlabs-desktop",
    name: "Streamlabs Desktop",
    group: "Services",
  },
  { icon: Drama, id: "vtube", name: "VTube Studio", group: "Services" },
  { icon: Layers, id: "meld", name: "Meld Studio", group: "Services" },
  { icon: Mic, id: "voicemod", name: "Voicemod", group: "Services" },
  { icon: Speech, id: "speakerbot", name: "Speaker.bot", group: "Services" },
  { icon: Video, id: "joysticktv", name: "JoystickTV", group: "Services" },
  { icon: Discord, id: "discord", name: "Discord", group: "Services" },
  { icon: CircleDot, id: "wheel", name: "Streamlabs wheel", group: "Services" },
  { icon: Database, id: "sources", name: "Custom sources", group: "Tools" },
  { icon: Gift, id: "rewards", name: "Rewards & history", group: "Tools" },
] as const;

export type ConnectionPage = (typeof connectionPages)[number];

export const connectionTools = [
  {
    id: "images",
    owner: "obs",
    name: "Managed images",
    icon: Image,
  },
  {
    id: "obs-intake",
    owner: "obs",
    name: "Automation intake",
    icon: Radio,
  },
  {
    id: "intake",
    owner: "twitch",
    name: "Event delivery",
    icon: Radio,
  },
  {
    id: "notifications",
    owner: "twitch",
    name: "Notification metadata",
    icon: Bell,
  },
  {
    id: "ads",
    owner: "twitch",
    name: "Upcoming ads",
    icon: CalendarClock,
  },
  {
    id: "subcounter",
    owner: "twitch",
    name: "Sub counter",
    icon: Hash,
  },
  {
    id: "pyramids",
    owner: "twitch",
    name: "Pyramids",
    icon: Triangle,
  },
  {
    id: "baselines",
    owner: "twitch",
    name: "Reward baselines",
    icon: Gift,
  },
  {
    id: "history-twitch",
    owner: "twitch",
    name: "User history",
    icon: History,
  },
  {
    id: "restorations",
    owner: "twitch",
    name: "Moderator restoration",
    icon: ShieldCheck,
  },
  {
    id: "broadcast",
    owner: "youtube",
    name: "Broadcast monitoring",
    icon: Video,
  },
  {
    id: "subscribers",
    owner: "youtube",
    name: "Subscriber observer",
    icon: Users,
  },
  {
    id: "history-youtube",
    owner: "youtube",
    name: "User history",
    icon: History,
  },
  {
    id: "moderation",
    owner: "kick",
    name: "Moderation inbox",
    icon: MessagesSquare,
  },
  {
    id: "history-kick",
    owner: "kick",
    name: "User history",
    icon: History,
  },
  {
    id: "counters",
    owner: "rewards",
    name: "Reward counters",
    icon: Hash,
  },
  {
    id: "groups",
    owner: "rewards",
    name: "Reward groups",
    icon: FolderOpen,
  },
  {
    id: "firstwords",
    owner: "rewards",
    name: "First Words history",
    icon: History,
  },
] as const satisfies readonly {
  id: string;
  owner: ConnectionPage["id"];
  name: string;
  icon: LucideIcon;
}[];

export type ConnectionTool = (typeof connectionTools)[number];

export const elgatoPanels = [
  { id: "studio", name: "Elgato Studio" },
  { id: "camera", name: "Camera Hub" },
  { id: "wave", name: "Wave Link" },
  { id: "wave3", name: "Wave Link 3" },
  { id: "lights", name: "Control Center" },
  { id: "deck", name: "Stream Deck" },
] as const;
export type ElgatoPanel = (typeof elgatoPanels)[number]["id"];
