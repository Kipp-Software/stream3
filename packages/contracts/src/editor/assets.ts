import * as Schema from "effect/Schema";
import { OverlaySchema, type Overlay } from "./overlay";
import {
  CommunityAssetPayloadSchema,
  type PluginAsset,
} from "../plugins/assets";

export const AssetSchema = Schema.Struct({
  id: Schema.String,
  overlayId: Schema.String,
  name: Schema.String,
  kind: Schema.Literals(["image", "font"]),
  mime: Schema.String,
  bytes: Schema.Number,
  hash: Schema.String,
  createdAt: Schema.String,
});
export type Asset = Schema.Schema.Type<typeof AssetSchema>;
export const ComponentAssetsSchema = Schema.Array(
  CommunityAssetPayloadSchema,
).check(Schema.isMaxLength(128));
export const DesignBundleSchema = Schema.Struct({
  format: Schema.Literal("stream3.design"),
  version: Schema.Literal(1),
  overlay: OverlaySchema,
  componentAssets: Schema.optional(ComponentAssetsSchema),
  assets: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      hash: Schema.String,
      data: Schema.String,
    }),
  ),
});
export type DesignBundle = Schema.Schema.Type<typeof DesignBundleSchema>;
/** Shared by export, import and publication. Paths are local aliases. */
export function overlayComponentAssets(overlay: Overlay) {
  const references = new Map<string, PluginAsset>();
  for (const layer of overlay.layers) {
    if (layer.kind !== "plugin") continue;
    const component = layer.plugin.manifest.components.find(
      (c) => c.id === layer.plugin.componentId,
    );
    if (component?.html === undefined) continue;
    for (const asset of component.assets ?? []) {
      const previous = references.get(asset.hash);
      if (
        previous &&
        (previous.bytes !== asset.bytes || previous.mime !== asset.mime)
      )
        throw new Error("Conflicting component media descriptions");
      references.set(asset.hash, asset);
    }
  }
  return references;
}
export const assetIdPattern =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export const managedAssetId = (source: string | undefined) =>
  source?.startsWith("asset:") && assetIdPattern.test(source.slice(6))
    ? source.slice(6)
    : null;
export const assetSource = (id: string) => `asset:${id}`;
export function assetUrl(source: string | undefined, origin = "") {
  const id = managedAssetId(source);
  return id ? `${origin.replace(/\/$/, "")}/design-assets/${id}` : source;
}
export const overlayAssetIds = (overlay: Overlay) => [
  ...new Set(
    overlay.layers
      .flatMap((layer) => [
        managedAssetId(layer.source),
        layer.fontAsset ?? null,
      ])
      .filter((id): id is string => !!id),
  ),
];
