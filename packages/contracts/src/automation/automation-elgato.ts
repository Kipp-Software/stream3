import {
  elgatoStudioOperationSchemas,
  elgatoStudioActionCatalog,
  elgatoStudioExecutionOutput,
  isElgatoStudioOperation,
} from "./automation-elgato-studio";
import {
  cameraHubOperationSchemas,
  cameraHubActionCatalog,
  cameraHubExecutionOutput,
  isCameraHubOperation,
} from "./automation-elgato-camera-hub";
import {
  isElgatoMcpOperation,
  elgatoMcpDraftOperationSchemas,
  elgatoMcpOperationSchemas,
  elgatoMcpActionCatalog,
} from "./automation-elgato-mcp";
import {
  isStreamDeckOperation,
  streamDeckPageSize,
  streamDeckDraftOperationSchemas,
  streamDeckOperationSchemas,
  streamDeckActionCatalog,
} from "./automation-elgato-stream-deck";
import {
  waveLink3ExecutionOutput,
  isWaveLink3Operation,
  waveLink3OperationSchemas,
  waveLink3ActionCatalog,
} from "./automation-elgato-wave-link-3";
import {
  controlCenterExecutionOutput,
  isControlCenterOperation,
  controlCenterOperationSchemas,
  controlCenterActionCatalog,
} from "./automation-elgato-control-center";
import {
  waveLinkOperationSchemas,
  waveLinkActionCatalog,
  waveLinkExecutionOutput,
  isWaveLinkOperation,
} from "./automation-elgato-wave-link";

import type { AutomationRuntimeFields } from "./automation-value";

import { catalogSchema, defineCatalog } from "./automation-catalog-core";

export const elgatoOperationSchemas = defineCatalog({
  ...elgatoStudioOperationSchemas,
  ...cameraHubOperationSchemas,
  ...waveLinkOperationSchemas,
  ...elgatoMcpOperationSchemas,
  ...controlCenterOperationSchemas,
  ...waveLink3OperationSchemas,
  ...streamDeckOperationSchemas,
});
export const ElgatoOperationSchema = catalogSchema(elgatoOperationSchemas);
export const ElgatoOperationDraftSchema = catalogSchema({
  ...elgatoOperationSchemas,
  ...streamDeckDraftOperationSchemas,
  ...elgatoMcpDraftOperationSchemas,
});
export type ElgatoOperation = typeof ElgatoOperationSchema.Type;
export const elgatoActionCatalog = defineCatalog({
  ...elgatoStudioActionCatalog,
  ...cameraHubActionCatalog,
  ...waveLinkActionCatalog,
  ...elgatoMcpActionCatalog,
  ...controlCenterActionCatalog,
  ...waveLink3ActionCatalog,
  ...streamDeckActionCatalog,
});
export const elgatoOperationChoices = Object.entries(elgatoActionCatalog).map(
  ([value, entry]) => ({
    value: value as ElgatoOperation["type"],
    label: entry.label,
    placement: entry.placement,
  }),
);
export function newElgatoOperation(
  type: ElgatoOperation["type"],
): ElgatoOperation {
  return elgatoActionCatalog[type].create();
}

export function elgatoExecutionOutput(
  operation: ElgatoOperation,
  mode: "capacity" | "preview",
): AutomationRuntimeFields | undefined {
  if (isElgatoStudioOperation(operation))
    return elgatoStudioExecutionOutput(operation, mode);
  if (isCameraHubOperation(operation))
    return cameraHubExecutionOutput(operation, mode);
  if (isControlCenterOperation(operation))
    return controlCenterExecutionOutput(operation, mode);
  if (isWaveLinkOperation(operation))
    return waveLinkExecutionOutput(operation, mode);
  if (isWaveLink3Operation(operation))
    return waveLink3ExecutionOutput(operation, mode);
  if (operation.type === "stream-deck-resources")
    return mode === "capacity"
      ? {
          revision: "a".repeat(16),
          resources: Array.from({ length: streamDeckPageSize }, () => ({
            kind: "profile",
            id: "x".repeat(100),
            name: "x".repeat(100),
            deviceType: 100,
          })),
          nextOffset: 160,
        }
      : { revision: "0".repeat(16), resources: [], nextOffset: null };
  if (isStreamDeckOperation(operation))
    return {
      ...(operation.type === "stream-deck-assign"
        ? { assignmentId: mode === "capacity" ? "a".repeat(100) : "" }
        : {}),
      sent: mode === "capacity",
      matched: mode === "capacity" ? 128 : 0,
    };
  if (isElgatoMcpOperation(operation))
    return operation.type === "stream-deck-mcp-list"
      ? { tools: mode === "capacity" ? "x".repeat(10000) : "[]" }
      : {
          acknowledged: mode === "capacity",
          result: mode === "capacity" ? "x".repeat(10000) : "{}",
        };
  return undefined;
}
