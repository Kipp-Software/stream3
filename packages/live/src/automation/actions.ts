import {
  connectorCatalog,
  isConnectorOperation,
  elgatoActionCatalog,
  automationStepCatalog,
  catalogProperty,
  platformActionCatalog,
  obsRequestIsRead,
  type AutomationStep,
  type AutomationPlanStep,
  type AutomationInput,
  type AutomationRuntimeFields,
  type AutomationPreparedPlan,
} from "@stream3/contracts";

import * as Context from "effect/Context";

import type { Workflow } from "@stream3/workflows";

/** Exhaustive policy makes new variants choose their failure semantics explicitly. */
const stepEffects = {
  ...catalogProperty(automationStepCatalog, "effect"),
  "try-enter": "internal",
  "try-exit": "internal",
  "foreach-enter": "internal",
  "foreach-item": "internal",
  "foreach-exit": "internal",
  "while-limit": "internal",
  "switch-jump": "internal",
  "random-jump": "internal",
  jump: "internal",
  "scope-enter": "internal",
  "scope-exit": "internal",
} as const satisfies Record<
  AutomationPlanStep["type"],
  "external" | "read" | "internal"
>;
type ExternalKind = {
  [K in keyof typeof stepEffects]: (typeof stepEffects)[K] extends "internal"
    ? never
    : K;
}[keyof typeof stepEffects];
export type ExternalStep = Extract<
  AutomationStep,
  { type: Exclude<ExternalKind, "script"> }
>;
export function mayHaveExternalEffect(step: AutomationPlanStep): boolean {
  if (step.type === "core" && isConnectorOperation(step.operation))
    return connectorCatalog[step.operation.type].policy.effect === "write";
  if (
    step.type === "core" &&
    (step.operation.type === "community-request" ||
      step.operation.type === "delete-message" ||
      step.operation.type === "app-file-write" ||
      step.operation.type === "app-sound-play" ||
      step.operation.type === "app-whisper-code" ||
      step.operation.type === "app-image-discord" ||
      step.operation.type === "app-image-resize")
  )
    return true;
  return (
    stepEffects[step.type] === "external" &&
    !(
      step.type === "platform" &&
      platformActionCatalog[step.operation.type].policy.effect === "read"
    ) &&
    !(
      step.type === "elgato" &&
      elgatoActionCatalog[step.operation.type].policy.effect === "read"
    ) &&
    !(step.type === "audio" && step.operation.type === "voices") &&
    !(step.type === "http" && step.request.method === "GET") &&
    !(step.type === "obs-request" && obsRequestIsRead(step.request))
  );
}
/** The runner knows capabilities, never provider sessions or credentials. */
export class AutomationActions extends Context.Service<
  AutomationActions,
  {
    pendingRestore?: (step: AutomationPlanStep) => Workflow<void> | undefined;
    execute: (
      step: ExternalStep,
      identity: string,
      input: AutomationInput,
      cancellation?: AbortSignal,
      observation?: {
        selectionDraw?: number;
        originChain?: readonly string[];
        prepared: (
          fields: AutomationPreparedPlan,
          resultCapacity: AutomationRuntimeFields,
        ) => Workflow<void>;
      },
    ) => Workflow<AutomationRuntimeFields | void>;
  }
>()("stream3/AutomationActions") {}
