import * as Schema from "effect/Schema";

export const isLoopback = (url: URL) =>
  ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);

/** Manual browser widgets cannot load local files or impersonate published overlays.
 * CEF reserves http://absolute/ for local file access. Empty clears the widget. */
export function validObsBrowserUrl(value: string) {
  if (value === "") return true;
  if (
    value.length > 4096 ||
    value !== value.trim() ||
    /[\p{Cc}\\]/u.test(value) ||
    !/^https?:\/\//i.test(value) ||
    !URL.canParse(value)
  )
    return false;
  const url = new URL(value);
  return (
    !url.username &&
    !url.password &&
    url.href.length <= 4096 &&
    url.hostname.replace(/\.$/, "") !== "absolute" &&
    !(isLoopback(url) && url.pathname === "/overlay")
  );
}

export const CaptureDeviceSchema = Schema.Literals([
  "screen",
  "camera",
  "microphone",
]);
export type CaptureDevice = typeof CaptureDeviceSchema.Type;
export const CaptureAccessStatusSchema = Schema.Literals([
  "granted",
  "denied",
  "restricted",
  "undetermined",
  "unknown",
]);
export const CaptureAccessSchema = Schema.Struct({
  platform: Schema.Literals(["macos", "windows", "linux"]),
  screen: CaptureAccessStatusSchema,
  camera: CaptureAccessStatusSchema,
  microphone: CaptureAccessStatusSchema,
});
export type CaptureAccess = typeof CaptureAccessSchema.Type;

export function isMacScreenCapture(inputKind: string) {
  return /^screen_capture(?:_v\d+)?$/.test(inputKind);
}

export const visualSourceKind = (kind: unknown) =>
  typeof kind === "string" &&
  /^(macos-avcapture|macos-avcapture-fast|syphon-input|pipewire-camera-source|dshow_input|v4l2_input|game_capture|window_capture|monitor_capture|screen_capture|xshm_input|xcomposite_input|pipewire-screen-capture-source|ffmpeg_source|vlc_source|image_source|slideshow|color_source|text_ft2_source|text_gdiplus)(?:_v\d+)?$/.test(
    kind,
  );

/** Source files are read on this computer. An empty string clears the file. */
export function validObsFilePath(value: string): boolean {
  return (
    value === "" ||
    (value.length <= 4096 &&
      !value.includes("\0") &&
      (/^(?:\/|[a-zA-Z]:[\\/])/.test(value) ||
        /^\\\\[^\\/]+\\[^\\/]+\\/.test(value)))
  );
}

const text = Schema.String.check(Schema.isMaxLength(4096));
export const ObsCreatedPlacementSchema = Schema.Struct({
  overlayId: text,
  layerId: text,
  sceneUuid: text,
  sceneItemId: Schema.Int,
});
export const ObsSourceIdentitySchema = Schema.Struct({
  inputUuid: text,
  inputName: text,
});
export const ObsSourceCreatedSchema = Schema.Struct({
  ...ObsSourceIdentitySchema.fields,
  createdPlacement: ObsCreatedPlacementSchema,
});
export const ObsInputSettingsSchema = Schema.Record(
  Schema.String,
  Schema.Union([text, Schema.Number, Schema.Boolean]),
).check(Schema.isMaxProperties(32));
export const retryCapture = "retry_capture";

export const ObsSourceFieldSchema = Schema.Struct({
  key: text,
  label: text,
  type: Schema.Literals([
    "text",
    "file",
    "url",
    "number",
    "boolean",
    "list",
    "color",
    "button",
  ]),
  refreshOnChange: Schema.optional(Schema.Boolean),
  description: Schema.optional(text),
  min: Schema.optional(Schema.Number),
  max: Schema.optional(Schema.Number),
  step: Schema.optional(Schema.Number),
  options: Schema.Array(
    Schema.Struct({
      label: text,
      value: Schema.Union([text, Schema.Number]),
      disabled: Schema.Boolean,
    }),
  ).check(Schema.isMaxLength(512)),
});
export const ObsSourceConfigurationSchema = Schema.Struct({
  ...ObsSourceIdentitySchema.fields,
  inputKind: text,
  settings: ObsInputSettingsSchema,
  fields: Schema.Array(ObsSourceFieldSchema).check(Schema.isMaxLength(32)),
});
export const ObsSourceCatalogSchema = Schema.Struct({
  kinds: Schema.Array(Schema.Struct({ value: text, label: text })),
  scenes: Schema.Array(Schema.Struct({ value: text, label: text })),
  currentSceneUuid: text,
});
export const ObsSourceCreateSchema = Schema.Struct({
  overlayId: text,
  layerId: text,
  inputKind: text,
  inputName: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(200),
  ),
  sceneUuid: text,
});
export type ObsSourceConfiguration = typeof ObsSourceConfigurationSchema.Type;
export type ObsSourceField = typeof ObsSourceFieldSchema.Type;
export type ObsInputSettings = typeof ObsInputSettingsSchema.Type;
