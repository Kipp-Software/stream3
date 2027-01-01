import { scriptExample } from "./automation-script";
import { newElgatoOperation } from "./automation-elgato";
import { newAutomationObsRequest } from "./automation-obs-request";
import {
  automationStepCatalog,
  type AutomationStep,
  type AutomationCondition,
} from "./automation";
import { extendCatalog, catalogProperty } from "./automation-catalog-core";
import { platformActionCatalog as platformOperations } from "./automation-platform-catalog";
export const newAutomationCondition = (): AutomationCondition => ({
  field: "",
  operator: "exists",
  value: null,
});
const defaults = {
  script: () => ({
    type: "script",
    source: scriptExample,
    capabilities: { variables: [], operations: [] },
    output: "script",
  }),
  elgato: () => ({
    type: "elgato",
    operation: newElgatoOperation("control-center-status"),
    output: "elgato",
  }),
  "first-words-reset": () => ({
    type: "first-words-reset",
    provider: "kick",
    policy: "until-reset",
  }),
  "streamlabs-wheel": () => ({ type: "streamlabs-wheel" }),
  calculate: () => ({
    type: "calculate",
    key: "result",
    operation: { type: "arithmetic", operator: "add", left: "0", right: "1" },
  }),
  signal: () => ({
    type: "signal",
    operation: { type: "wait", name: "", correlation: "", timeoutMs: 60000 },
    output: "signal",
  }),
  try: () => ({ type: "try" }),
  catch: () => ({ type: "catch", outcome: "failure" }),
  foreach: () => ({
    type: "foreach",
    collection: "{{local.items}}",
    item: "item",
    maxItems: 100,
  }),
  repeat: () => ({ type: "repeat", count: 2 }),
  while: () => ({
    type: "while",
    condition: newAutomationCondition(),
    maxIterations: 10,
  }),
  break: () => ({ type: "break" }),
  continue: () => ({ type: "continue" }),
  log: () => ({ type: "log", message: "", fields: {} }),
  switch: () => ({ type: "switch", field: "name" }),
  case: () => ({ type: "case", value: "" }),
  default: () => ({ type: "default" }),
  random: () => ({ type: "random" }),
  choice: () => ({ type: "choice", weight: 1 }),
  midi: () => ({
    type: "midi",
    message: { port: "", channel: 1, kind: "note-on", number: 60, value: 127 },
  }),
  "core-control": () => ({
    type: "core-control",
    operation: { type: "queue-get", queue: "default" },
    output: "queue",
  }),
  "core-desktop": () => ({
    type: "core-desktop",
    operation: { type: "file-exists", path: "" },
    output: "file",
  }),
  core: () => ({
    type: "core",
    operation: { type: "clear-temporary", scope: "global" },
    output: "core",
  }),
  points: () => ({
    type: "points",
    operation: { type: "definition-get", definition: "Points" },
    output: "points",
  }),
  quote: () => ({
    type: "quote",
    operation: { type: "random" },
    output: "quote",
  }),
  audio: () => ({
    type: "audio",
    operation: { type: "sound", assetId: "", deviceId: "", volume: 1 },
  }),
  discord: () => ({ type: "discord", connectionId: "discord", content: "" }),
  http: () => ({
    type: "http",
    request: { url: "", method: "GET", select: {} },
  }),
  platform: () => ({
    type: "platform",
    operation: platformOperations.title.create(),
  }),
  chat: () => ({ type: "chat", provider: "twitch", text: "Thanks, {{name}}!" }),
  "obs-request": () => ({
    type: "obs-request",
    request: newAutomationObsRequest("GetStudioModeEnabled"),
    output: "obs",
  }),
  "obs-read": () => ({
    type: "obs-read",
    operation: { type: "status" },
    output: "obs",
  }),
  obs: () => ({ type: "obs", operation: { type: "scene", name: "BRB" } }),
  delay: () => ({ type: "delay", milliseconds: 1000 }),
  value: () => ({
    type: "value",
    scope: "global",
    key: "count",
    operation: "increment",
    value: 1,
  }),
  if: () => ({ type: "if", condition: newAutomationCondition() }),
  else: () => ({ type: "else" }),
  end: () => ({ type: "end" }),
  condition: () => ({
    type: "condition",
    condition: newAutomationCondition(),
    skip: 0,
  }),
  call: () => ({ type: "call", automationId: "" }),
  enqueue: () => ({
    type: "enqueue",
    automationId: "",
    completion: { type: "wait", timeoutMs: 60000 },
    output: "child",
  }),
  alert: () => ({ type: "alert", overlayId: "", layerId: "" }),
  stop: () => ({ type: "stop" }),
} satisfies {
  [K in AutomationStep["type"]]: () => Extract<AutomationStep, { type: K }>;
};
export const automationActionCatalog = extendCatalog(
  automationStepCatalog,
  Object.fromEntries(
    Object.entries(defaults).map(([id, create]) => [id, { create }]),
  ) as { [K in keyof typeof defaults]: { create: (typeof defaults)[K] } },
);
export const automationStepDefaults = catalogProperty(
  automationActionCatalog,
  "create",
);
