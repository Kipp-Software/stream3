/** The supervisor and release checks resolve the same release-relative paths. */
export function engineLayout(platform: NodeJS.Platform) {
  switch (platform) {
    case "darwin": {
      const contents = "Stream3Engine.app/Contents";
      return {
        executable: contents + "/MacOS/Stream3Engine",
        module: (name: string) =>
          `${contents}/PlugIns/${name}.plugin/Contents/MacOS/${name}`,
      };
    }
    case "win32":
      return {
        executable: "bin/64bit/stream3-engine.exe",
        module: (name: string) => `core/${name}/${name}.dll`,
      };
    case "linux":
      return {
        executable: "bin/stream3-engine",
        module: (name: string) => `lib/obs-modules/core/${name}.so`,
      };
    default:
      throw new Error("Unsupported production platform");
  }
}
export function engineFiles(platform: NodeJS.Platform) {
  const layout = engineLayout(platform);
  return [
    layout.executable,
    ...(platform === "darwin"
      ? [
          "Stream3Engine.app/Contents/MacOS/obs-ffmpeg-mux",
          "Stream3Engine.app/Contents/Frameworks/libobs.framework/libobs",
          "Stream3Engine.app/Contents/Frameworks/libobs-opengl.dylib",
          "Stream3Engine.app/Contents/Frameworks/libobs-metal.dylib",
          ...["mac-avcapture", "mac-capture", "mac-videotoolbox"].map(
            layout.module,
          ),
          "Stream3Engine.app/Contents/Frameworks/Chromium Embedded Framework.framework/Chromium Embedded Framework",
          "Stream3Engine.app/Contents/Frameworks/Stream3Engine Helper (Renderer).app/Contents/MacOS/Stream3Engine Helper (Renderer)",
          "Stream3Engine.app/Contents/PlugIns/rtmp-services.plugin/Contents/Resources/services.json",
        ]
      : []),
    ...(platform === "linux"
      ? [
          "bin/obs-ffmpeg-mux",
          "lib/libobs.so.30",
          "lib/libobs-opengl.so.30",
          ...[
            "linux-capture",
            "linux-pipewire",
            "linux-pulseaudio",
            "linux-v4l2",
          ].map(layout.module),
          "lib/libavcodec.so.62",
          "lib/libx264.so.164",
          "lib/libvpx.so.12",
          "lib/obs-modules/core/obs-browser-page",
          "lib/obs-modules/core/libcef.so",
          "share/obs/obs-modules/core/rtmp-services/services.json",
        ]
      : []),
    ...(platform === "win32"
      ? [
          "bin/64bit/obs.dll",
          "bin/64bit/libobs-d3d11.dll",
          "bin/64bit/libobs-winrt.dll",
          "bin/64bit/libobs-opengl.dll",
          "bin/64bit/w32-pthreads.dll",
          "bin/64bit/msvcp140.dll",
          "bin/64bit/vcruntime140.dll",
          "bin/64bit/vcruntime140_1.dll",
          "bin/64bit/libcurl.dll",
          "bin/64bit/obs-ffmpeg-mux.exe",
          // The pinned FFmpeg binaries also import x264, RIST, SRT and zlib.
          "bin/64bit/avcodec-62.dll",
          "bin/64bit/avdevice-62.dll",
          "bin/64bit/avfilter-11.dll",
          "bin/64bit/avformat-62.dll",
          "bin/64bit/avutil-60.dll",
          "bin/64bit/swresample-6.dll",
          "bin/64bit/swscale-9.dll",
          "bin/64bit/libx264-164.dll",
          "bin/64bit/librist.dll",
          "bin/64bit/srt.dll",
          "bin/64bit/zlib.dll",
          "core/win-capture/win-capture.dll",
          ...["32", "64"].flatMap((bits) => [
            `core/win-capture/data/graphics-hook${bits}.dll`,
            `core/win-capture/data/inject-helper${bits}.exe`,
            `core/win-capture/data/get-graphics-offsets${bits}.exe`,
          ]),
          "core/win-dshow/win-dshow.dll",
          "core/win-wasapi/win-wasapi.dll",
          "core/obs-browser/chrome_elf.dll",
          "core/obs-browser/chrome_100_percent.pak",
          "core/obs-browser/chrome_200_percent.pak",
          "core/obs-browser/dxcompiler.dll",
          "core/obs-browser/dxil.dll",
          "core/obs-browser/libEGL.dll",
          "core/obs-browser/libGLESv2.dll",
          "core/obs-browser/v8_context_snapshot.bin",
          "core/obs-browser/icudtl.dat",
          "core/obs-browser/resources.pak",
          "core/obs-browser/locales/en-US.pak",
          "core/obs-browser/obs-browser-page.exe",
          "core/obs-browser/libcef.dll",
          "core/rtmp-services/data/services.json",
        ]
      : []),
    ...[
      "obs-browser",
      "obs-ffmpeg",
      "obs-outputs",
      "obs-x264",
      "obs-transitions",
      "obs-filters",
      "image-source",
      "rtmp-services",
    ].map(layout.module),
    "source/apps/engine/main.cpp",
    "source/obs-studio.tar.gz",
    "source/COPYING",
    "source/README.md",
    "source/scripts/engine/rebuild.ts",
  ];
}
