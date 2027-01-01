import { elgatoActionCatalog } from "./automation-elgato";
import { coreControlActionCatalog } from "./automation-core-controls";
import { pointsActionCatalog } from "./automation-points";
import { coreOperationCatalog } from "./automation-core";
import { coreDesktopActionCatalog } from "./automation-core-desktop";
import { signalActionCatalog } from "./automation-signals";
import { schemaFieldNames } from "./automation-catalog-core";
import {
  audioActionCatalog,
  automationOperationCatalog,
  obsActionCatalog,
  obsReadCatalog,
  quoteActionCatalog,
} from "./automation-operation-catalog";
import { platformActionCatalog } from "./automation-platform-catalog";
import { automationObsRequestFields } from "./automation-obs-request";
import type { AutomationSaved, AutomationStep } from "./automation";

type OutputStep = Extract<AutomationStep, { output?: string }>;
type Context = { definitions: readonly AutomationSaved[] };
type Results = {
  [K in OutputStep["type"]]: (
    step: Extract<OutputStep, { type: K }>,
    context: Context,
  ) => readonly string[];
};
const locals = (id: string, context: Context) =>
  (
    context.definitions.find((item) => item.definition.id === id)?.definition
      .steps ?? []
  ).flatMap((step) =>
    step.type === "calculate" ||
    (step.type === "value" && step.scope === "local")
      ? [step.key]
      : [],
  );
/** Static fields come from result schemas; only data-dependent projections need a selector. */
const results = {
  value: (step) =>
    step.operation === "compare-set"
      ? ["before", "after", "applied", "beforeExists", "afterExists"]
      : ["before", "after"],
  script: () => [],
  points: (step) =>
    schemaFieldNames(pointsActionCatalog[step.operation.type].output),
  core: (step) =>
    schemaFieldNames(coreOperationCatalog[step.operation.type].output),
  elgato: (step) =>
    schemaFieldNames(elgatoActionCatalog[step.operation.type].output),
  "core-desktop": (step) =>
    schemaFieldNames(coreDesktopActionCatalog[step.operation.type].output),
  "core-control": (step) =>
    schemaFieldNames(coreControlActionCatalog[step.operation.type].output),
  platform: (step) =>
    schemaFieldNames(platformActionCatalog[step.operation.type].output),
  obs: (step) => schemaFieldNames(obsActionCatalog[step.operation.type].output),
  "obs-read": (step) =>
    schemaFieldNames(obsReadCatalog[step.operation.type].output),
  audio: (step) =>
    schemaFieldNames(audioActionCatalog[step.operation.type].output),
  quote: (step) =>
    schemaFieldNames(quoteActionCatalog[step.operation.type].output),
  "obs-request": (step) => automationObsRequestFields(step.request),
  http: (step) => ["status", ...Object.keys(step.request.select)],
  chat: () => schemaFieldNames(automationOperationCatalog["chat.send"].output),
  discord: () =>
    schemaFieldNames(automationOperationCatalog["discord.send"].output),
  alert: () =>
    schemaFieldNames(automationOperationCatalog["alert.play"].output),
  midi: () => schemaFieldNames(automationOperationCatalog["midi.send"].output),
  "streamlabs-wheel": () =>
    schemaFieldNames(
      automationOperationCatalog["streamlabs-wheel.spin"].output,
    ),
  "first-words-reset": () =>
    schemaFieldNames(automationOperationCatalog["first-words.reset"].output),
  call: (step, context) => locals(step.automationId, context),
  enqueue: (step, context) =>
    step.completion.type === "wait"
      ? [
          "runId",
          "status",
          "completionReason",
          ...locals(step.automationId, context),
        ]
      : ["runId"],
  signal: (step) =>
    schemaFieldNames(signalActionCatalog[step.operation.type].output),
} satisfies Results;

export function automationResultFields(
  step: AutomationStep,
  definitions: readonly AutomationSaved[] = [],
): readonly string[] {
  if (!("output" in step) || !step.output) return [];
  const handler = results[step.type] as (
    step: OutputStep,
    context: Context,
  ) => readonly string[];
  return handler(step, { definitions });
}
