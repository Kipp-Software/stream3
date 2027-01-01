#!/usr/bin/env bash
# Stage the engine as a relocatable peer of the server bundle. Do not set
# LD_LIBRARY_PATH globally. Electron, GPU drivers and CEF use separate ABIs.
set -euo pipefail
out="${1:?Expected the CMake installation path}"
install_library() {
  local file="$out/lib/$(basename "$1")"
  install -m 755 "$1" "$file"
  patchelf --set-rpath '$ORIGIN' "$file"
}
for file in .deps/linux/lib/*.so.[0-9]*; do
  if [[ $file =~ \.so\.[0-9]+$ ]]; then install_library "$file"; fi
done
# A developer machine can satisfy unintended codec dependencies that are
# missing on a clean install. Check direct dependencies before using ldd.
for file in "$out"/lib/lib{av,sw}*.so.*; do
  needed=$(patchelf --print-needed "$file")
  while IFS= read -r name; do
    if [[ $name == libvpx.so.* || $name == libx264.so.* ]]; then
      if [[ ! -f "$out/lib/$name" ]]; then
        echo "Unbundled codec dependency $name in $file" >&2
        exit 1
      fi
    fi
  done <<<"$needed"
done
# OBS installs core modules two directories below lib. CEF and its subprocess
# look for sibling resources while FFmpeg and libobs live in the parent tree.
for module in "$out/lib/obs-modules/core/"*.so; do
  if [[ $(basename "$module") != lib* ]]; then
    patchelf --set-rpath '$ORIGIN:$ORIGIN/../..' "$module"
  fi
done
# The upstream CEF archive contains multi-gigabyte debugging sections.
# Keep executable sections, loader metadata and dynamic symbols.
strip --strip-unneeded "$out/lib/obs-modules/core/"lib*.so*
