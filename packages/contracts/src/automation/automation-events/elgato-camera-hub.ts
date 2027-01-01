import * as Schema from "effect/Schema";
import { defineIntegration } from "../automation-integration";
import { defineSchemaEvent } from "../automation-event-fields";
import { AutomationValueSchema } from "../automation-value";
const event = (name: string, label: string) =>
  defineSchemaEvent({
    source: "elgato",
    event: `camera-hub.${name}`,
    visibility: "restricted",
    delivery: "durable",
    payload: Schema.Struct({
      deviceId: Schema.String,
      value: AutomationValueSchema,
    }),
    example: { deviceId: "camera", value: 50 },
    presets: [
      {
        placement: { root: "elgato-camera-hub", group: "camera" },
        key: `elgato:camera-hub.${name}`,
        source: "elgato",
        event: `camera-hub.${name}`,
        label,
      },
    ],
  });
export const cameraHubAutomationEvents = defineIntegration("elgato", {
  events: {
    "camera-hub.error": event("error", "Camera Hub error"),
    "camera-hub.prompter.font-color-changed": event(
      "prompter.font-color-changed",
      "Camera Hub font color changed",
    ),
    "camera-hub.webcam.anti-flicker-changed": event(
      "webcam.anti-flicker-changed",
      "Camera Hub anti-flicker changed",
    ),
    "camera-hub.webcam.noise-reduction-enabled": event(
      "webcam.noise-reduction-enabled",
      "Camera Hub noise reduction enabled",
    ),
    "camera-hub.webcam.noise-reduction-disabled": event(
      "webcam.noise-reduction-disabled",
      "Camera Hub noise reduction disabled",
    ),
    "camera-hub.connected": event("connected", "Camera Hub Connected"),
    "camera-hub.disconnected": event("disconnected", "Camera Hub Disconnected"),
    "camera-hub.prompter.auto-scroll-chapter-disabled": event(
      "prompter.auto-scroll-chapter-disabled",
      "Camera Hub Auto Scroll Chapter Disabled",
    ),
    "camera-hub.prompter.auto-scroll-chapter-enabled": event(
      "prompter.auto-scroll-chapter-enabled",
      "Camera Hub Auto Scroll Chapter Enabled",
    ),
    "camera-hub.prompter.auto-scroll-disabled": event(
      "prompter.auto-scroll-disabled",
      "Camera Hub Auto Scroll Disabled",
    ),
    "camera-hub.prompter.auto-scroll-enabled": event(
      "prompter.auto-scroll-enabled",
      "Camera Hub Auto Scroll Enabled",
    ),
    "camera-hub.prompter.background-color-changed": event(
      "prompter.background-color-changed",
      "Camera Hub Background Color Changed",
    ),
    "camera-hub.prompter.brightness-changed": event(
      "prompter.brightness-changed",
      "Camera Hub Brightness Changed",
    ),
    "camera-hub.prompter.channels-changed": event(
      "prompter.channels-changed",
      "Camera Hub Channels Changed",
    ),
    "camera-hub.prompter.connected": event(
      "prompter.connected",
      "Camera Hub Connected",
    ),
    "camera-hub.prompter.contrast-changed": event(
      "prompter.contrast-changed",
      "Camera Hub Contrast Changed",
    ),
    "camera-hub.prompter.crosshair-color-changed": event(
      "prompter.crosshair-color-changed",
      "Camera Hub Crosshair Color Changed",
    ),
    "camera-hub.prompter.crosshair-disabled": event(
      "prompter.crosshair-disabled",
      "Camera Hub Crosshair Disabled",
    ),
    "camera-hub.prompter.crosshair-enabled": event(
      "prompter.crosshair-enabled",
      "Camera Hub Crosshair Enabled",
    ),
    "camera-hub.prompter.crosshair-image-changed": event(
      "prompter.crosshair-image-changed",
      "Camera Hub Crosshair Image Changed",
    ),
    "camera-hub.prompter.disconnected": event(
      "prompter.disconnected",
      "Camera Hub Disconnected",
    ),
    "camera-hub.prompter.font-changed": event(
      "prompter.font-changed",
      "Camera Hub Font Changed",
    ),
    "camera-hub.prompter.font-size-changed": event(
      "prompter.font-size-changed",
      "Camera Hub Font Size Changed",
    ),
    "camera-hub.prompter.horizontal-margin-changed": event(
      "prompter.horizontal-margin-changed",
      "Camera Hub Horizontal Margin Changed",
    ),
    "camera-hub.prompter.line-spacing-changed": event(
      "prompter.line-spacing-changed",
      "Camera Hub Line Spacing Changed",
    ),
    "camera-hub.prompter.mode-changed": event(
      "prompter.mode-changed",
      "Camera Hub Mode Changed",
    ),
    "camera-hub.prompter.opacity-changed": event(
      "prompter.opacity-changed",
      "Camera Hub Opacity Changed",
    ),
    "camera-hub.prompter.scroll-speed-changed": event(
      "prompter.scroll-speed-changed",
      "Camera Hub Scroll Speed Changed",
    ),
    "camera-hub.prompter.selected-channel-changed": event(
      "prompter.selected-channel-changed",
      "Camera Hub Selected Channel Changed",
    ),
    "camera-hub.prompter.selected-chapter-changed": event(
      "prompter.selected-chapter-changed",
      "Camera Hub Selected Chapter Changed",
    ),
    "camera-hub.prompter.selected-script-changed": event(
      "prompter.selected-script-changed",
      "Camera Hub Selected Script Changed",
    ),
    "camera-hub.prompter.vertical-margin-changed": event(
      "prompter.vertical-margin-changed",
      "Camera Hub Vertical Margin Changed",
    ),
    "camera-hub.webcam.activated": event(
      "webcam.activated",
      "Camera Hub Webcam Activated",
    ),
    "camera-hub.webcam.ar-lens-changed": event(
      "webcam.ar-lens-changed",
      "Camera Hub AR Lens Changed",
    ),
    "camera-hub.webcam.auto-exposure-disabled": event(
      "webcam.auto-exposure-disabled",
      "Camera Hub Auto Exposure Disabled",
    ),
    "camera-hub.webcam.auto-exposure-enabled": event(
      "webcam.auto-exposure-enabled",
      "Camera Hub Auto Exposure Enabled",
    ),
    "camera-hub.webcam.auto-focus-disabled": event(
      "webcam.auto-focus-disabled",
      "Camera Hub Auto Focus Disabled",
    ),
    "camera-hub.webcam.auto-focus-enabled": event(
      "webcam.auto-focus-enabled",
      "Camera Hub Auto Focus Enabled",
    ),
    "camera-hub.webcam.auto-white-balance-disabled": event(
      "webcam.auto-white-balance-disabled",
      "Camera Hub Auto White Balance Disabled",
    ),
    "camera-hub.webcam.auto-white-balance-enabled": event(
      "webcam.auto-white-balance-enabled",
      "Camera Hub Auto White Balance Enabled",
    ),
    "camera-hub.webcam.bitrate-changed": event(
      "webcam.bitrate-changed",
      "Camera Hub Bitrate Changed",
    ),
    "camera-hub.webcam.brightness-changed": event(
      "webcam.brightness-changed",
      "Camera Hub Brightness Changed",
    ),
    "camera-hub.webcam.contrast-changed": event(
      "webcam.contrast-changed",
      "Camera Hub Contrast Changed",
    ),
    "camera-hub.webcam.deactivated": event(
      "webcam.deactivated",
      "Camera Hub Webcam Deactivated",
    ),
    "camera-hub.webcam.exposure-auto-lock-disabled": event(
      "webcam.exposure-auto-lock-disabled",
      "Camera Hub Exposure Auto Lock Disabled",
    ),
    "camera-hub.webcam.exposure-auto-lock-enabled": event(
      "webcam.exposure-auto-lock-enabled",
      "Camera Hub Exposure Auto Lock Enabled",
    ),
    "camera-hub.webcam.flash-disabled": event(
      "webcam.flash-disabled",
      "Camera Hub Flash Disabled",
    ),
    "camera-hub.webcam.flash-enabled": event(
      "webcam.flash-enabled",
      "Camera Hub Flash Enabled",
    ),
    "camera-hub.webcam.flipped": event("webcam.flipped", "Camera Hub Flipped"),
    "camera-hub.webcam.focus-changed": event(
      "webcam.focus-changed",
      "Camera Hub Focus Changed",
    ),
    "camera-hub.webcam.iso-changed": event(
      "webcam.iso-changed",
      "Camera Hub ISO Changed",
    ),
    "camera-hub.webcam.lens-changed": event(
      "webcam.lens-changed",
      "Camera Hub Lens Changed",
    ),
    "camera-hub.webcam.live-iso-changed": event(
      "webcam.live-iso-changed",
      "Camera Hub Live ISO Changed",
    ),
    "camera-hub.webcam.live-shutter-speed-changed": event(
      "webcam.live-shutter-speed-changed",
      "Camera Hub Live Shutter Speed Changed",
    ),
    "camera-hub.webcam.live-white-balance-changed": event(
      "webcam.live-white-balance-changed",
      "Camera Hub Live White Balance Changed",
    ),
    "camera-hub.webcam.live-white-balance-tint-changed": event(
      "webcam.live-white-balance-tint-changed",
      "Camera Hub Live White Balance Tint Changed",
    ),
    "camera-hub.webcam.mirrored": event(
      "webcam.mirrored",
      "Camera Hub Mirrored",
    ),
    "camera-hub.webcam.overscan-changed": event(
      "webcam.overscan-changed",
      "Camera Hub Overscan Changed",
    ),
    "camera-hub.webcam.pan-changed": event(
      "webcam.pan-changed",
      "Camera Hub Pan Changed",
    ),
    "camera-hub.webcam.saturation-changed": event(
      "webcam.saturation-changed",
      "Camera Hub Saturation Changed",
    ),
    "camera-hub.webcam.selected-webcam-changed": event(
      "webcam.selected-webcam-changed",
      "Camera Hub Selected Webcam Changed",
    ),
    "camera-hub.webcam.sharpness-changed": event(
      "webcam.sharpness-changed",
      "Camera Hub Sharpness Changed",
    ),
    "camera-hub.webcam.shutter-speed-changed": event(
      "webcam.shutter-speed-changed",
      "Camera Hub Shutter Speed Changed",
    ),
    "camera-hub.webcam.snapshot-taken": event(
      "webcam.snapshot-taken",
      "Camera Hub Snapshot Taken",
    ),
    "camera-hub.webcam.tilt-changed": event(
      "webcam.tilt-changed",
      "Camera Hub Tilt Changed",
    ),
    "camera-hub.webcam.white-balance-changed": event(
      "webcam.white-balance-changed",
      "Camera Hub White Balance Changed",
    ),
    "camera-hub.webcam.white-balance-tint-changed": event(
      "webcam.white-balance-tint-changed",
      "Camera Hub White Balance Tint Changed",
    ),
    "camera-hub.webcam.zoom-changed": event(
      "webcam.zoom-changed",
      "Camera Hub Zoom Changed",
    ),
  },
  operations: {},
}).events;
