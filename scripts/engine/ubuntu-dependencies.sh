#!/usr/bin/env bash
set -euo pipefail
# Ubuntu 24.04 release host. Keep the engine independent of any system OBS SDK.
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  ca-certificates git curl cmake ninja-build pkg-config nasm build-essential \
  libglib2.0-dev extra-cmake-modules lsb-release libcurl4-openssl-dev \
  libjansson-dev libx11-xcb-dev libgles2-mesa-dev libwayland-dev \
  libpipewire-0.3-dev libpulse-dev libxcb-xinput-dev libarchive-tools file fakeroot bzip2 python3 libgl1-mesa-dev \
  uthash-dev libsimde-dev libx11-dev libxcb-randr0-dev libxcb-shm0-dev \
  libxcb-xinerama0-dev libxcb-composite0-dev libxinerama-dev libxcb1-dev \
  libxcb-xfixes0-dev libxss-dev libglvnd-dev libxkbcommon-dev libatk1.0-dev \
  libatk-bridge2.0-dev libxcomposite-dev libxdamage-dev libasound2-dev \
  libfontconfig-dev libfreetype6-dev libjack-jackd2-dev libsndio-dev libspeexdsp-dev \
  libpci-dev libudev-dev libv4l-dev libva-dev libdrm-dev uuid-dev \
  nlohmann-json3-dev \
  libffmpeg-nvenc-dev libxkbcommon-x11-dev \
  libxcb-keysyms1 libxcb-image0 libxcb-render-util0 libxcb-xkb1 libvpl-dev libvpl2 libsecret-1-dev libnss3 libgtk-3-0t64 \
  libwayland-egl1 libxcb-cursor0 patchelf libopus-dev libvorbis-dev \
  libssl-dev xz-utils libgbm-dev libxcb-icccm4-dev xvfb xauth mesa-utils dbus-x11
