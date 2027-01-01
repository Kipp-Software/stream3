import * as Schema from "effect/Schema";
import type { PluginAsset } from "./assets";

const key = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_.-]{0,63}$/));
const label = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(80),
);
const kind = Schema.Literals(["image", "video", "audio", "font"]);
const framing = {
  title: Schema.optional(Schema.String.check(Schema.isMaxLength(80))),
  fit: Schema.optional(Schema.Literals(["cover", "contain"])),
  zoom: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 25, maximum: 300 })),
  ),
  volume: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  ),
  loop: Schema.optional(Schema.Boolean),
};
export const PluginLibrarySchema = Schema.Array(
  Schema.Struct({
    id: key,
    label,
    accept: Schema.Array(kind).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(4),
    ),
    initial: Schema.optional(key),
    ...framing,
  }),
).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(32),
  Schema.makeFilter(
    (slots) =>
      (slots.every(
        (slot) =>
          !["constructor", "prototype"].includes(slot.id) &&
          new Set(slot.accept).size === slot.accept.length,
      ) &&
        new Set(slots.map((s) => s.id)).size === slots.length) ||
      "Use unique media slots and media types",
  ),
);
export type PluginLibrarySlot = (typeof PluginLibrarySchema.Type)[number];
export const PluginLibraryValuesSchema = Schema.Record(
  key,
  Schema.Struct({
    ...framing,
    source: Schema.optional(Schema.Literals(["initial", "file", "text"])),
  }),
).check(
  Schema.makeFilter(
    (values) =>
      Object.keys(values).length <= 32 || "Use up to 32 library values",
  ),
);
export type PluginLibraryValues = typeof PluginLibraryValuesSchema.Type;
export function pluginAssetKind(
  asset: PluginAsset,
): PluginLibrarySlot["accept"][number] {
  if (asset.mime.startsWith("video/")) return "video";
  if (asset.mime.startsWith("audio/")) return "audio";
  if (asset.mime.startsWith("font/")) return "font";
  return "image";
}
export type LibraryComponent = {
  assets?: readonly PluginAsset[];
  library?: readonly PluginLibrarySlot[];
  libraryValues?: PluginLibraryValues;
};
export const libraryPath = (slot: string) => "@" + slot;
export function libraryValues(component: LibraryComponent) {
  return Object.fromEntries(
    (component.library ?? []).map((slot) => {
      const value = component.libraryValues?.[slot.id];
      const source = value?.source ?? "initial";
      const path =
        source === "file"
          ? libraryPath(slot.id)
          : source === "initial"
            ? slot.initial
            : undefined;
      const asset = component.assets?.find((a) => a.path === path);
      return [
        slot.id,
        {
          ...(asset ? { asset: asset.path, mime: asset.mime } : {}),
          kind: asset ? pluginAssetKind(asset) : "text",
          title: value?.title ?? slot.title ?? "",
          fit: value?.fit ?? slot.fit ?? "cover",
          zoom: value?.zoom ?? slot.zoom ?? 100,
          volume: value?.volume ?? slot.volume ?? 100,
          loop: value?.loop ?? slot.loop ?? false,
        },
      ];
    }),
  );
}
export function checkPluginLibrary(component: LibraryComponent) {
  const { library = [], assets = [], libraryValues: values = {} } = component;
  if (new Set(assets.map((a) => a.path)).size !== assets.length)
    return "Component asset aliases must be unique";
  if (Object.keys(values).some((id) => !library.some((slot) => slot.id === id)))
    return "Unknown media slot";
  for (const a of assets)
    if (
      a.path.startsWith("@") &&
      !library.some(
        (s) => libraryPath(s.id) === a.path && values[s.id]?.source === "file",
      )
    )
      return "Unassigned replacement media";
  for (const slot of library) {
    if (
      slot.initial &&
      !assets.some(
        (a) =>
          a.path === slot.initial && slot.accept.includes(pluginAssetKind(a)),
      )
    )
      return "Invalid initial media for " + slot.label;
    if (
      values[slot.id]?.source === "file" &&
      !assets.some(
        (a) =>
          a.path === libraryPath(slot.id) &&
          slot.accept.includes(pluginAssetKind(a)),
      )
    )
      return "Invalid replacement media for " + slot.label;
  }
}
// Carry only compatible owner choices across an explicit catalog update.
export function preservePluginLibrary(
  component: LibraryComponent,
  previous?: LibraryComponent,
) {
  if (!component.library || !previous?.libraryValues) return {};
  const values: Record<string, PluginLibraryValues[string]> = {};
  const assets = [...(component.assets ?? [])];
  for (const slot of component.library) {
    const chosen = previous.libraryValues[slot.id];
    if (!chosen) continue;
    if (chosen.source === "file") {
      const asset = previous.assets?.find(
        (a) => a.path === libraryPath(slot.id),
      );
      if (!asset || !slot.accept.includes(pluginAssetKind(asset))) continue;
      assets.push(asset);
    }
    values[slot.id] = chosen;
  }
  return Object.keys(values).length
    ? { libraryValues: values, ...(assets.length ? { assets } : {}) }
    : {};
}
