const jpeg = "data:image/jpeg;base64,";
export const programSize = { width: 640, height: 360 } as const;

// Native in current Chromium. Older browsers can decode the same bytes.
function jpegBytes(encoded: string) {
  const { fromBase64 } = Uint8Array as Uint8ArrayConstructor & {
    fromBase64?: (text: string) => Uint8Array<ArrayBuffer>;
  };
  if (fromBase64) return fromBase64(encoded);
  const raw = atob(encoded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** One decoded picture for Program, the saved crop and the expanded view.
 * Never assign successive JPEGs to DOM URLs or retain a history of images. */
export class ProgramPicture {
  private bitmap?: ImageBitmap;
  private encoded?: string;
  private readonly views = new Set<CanvasRenderingContext2D>();

  // React attaches each visible canvas once. A new view can immediately
  // display the last good frame even while paused or retrying.
  attach = (canvas: HTMLCanvasElement | null) => {
    // These JPEGs are decoded in memory and replaced every frame. Prefer a
    // CPU-backed surface so Chromium doesn't cache a new GPU texture for each.
    const view = canvas?.getContext("2d", {
      alpha: false,
      willReadFrequently: true,
    });
    if (!canvas || !view) return;
    const redraw = () => {
      if (this.bitmap) view.drawImage(this.bitmap, 0, 0);
    };
    this.views.add(view);
    canvas.addEventListener("contextrestored", redraw);
    redraw();
    return () => {
      this.views.delete(view);
      canvas.removeEventListener("contextrestored", redraw);
    };
  };

  async show(image: string, signal: AbortSignal) {
    if (image === this.encoded) return;
    let bitmap: ImageBitmap;
    try {
      if (!image.startsWith(jpeg)) throw new Error();
      const bytes = jpegBytes(image.slice(jpeg.length));
      bitmap = await createImageBitmap(
        new Blob([bytes], { type: "image/jpeg" }),
      );
      if (
        bitmap.width !== programSize.width ||
        bitmap.height !== programSize.height
      ) {
        bitmap.close();
        throw new Error();
      }
    } catch {
      throw new Error("The preview image could not be decoded.");
    }
    if (signal.aborted) {
      bitmap.close();
      signal.throwIfAborted();
    }
    this.bitmap?.close();
    this.bitmap = bitmap;
    this.encoded = image;
    for (const view of this.views) view.drawImage(bitmap, 0, 0);
  }

  clear() {
    this.bitmap?.close();
    this.bitmap = undefined;
    this.encoded = undefined;
  }
}
