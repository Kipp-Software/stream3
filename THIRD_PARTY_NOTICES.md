# Third-party notices

The desktop build collects license and notice files from production npm packages in `DEPENDENCY_NOTICES.txt`.

### Desktop workspace font

The desktop workspace bundles Inter 4.1 under the SIL Open Font License 1.1. The packaged license is in `web/licenses/Inter.txt`. [Inter release](https://github.com/rsms/inter/releases/tag/v4.1)

### Local media routing and portrait encoding

- [MediaMTX 1.21.1](https://github.com/bluenviron/mediamtx/releases/tag/v1.21.1), MIT license. Its archive license is copied into `dist/media`.
- macOS: [FFmpeg 7.1.2](https://ffmpeg.org/releases/) and [x264](https://github.com/mirror/x264/tree/31e19f92f00c7003fa115047ce50978bc98c3a0d), built as a separate GPL executable without nonfree components. Exact source archives, configure arguments, and the build script are included under `dist/media/source`; FFmpeg and x264 license notices are beside the executable.
- Linux/Windows: pinned binaries from [ffmpeg-static b6.1.1](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1). Their platform-specific LICENSE and README accompany the executable. Preserve the upstream source and redistribution requirements when producing releases for these platforms.

These media components retain their own licenses; stream3's license does not replace them.

### YouTube live chat

Google's `youtube.proto` sample is distributed under the Apache License 2.0. The protocol source is adapted from [Google's Streaming Live Chat guide](https://developers.google.com/youtube/v3/live/streaming-live-chat), with the required Duration import added. The license is retained in `packages/live/src/accounts/youtube-LICENSE.txt` and copied beside the packaged protocol.

### Built-in production engine

The separate stream3 Capture executable links directly to libobs and uses browser, capture, rendering and output modules from [OBS Studio 33.0.3](https://github.com/obsproject/obs-studio/tree/33.0.3). Changes include a private profile, app-managed lifetime, permission checks, isolated browser rendering, program preview and control transport. OBS Studio and the stream3 engine are GPL-2.0-or-later. Refer to the individual upstream license files for plugin and dependency terms. OBS Studio is a project of the OBS contributors. This distribution is maintained by stream3.

The installed engine's `source/` directory contains upstream source archives, `revisions.json`, `COPYING`, [the engine](apps/engine), [patches and build scripts](scripts/engine) and platform dependency sources and notices. These include the corresponding FFmpeg and x264 sources. See the [build requirements](README.md#build-from-source). Chromium Embedded Framework license and credits are under `source/licenses/cef`.

Vendored PicoSHA2 at commit `161cb3fc4170fa7a3eca9e582cebd27cc4d1fe29` is MIT licensed. Its copyright and permission notice are retained in `apps/engine/vendor/picosha2/LICENSE`. The license file SHA-256 is `6c30eb1f37554ec4199cb82a8c86d9e7a852da78a757832bebb03ac9ddc44ff1`.

### Native input

[libuiohook](https://github.com/kwhat/libuiohook) (LGPL-3.0) provides optional global keyboard and mouse input and key injection. Source and license files are retained with the native module in `dist/node_modules/uiohook-napi`.
