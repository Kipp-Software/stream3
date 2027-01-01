/** Public links are navigation intents only. Never forward arbitrary paths or parameters. */
export const studioConnections = [
  "obs",
  "obs-studio",
  "remote",
  "twitch",
  "youtube",
  "kick",
  "kofi",
  "patreon",
  "fourthwall",
  "streamelements",
  "streamlabs",
  "vtube",
  "meld",
  "voicemod",
  "speakerbot",
  "streamlabs-desktop",
  "joysticktv",
  "discord",
  "wheel",
  "sources",
  "rewards",
] as const;
export const studioDevices = [
  "studio",
  "camera",
  "wave",
  "wave3",
  "lights",
  "deck",
] as const;

export const studioTools = {
  images: "obs",
  "obs-intake": "obs",
  intake: "twitch",
  notifications: "twitch",
  ads: "twitch",
  subcounter: "twitch",
  pyramids: "twitch",
  baselines: "twitch",
  "history-twitch": "twitch",
  restorations: "twitch",
  broadcast: "youtube",
  subscribers: "youtube",
  "history-youtube": "youtube",
  moderation: "kick",
  "history-kick": "kick",
  counters: "rewards",
  groups: "rewards",
  firstwords: "rewards",
} as const satisfies Record<string, (typeof studioConnections)[number]>;
const automationViews = ["actions", "commands", "audience", "runs"] as const;
const sharingViews = [
  "sounds",
  "controls",
  "midi",
  "quotes",
  "values",
  "import",
] as const;

export type StudioLink =
  | { page: "home" | "live" | "studio" | "settings" }
  | {
      page: "connections";
      target?: {
        id: (typeof studioConnections)[number];
        role?: "channel" | "bot";
        tool?: keyof typeof studioTools;
      };
    }
  | {
      page: "automations";
      target?:
        | { view: (typeof automationViews)[number] }
        | { view: "sharing"; section: (typeof sharingViews)[number] };
    }
  | { page: "devices"; device?: (typeof studioDevices)[number] }
  | { page: "apps"; appId?: string };

const prefix = "stream3://open/";
/** Match the literal wire format before ANY URL normalization (including dot segments). */
export function parseStudioLink(raw: string): StudioLink | undefined {
  if (typeof raw !== "string" || raw.length > 160 || !raw.startsWith(prefix))
    return;
  const parts = raw.slice(prefix.length).split("/");
  if (parts.some((part) => !part || /[^a-z0-9_.-]/.test(part))) return;
  const [page, id, detail, tool] = parts;
  if (parts.length === 1) {
    switch (page) {
      case "home":
      case "live":
      case "settings":
      case "connections":
      case "automations":
      case "apps":
      case "devices":
        return { page };
      case "overlays":
        return { page: "studio" };
    }
  }
  if (!id) return;
  switch (page) {
    case "connections": {
      const key = studioConnections.find((value) => value === id);
      if (!key) return;
      if (parts.length === 2) return { page, target: { id: key } };
      if (
        parts.length === 3 &&
        (detail === "bot" || detail === "channel") &&
        (key === "twitch" || key === "youtube" || key === "kick")
      )
        return { page, target: { id: key, role: detail } };
      if (
        parts.length === 4 &&
        detail === "tools" &&
        tool &&
        Object.hasOwn(studioTools, tool)
      ) {
        const name = tool as keyof typeof studioTools;
        if (studioTools[name] === key)
          return { page, target: { id: key, tool: name } };
      }
      return;
    }
    case "automations": {
      const view = automationViews.find((value) => value === id);
      if (parts.length === 2 && view) return { page, target: { view } };
      const section = sharingViews.find((value) => value === detail);
      if (parts.length === 3 && id === "sharing" && section)
        return { page, target: { view: "sharing", section } };
      return;
    }
    case "devices": {
      const device = studioDevices.find((value) => value === id);
      if (parts.length === 2 && device) return { page, device };
      return;
    }
    case "apps":
      if (
        parts.length === 2 &&
        id.length <= 80 &&
        /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/.test(id)
      )
        return { page, appId: id };
  }
}

export function studioLinkUrl(link: StudioLink): string {
  let path: string = link.page === "studio" ? "overlays" : link.page;
  switch (link.page) {
    case "connections": {
      const target = link.target;
      if (target) {
        path += "/" + target.id;
        if (target.role) path += "/" + target.role;
        if (target.tool) path += "/tools/" + target.tool;
      }
      break;
    }
    case "automations": {
      if (link.target)
        path +=
          "/" +
          link.target.view +
          (link.target.view === "sharing" ? "/" + link.target.section : "");
      break;
    }
    case "devices":
      if (link.device) path += "/" + link.device;
      break;
    case "apps":
      if (link.appId) path += "/" + link.appId;
      break;
  }
  const url = prefix + path;
  if (!parseStudioLink(url)) throw new Error("Invalid stream3 link");
  return url;
}
