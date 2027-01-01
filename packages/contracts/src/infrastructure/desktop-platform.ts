export const DesktopFileName = "app.stream3.desktop.desktop";

/** Desktop binaries and native dependencies are built together on these hosts. */
export function assertDesktopTarget(platform: string, architecture: string) {
  if (
    (platform === "darwin" && architecture === "arm64") ||
    ((platform === "win32" || platform === "linux") && architecture === "x64")
  )
    return;
  throw new Error(
    `Unsupported desktop target: ${platform}/${architecture}. Use macOS ARM64 or Windows/Linux x86-64.`,
  );
}
