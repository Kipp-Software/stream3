# Rebuild stream3 Capture

Copy the installed engine’s entire `source` directory to a writable folder outside the installation. Work from that copy. The native build uses Node 26.15.1, Git, tar, CMake 3.28+ and the host compiler. On first build allow network access for platform SDKs and dependencies.

- Use Xcode 26.5+, pkg-config and nasm on macOS ARM64.
- On Windows x64 use CMake 4.2+, Visual Studio 2026 with toolset v143 14.44 and Windows SDK 26100. Use a short working path.
- On Ubuntu 24.04 x86-64 install the dependencies in `scripts/engine/ubuntu-dependencies.sh`.

Run the extraction once. It uses the archived revisions and local patches. You can edit the resulting files under `.stream3/runtime/obs` or the native engine under `apps/engine` before compiling.

```sh
node scripts/engine/rebuild.ts --unpack
node scripts/engine/rebuild.ts
```

The native output is written to a new `rebuild` directory. Move that directory aside before rebuilding. The engine expects a private stream3 owner at runtime. Compiling it does not change an installation or start a show.
