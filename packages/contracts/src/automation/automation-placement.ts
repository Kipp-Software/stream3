import * as Schema from "effect/Schema";

const platformGroups = {
  channel: { label: "Channel", order: 10 },
  chat: { label: "Chat", order: 20 },
  moderation: { label: "Moderation", order: 30 },
  rewards: { label: "Rewards", order: 40 },
  polls: { label: "Polls and predictions", order: 50 },
  audience: { label: "Audience", order: 60 },
  guests: { label: "Guests", order: 70 },
  clips: { label: "Clips", order: 80 },
  connection: { label: "Connection", order: 90 },
} as const;
/** Navigation metadata is independent of saved instructions and execution policy. */
export const automationRoots = {
  twitch: {
    order: 10,
    label: "Twitch",
    groups: platformGroups,
    configured: true,
  },
  youtube: {
    order: 20,
    label: "YouTube",
    groups: platformGroups,
    configured: true,
  },
  kick: {
    order: 30,
    label: "Kick",
    groups: platformGroups,
    configured: true,
  },
  obs: {
    order: 40,
    label: "Production",
    configured: true,
    groups: {
      scenes: { label: "Scenes and sources", order: 10 },
      audio: { label: "Audio", order: 20 },
      outputs: { label: "Streaming and recording", order: 30 },
      state: { label: "State", order: 40 },
      requests: { label: "Requests and events", order: 50 },
    },
  },
  streamelements: {
    order: 50,
    label: "StreamElements",
    configured: true,
    groups: { events: { label: "Events", order: 10 } },
  },
  streamlabs: {
    order: 60,
    label: "Streamlabs",
    configured: true,
    groups: {
      events: { label: "Events", order: 10 },
      wheel: { label: "Wheel", order: 20 },
    },
  },
  "streamlabs-desktop": {
    order: 61,
    label: "Streamlabs Desktop",
    configured: true,
    groups: {
      controls: { label: "Production", order: 10 },
      events: { label: "Events", order: 20 },
    },
  },
  vtube: {
    order: 63,
    label: "VTube Studio",
    configured: true,
    groups: {
      controls: { label: "Controls", order: 10 },
      events: { label: "Events", order: 20 },
    },
  },
  meld: {
    order: 64,
    label: "Meld Studio",
    configured: true,
    groups: {
      controls: { label: "Controls", order: 10 },
      events: { label: "Events", order: 20 },
    },
  },
  voicemod: {
    order: 65,
    label: "Voicemod",
    configured: true,
    groups: {
      controls: { label: "Controls", order: 10 },
      events: { label: "Events", order: 20 },
    },
  },
  speakerbot: {
    order: 66,
    label: "Speaker.bot",
    configured: true,
    groups: {
      controls: { label: "Controls", order: 10 },
      events: { label: "Events", order: 20 },
    },
  },
  joysticktv: {
    order: 62,
    label: "JoystickTV",
    configured: true,
    groups: {
      controls: { label: "Channel", order: 10 },
      events: { label: "Events", order: 20 },
    },
  },
  discord: {
    order: 70,
    label: "Discord",
    configured: true,
    groups: { messages: { label: "Messages", order: 10 } },
  },
  "elgato-studio": {
    order: 80,
    label: "Elgato Studio",
    configured: true,
    groups: { studio: { label: "Studio", order: 10 } },
  },
  "elgato-camera-hub": {
    order: 81,
    label: "Elgato Camera Hub",
    configured: true,
    groups: { camera: { label: "Camera Hub", order: 10 } },
  },
  "elgato-control-center": {
    order: 82,
    label: "Elgato Control Center",
    configured: true,
    groups: { lights: { label: "Lights", order: 10 } },
  },
  "elgato-wave-link": {
    order: 83,
    label: "Elgato Wave Link",
    configured: true,
    groups: { wave: { label: "Audio", order: 10 } },
  },
  "elgato-wave-link-3": {
    order: 84,
    label: "Elgato Wave Link 3",
    configured: true,
    groups: { wave3: { label: "Audio", order: 10 } },
  },
  "elgato-stream-deck": {
    order: 85,
    label: "Elgato Stream Deck",
    configured: true,
    groups: {
      deck: { label: "Buttons", order: 10 },
      mcp: { label: "MCP", order: 20 },
    },
  },
  flow: {
    order: 90,
    label: "Flow",
    configured: false,
    groups: {
      conditions: { label: "Conditions", order: 10 },
      loops: { label: "Loops", order: 20 },
      execution: { label: "Execution", order: 30 },
    },
  },
  data: {
    order: 100,
    label: "Data",
    configured: false,
    groups: {
      variables: { label: "Variables", order: 10 },
      numbers: { label: "Numbers", order: 20 },
      text: { label: "Text", order: 30 },
      collections: { label: "Collections", order: 40 },
    },
  },
  automations: {
    order: 110,
    label: "Automations",
    configured: false,
    groups: {
      run: { label: "Run", order: 10 },
      schedule: { label: "Schedule", order: 20 },
      controls: { label: "Controls", order: 30 },
      signals: { label: "Signals and events", order: 40 },
    },
  },
  stream: {
    order: 120,
    label: "Stream tools",
    configured: false,
    groups: {
      alerts: { label: "Alerts", order: 10 },
      audio: { label: "Audio", order: 20 },
      points: { label: "Points", order: 30 },
      quotes: { label: "Quotes", order: 40 },
      audience: { label: "Cross-platform audience", order: 50 },
    },
  },
  system: {
    order: 130,
    label: "System",
    configured: false,
    groups: {
      desktop: { label: "Desktop", order: 10 },
      files: { label: "Files and processes", order: 20 },
      http: { label: "HTTP", order: 30 },
      websocket: { label: "WebSocket", order: 40 },
      midi: { label: "MIDI", order: 50 },
      events: { label: "Custom events", order: 60 },
      logs: { label: "Logs", order: 70 },
    },
  },
} as const;
export type AutomationRoot = keyof typeof automationRoots;
export type AutomationGroup<Root extends AutomationRoot> =
  keyof (typeof automationRoots)[Root]["groups"];
export type AutomationPlacement = {
  [Root in AutomationRoot]: {
    root: Root;
    group: AutomationGroup<Root>;
    order?: number;
  };
}[AutomationRoot];
export type AutomationPlatformGroup = keyof typeof platformGroups;
// Object.entries loses key/value correlation; this is the single schema construction boundary.
export const AutomationPlacementSchema = Schema.Union(
  Object.entries(automationRoots).map(([root, definition]) =>
    Schema.Struct({
      root: Schema.Literal(root),
      group: Schema.Literals(Object.keys(definition.groups)),
      order: Schema.optional(Schema.Number),
    }),
  ),
) as Schema.Schema<AutomationPlacement>;
export function automationGroup(placement: AutomationPlacement): {
  label: string;
  order: number;
} {
  const groups: Readonly<Record<string, { label: string; order: number }>> =
    automationRoots[placement.root].groups;
  return groups[placement.group];
}
export function compareAutomationPlacement(
  a: { placement: AutomationPlacement; label: string },
  b: { placement: AutomationPlacement; label: string },
): number {
  return (
    automationRoots[a.placement.root].order -
      automationRoots[b.placement.root].order ||
    automationGroup(a.placement).order - automationGroup(b.placement).order ||
    (a.placement.order ?? 0) - (b.placement.order ?? 0) ||
    a.label.localeCompare(b.label)
  );
}
export function automationPlacementAvailable(
  placement: AutomationPlacement,
  configured: ReadonlySet<AutomationRoot>,
): boolean {
  return (
    !automationRoots[placement.root].configured ||
    configured.has(placement.root)
  );
}
