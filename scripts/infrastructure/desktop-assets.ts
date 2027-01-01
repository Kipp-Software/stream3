import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

export async function buildDesktopAssets(directory: string) {
  await mkdir(directory, { recursive: true });
  await copyFile("resources/icon.png", join(directory, "icon.png"));
  await copyFile(
    "apps/desktop/src/splash.html",
    join(directory, "splash.html"),
  );
  await copyFile(
    "brand/ink/transparent/stream3-on-ink.svg",
    join(directory, "stream3-on-ink.svg"),
  );

  // macOS tints the alpha mask. Keep the short mark uncropped at both scales.
  for (const scale of [1, 2]) {
    const size = 16 * scale;
    await sharp("brand/ink/one-color/s3-solid-ink.svg")
      .resize(size, size, { fit: "contain", background: "transparent" })
      .withMetadata({ density: 72 * scale })
      .png()
      .toFile(
        join(
          directory,
          scale === 1 ? "trayTemplate.png" : "trayTemplate@2x.png",
        ),
      );
  }
  // At tray size, use the full tile without the launcher's shadow margins.
  await sharp("brand/ink/icon/s3-rounded-ink.svg")
    .resize(32, 32)
    .png()
    .toFile(join(directory, "tray.png"));
}
