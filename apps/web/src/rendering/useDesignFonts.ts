import { useEffect } from "react";
import { assetSource, assetUrl, type Overlay } from "@stream3/contracts";

const loaded = new Map<string, Promise<FontFace>>();
export const designFontFamily = (id: string | undefined) =>
  id ? `"stream3-${id}", sans-serif` : undefined;
export function useDesignFonts(overlay: Overlay, origin: string) {
  const ids = [
    ...new Set(
      overlay.layers.flatMap((layer) =>
        layer.fontAsset ? [layer.fontAsset] : [],
      ),
    ),
  ]
    .sort()
    .join(",");
  useEffect(() => {
    for (const id of ids.split(",").filter(Boolean)) {
      const url = assetUrl(assetSource(id), origin)!;
      if (!loaded.has(url)) {
        const loading = new FontFace(`stream3-${id}`, `url("${url}")`)
          .load()
          .then((font) => {
            document.fonts.add(font);
            return font;
          });
        loaded.set(url, loading);
        void loading.catch(() => {
          loaded.delete(url);
        });
      }
    }
  }, [ids, origin]);
}
