#!/usr/bin/env bash
set -euo pipefail
# Run inside the pinned engine checkout. Ubuntu 24.04 ships FFmpeg 6.
# Keep the newer libraries private to this distribution.
cache="$PWD/.deps"
prefix="$cache/linux"
mkdir -p "$cache" "$prefix"
fetch_archive() {
  local file="$cache/$1" url=$2 digest=$3
  if [[ ! -f "$file" ]]; then
    curl -fsSL --retry 3 "$url" -o "$file.download"
    mv "$file.download" "$file"
  fi
  echo "$digest  $file" | sha256sum --check -
}
cef=cef_binary_7871_linux_x86_64
fetch_archive "${cef}_v2.tar.xz" "https://cdn-fastly.obsproject.com/downloads/${cef}_v2.tar.xz" \
  3f5c74f8c4c4b24dbbe9ff4cff7ba764aa4d0a72127b96976342e4360e435db3
if [[ ! -e "$cache/$cef/Release/libcef.so" ]]; then
  mkdir -p "$cache/$cef"
  tar --strip-components 1 -xJf "$cache/${cef}_v2.tar.xz" -C "$cache/$cef"
fi
# Ubuntu and Arch carry incompatible encoder and VP9 SONAMEs. Both FFmpeg
# and the native x264 module need the same private codec libraries.
fetch_archive x264.tar.gz https://codeload.github.com/mirror/x264/tar.gz/eaa68fad9e5d201d42fde51665f2d137ae96baf0 \
  580f07f08af23768074e5346bdf32c77b68b4d4e614f4998ea869b02fc29714d
fetch_archive libvpx-1.17.0.tar.gz https://codeload.github.com/webmproject/libvpx/tar.gz/refs/tags/v1.17.0 \
  1020f184046187baa2985dbde38e0691f49c44088bca7a1842b0236c6081dc0a
if [[ ! -e "$prefix/lib/libx264.so.164" ]]; then
  mkdir -p "$cache/x264"
  tar --strip-components 1 -xf "$cache/x264.tar.gz" -C "$cache/x264"
  (
    cd "$cache/x264"
    ./configure --prefix="$prefix" --enable-shared --disable-cli --disable-opencl
    make -j"$(nproc)"
    make install
  )
fi
if [[ ! -e "$prefix/lib/libvpx.so.12" ]]; then
  mkdir -p "$cache/libvpx"
  tar --strip-components 1 -xf "$cache/libvpx-1.17.0.tar.gz" -C "$cache/libvpx"
  (
    cd "$cache/libvpx"
    ./configure --prefix="$prefix" --enable-shared --disable-static --enable-vp9-highbitdepth \
      --disable-examples --disable-tools --disable-unit-tests --disable-docs --as=nasm
    make -j"$(nproc)"
    make install
  )
fi
fetch_archive ffmpeg-8.0.4.tar.xz https://ffmpeg.org/releases/ffmpeg-8.0.4.tar.xz \
  4ac09a40b68b0d5328c195b264ed92021d821bfc26dfba80c3be25c47aec2e3a
fetch_archive nv-codec-headers.tar.gz https://codeload.github.com/FFmpeg/nv-codec-headers/tar.gz/refs/tags/n13.0.19.0 \
  86d15d1a7c0ac73a0eafdfc57bebfeba7da8264595bf531cf4d8db1c22940116
fetch_archive mbedtls-3.6.8.tar.bz2 https://github.com/Mbed-TLS/mbedtls/releases/download/mbedtls-3.6.8/mbedtls-3.6.8.tar.bz2 \
  bc54b818e87f49c0b3281dd85d24adaede0e63b4e822e3fbd49c005a38b9595b
if [[ ! -e "$prefix/lib/cmake/MbedTLS/MbedTLSConfig.cmake" ]]; then
  mkdir -p "$cache/mbedtls"
  tar --strip-components 1 -xf "$cache/mbedtls-3.6.8.tar.bz2" -C "$cache/mbedtls"
  cmake -S "$cache/mbedtls" -B "$cache/mbedtls/build" -G Ninja \
    -DCMAKE_INSTALL_PREFIX="$prefix" -DCMAKE_INSTALL_LIBDIR=lib -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_POSITION_INDEPENDENT_CODE=ON -DENABLE_TESTING=OFF -DENABLE_PROGRAMS=OFF
  cmake --build "$cache/mbedtls/build" --parallel "$(nproc)"
  cmake --install "$cache/mbedtls/build"
fi
key="$(sha256sum "$0" | cut -d' ' -f1)"
if [[ -e "$prefix/$key" ]]; then exit 0; fi
mkdir -p "$cache/ffmpeg" "$cache/nv-codec-headers"
tar --strip-components 1 -xf "$cache/ffmpeg-8.0.4.tar.xz" -C "$cache/ffmpeg"
tar --strip-components 1 -xf "$cache/nv-codec-headers.tar.gz" -C "$cache/nv-codec-headers"
make -C "$cache/nv-codec-headers" install PREFIX="$prefix"
export PKG_CONFIG_PATH="$prefix/lib/pkgconfig:${PKG_CONFIG_PATH:-}"
cd "$cache/ffmpeg"
# libvpl's pkg-config file can put the system library directory ahead of
# libvpx when linking libavfilter. Keep all codec consumers on the same ABI.
./configure --prefix="$prefix" --enable-shared --disable-static --disable-debug --disable-doc \
  --extra-cflags="-I$prefix/include" --extra-ldflags="-L$prefix/lib" \
  --disable-programs --disable-autodetect --enable-gpl --enable-version3 --enable-openssl \
  --enable-libx264 --enable-libvpx --enable-libopus --enable-libvorbis --enable-zlib \
  --enable-vaapi --enable-libdrm --enable-libvpl --enable-ffnvcodec --enable-nvenc
make -j"$(nproc)"
make install
touch "$prefix/$key"
