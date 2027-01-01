import type { StudioLink } from "@stream3/contracts";
import type { WorkspacePreferences } from "./preferences";
import {
  connectionPages,
  connectionTools,
  elgatoPanels,
} from "../connections/destinations";
import { automationViews, sharingSections } from "../automation/destinations";
import {
  Blocks,
  Cable,
  House,
  MonitorCog,
  PanelsTopLeft,
  Radio,
  Settings,
  Workflow,
} from "lucide-react";

export const workspaces = [
  {
    id: "home",
    label: "Home",
    icon: House,
    keywords: "setup start onboarding",
  },
  {
    id: "live",
    label: "Live",
    icon: Radio,
    keywords: "stream chat scenes broadcast built-in native engine",
  },
  {
    id: "studio",
    label: "Overlays",
    icon: PanelsTopLeft,
    keywords: "editor designs layers",
  },
  {
    id: "automations",
    label: "Automations",
    icon: Workflow,
    keywords: "workflow",
  },
] as const;

export const integrations = [
  {
    id: "connections",
    label: "Connections",
    icon: Cable,
    keywords: "accounts channel bot integrations",
  },
  { id: "apps", label: "Apps", icon: Blocks, keywords: "community extensions" },
  {
    id: "devices",
    label: "Devices & services",
    icon: MonitorCog,
    keywords: "elgato webhooks plugins",
  },
] as const;

export const settings = {
  id: "settings",
  label: "Settings",
  icon: Settings,
  keywords: "preferences about theme version",
} as const;
export const destinations = [...workspaces, ...integrations, settings];
export type Destination = (typeof destinations)[number];
export type Page = Destination["id"];

/** Choices organize shortcuts. Direct links and the jump palette always keep
 * the full catalog, and an active production must retain its stop controls. */
export function workspaceNavigation(
  choices: WorkspacePreferences,
  current: Page,
  onAir: boolean,
) {
  const all = !choices?.length;
  const obs = !!choices?.includes("obs-studio");
  const native = all || choices.includes("native");
  const overlays = all || choices.includes("overlays");
  const preferred = {
    home: true,
    live: native || onAir,
    studio: overlays,
    automations: all || obs || choices.includes("automations"),
  };
  return {
    primary: workspaces.filter(({ id }) => preferred[id] || id === current),
    more: workspaces.filter(({ id }) => !preferred[id] && id !== current),
    pins: overlays,
    showEngine: native || current === "live" || onAir,
    initialConnection: obs
      ? ("obs-studio" as const)
      : native
        ? ("obs" as const)
        : ("twitch" as const),
  };
}

export function currentPage(pathname: string): Page {
  return (
    destinations.find(
      ({ id }) => pathname === `/${id}` || pathname === `/${id}/`,
    )?.id ?? "home"
  );
}

export function studioLinkLabel(link: StudioLink) {
  const fallback = destinations.find((item) => item.id === link.page)!.label;
  switch (link.page) {
    case "connections": {
      const target = link.target;
      if (!target) return fallback;
      if (target.tool)
        return connectionTools.find((tool) => tool.id === target.tool)!.name;
      const name = connectionPages.find((item) => item.id === target.id)!.name;
      return target.role ? name + " " + target.role : name;
    }
    case "devices":
      return (
        elgatoPanels.find((item) => item.id === link.device)?.name ?? fallback
      );
    case "automations": {
      const target = link.target;
      if (!target) return fallback;
      return target.view === "sharing"
        ? sharingSections.find((item) => item.value === target.section)!.label
        : automationViews.find((item) => item.value === target.view)!.label;
    }
    case "apps":
      return link.appId ?? fallback;
    default:
      return fallback;
  }
}
