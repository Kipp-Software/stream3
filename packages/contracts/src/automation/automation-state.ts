import type { ObsState } from "../editor/overlay";
import type {
  AutomationCondition,
  AutomationRuntimeFields,
} from "./automation";

export const automationObsFields = [
  { name: "obs.connected", label: "Engine connected", type: "boolean" },
  { name: "obs.streaming", label: "Broadcast is live", type: "boolean" },
  { name: "obs.recording", label: "Recording", type: "boolean" },
  { name: "obs.scene", label: "Current scene", type: "string" },
  { name: "obs.fps", label: "Frames per second", type: "number" },
  { name: "obs.cpu", label: "Engine CPU usage (%)", type: "number" },
  {
    name: "obs.stream_duration_ms",
    label: "Stream duration (milliseconds)",
    type: "number",
  },
  { name: "obs.dropped_frames", label: "Dropped frames", type: "number" },
  { name: "obs.total_frames", label: "Total frames", type: "number" },
] as const;

/** Keep external readings in the trusted obs namespace without overwriting native state. */
export function automationObsConditionKey(field: string, connectionId: string) {
  return `obs.${connectionId}.${field.slice(4)}`;
}

/** Disconnection means unknown output state, not confirmation that a stream stopped. */
export function automationObsConditionFields(
  obs: ObsState,
): AutomationRuntimeFields {
  if (!obs.connected) return { "obs.connected": false };
  return {
    "obs.connected": true,
    "obs.streaming": obs.streaming,
    "obs.recording": obs.recording,
    ...(obs.currentScene ? { "obs.scene": obs.currentScene } : {}),
    "obs.fps": obs.fps,
    "obs.cpu": obs.cpu,
    ...(obs.streamDurationMs !== undefined
      ? { "obs.stream_duration_ms": obs.streamDurationMs }
      : {}),
    ...(obs.droppedFrames !== undefined
      ? { "obs.dropped_frames": obs.droppedFrames }
      : {}),
    ...(obs.totalFrames !== undefined
      ? { "obs.total_frames": obs.totalFrames }
      : {}),
  };
}
export const automationObsConditions: readonly {
  key: string;
  label: string;
  condition: AutomationCondition;
}[] = [
  {
    key: "obs.live",
    label: "Broadcast is live",
    condition: { field: "obs.streaming", operator: "equals", value: true },
  },
  {
    key: "obs.offline",
    label: "Broadcast is offline",
    condition: { field: "obs.streaming", operator: "equals", value: false },
  },
  {
    key: "obs.recording",
    label: "Recording is active",
    condition: { field: "obs.recording", operator: "equals", value: true },
  },
  {
    key: "obs.not-recording",
    label: "Recording is inactive",
    condition: { field: "obs.recording", operator: "equals", value: false },
  },
  {
    key: "obs.connected",
    label: "Engine is connected",
    condition: { field: "obs.connected", operator: "equals", value: true },
  },
  {
    key: "obs.disconnected",
    label: "Engine is disconnected",
    condition: { field: "obs.connected", operator: "equals", value: false },
  },
];
