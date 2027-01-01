import { type ObsInputSettings, validObsBrowserUrl } from "@stream3/contracts";
import type { Field } from "./source-creation.ts";

const file = (key: string, label: string): Field => ({
  key,
  label,
  type: "file",
  description: "Full file path on this computer.",
});
const dimension = (key: string, label: string): Field => ({
  key,
  label,
  type: "number",
  min: 1,
  max: 4096,
  step: 1,
});
const clearUrl = "about:blank";
export const browserDefaults = {
  stream3Widget: true,
  reroute_audio: true,
  url: clearUrl,
  is_local_file: false,
  width: 800,
  height: 600,
  shutdown: true,
  restart_when_active: false,
  webpage_control_level: 0,
};

/** Native widgets require explicit ownership. OBS Studio can also have
 * ordinary browser inputs, but both targets must protect published overlays. */
export function isBrowserWidget(
  settings: Record<string, unknown>,
  target: "native" | "external" = "native",
) {
  return (
    (target === "external" || settings.stream3Widget === true) &&
    !settings.stream3Composition &&
    settings.is_local_file !== true &&
    typeof settings.url === "string" &&
    (settings.url === clearUrl || validObsBrowserUrl(settings.url))
  );
}

export const commonSourceKinds = {
  browser_source: {
    label: "Browser",
    fields: [
      {
        key: "url",
        label: "Widget URL",
        type: "url",
        description:
          "Use a trusted HTTP or HTTPS address. Widget links are saved with the scene and included in backups.",
      },
      dimension("width", "Width"),
      dimension("height", "Height"),
      { key: "shutdown", label: "Unload when hidden", type: "boolean" },
      {
        key: "restart_when_active",
        label: "Refresh when shown",
        type: "boolean",
      },
    ],
  },
  image_source: { label: "Image", fields: [] },
  ffmpeg_source: { label: "Media file", fields: [] },
  color_source: {
    label: "Color",
    fields: [
      { key: "color", label: "Color", type: "color" },
      dimension("width", "Width"),
      dimension("height", "Height"),
    ],
  },
  text_ft2_source: { label: "Text", fields: [] },
  text_gdiplus: { label: "Text", fields: [] },
} satisfies Record<string, { label: string; fields: Field[] }>;

export function commonSourceFields(
  kind: string,
  settings: Record<string, unknown>,
): Field[] | undefined {
  switch (kind) {
    case "image_source":
      return [file("file", "Image path")];
    case "ffmpeg_source": {
      const media = file("local_file", "Media path");
      return [
        settings.is_local_file === false
          ? {
              ...media,
              description:
                "Choosing a local file replaces the current network input.",
            }
          : media,
        { key: "looping", label: "Loop", type: "boolean" },
        {
          key: "restart_on_activate",
          label: "Restart when shown",
          type: "boolean",
        },
        {
          key: "clear_on_media_end",
          label: "Hide when playback ends",
          type: "boolean",
        },
      ];
    }
    case "text_ft2_source":
    case "text_gdiplus": {
      const freeType = kind === "text_ft2_source";
      const key = freeType ? "from_file" : "read_from_file";
      const colors: Field[] = freeType
        ? [
            { key: "color1", label: "Top color", type: "color" },
            { key: "color2", label: "Bottom color", type: "color" },
          ]
        : [{ key: "color", label: "Color", type: "color" }];
      return [
        {
          key,
          label: "Read from file",
          type: "boolean",
          refreshOnChange: true,
        },
        settings[key] === true
          ? file(freeType ? "text_file" : "file", "Text file")
          : { key: "text", label: "Text", type: "text" },
        ...colors,
      ];
    }
  }
}

// OBS ignores local_file on a network source until local playback is enabled.
// Do not expose the existing network input, which can contain credentials.
export function commonSourcePatch(kind: string, settings: ObsInputSettings) {
  if (kind === "browser_source" && typeof settings.url === "string")
    return {
      ...settings,
      url: settings.url ? new URL(settings.url).href : clearUrl,
      is_local_file: false,
    };
  return kind === "ffmpeg_source" && settings.local_file !== undefined
    ? { ...settings, is_local_file: true }
    : settings;
}
