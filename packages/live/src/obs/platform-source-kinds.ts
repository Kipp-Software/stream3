import type { Field } from "./source-creation.ts";

type SourceKind = { label: string; fields: Field[] };
const list = (key: string, label: string): Field => ({
  key,
  label,
  type: "list",
});
const toggle = (key: string, label: string): Field => ({
  key,
  label,
  type: "boolean",
});

const device = list("device_id", "Device");
const deviceTiming = toggle("use_device_timing", "Use device timestamps");
const captureMethod = list("method", "Capture method");
const captureCursor = toggle("capture_cursor", "Show cursor");
const x11Cursor = toggle("show_cursor", "Show cursor");
const windowChoice = list("window", "Window");
const priority = list("priority", "Window match priority");
const gameMode = {
  ...list("capture_mode", "Capture mode"),
  refreshOnChange: true,
};
const alsaDevice = { ...device, refreshOnChange: true };
const sampleRate = list("rate", "Sample rate");
const x11Display = {
  label: "Display capture (X11)",
  fields: [list("screen", "Display"), x11Cursor],
};

// The desktop portal owns selection and permission on the computer running Live.
function pipeWireCapture(label: string, button: string): SourceKind {
  return {
    label,
    fields: [
      {
        key: "Reload",
        label: button,
        type: "button",
        description:
          "Choose what to share in the system picker on this computer.",
      },
      toggle("ShowCursor", "Show cursor"),
    ],
  };
}

export const platformSourceKinds = {
  wasapi_input_capture: { label: "Microphone", fields: [device, deviceTiming] },
  wasapi_output_capture: {
    label: "Desktop audio",
    fields: [device, deviceTiming],
  },
  wasapi_process_output_capture: {
    label: "Application audio",
    fields: [list("window", "Application"), priority],
  },
  pulse_input_capture: { label: "Microphone", fields: [device] },
  pulse_output_capture: { label: "Desktop audio", fields: [device] },
  alsa_input_capture: {
    label: "Microphone (ALSA)",
    fields: [alsaDevice, sampleRate],
  },
  jack_output_capture: {
    label: "Audio input (JACK)",
    fields: [
      { key: "channels", label: "Channels", type: "number", min: 1, max: 8 },
      toggle("startjack", "Start the JACK server if needed"),
    ],
  },
  dshow_input: {
    label: "Video capture device",
    fields: [
      list("video_device_id", "Device"),
      toggle("flip_vertically", "Flip vertically"),
      toggle("deactivate_when_not_showing", "Deactivate when hidden"),
    ],
  },
  v4l2_input: {
    label: "Video capture device",
    fields: [device, toggle("buffering", "Use buffering")],
  },
  "pipewire-camera-source": {
    label: "Camera (PipeWire)",
    fields: [list("device_id", "Camera")],
  },
  monitor_capture: {
    label: "Display capture",
    fields: [list("monitor_id", "Display"), captureMethod, captureCursor],
  },
  window_capture: {
    label: "Window capture",
    fields: [
      windowChoice,
      captureMethod,
      priority,
      toggle("cursor", "Show cursor"),
      toggle("client_area", "Capture client area only"),
    ],
  },
  game_capture: {
    label: "Game capture",
    fields: [gameMode, captureCursor],
  },
  xshm_input: x11Display,
  xcomposite_input: {
    label: "Window capture (X11)",
    fields: [
      list("capture_window", "Window"),
      x11Cursor,
      toggle("include_border", "Include window border"),
    ],
  },
  "pipewire-screen-capture-source": pipeWireCapture(
    "Screen capture (PipeWire)",
    "Choose screen or window…",
  ),
} satisfies Record<string, SourceKind>;

export function platformSourceFields(
  kind: string,
  settings: Record<string, unknown>,
): Field[] | undefined {
  if (kind === "game_capture" && settings.capture_mode === "window")
    return [gameMode, windowChoice, priority, captureCursor];
  if (kind === "alsa_input_capture" && settings.device_id === "__custom__")
    return [
      alsaDevice,
      { key: "custom_pcm", label: "Custom PCM", type: "text" },
      sampleRate,
    ];
  return undefined;
}
