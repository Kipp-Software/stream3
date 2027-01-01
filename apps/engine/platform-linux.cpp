// SPDX-License-Identifier: GPL-2.0-or-later
#include "platform.hpp"
#include <obs-nix-platform.h>
#include <glib.h>
#include <poll.h>
#include <wayland-client.h>
#include <X11/Xlib.h>
#include <cstdlib>
#include <stdexcept>
#include <string_view>

namespace stream3::engine {
static Display *x11;
static wl_display *wayland;
void openPlatform() {
  XInitThreads();
  const auto *session = std::getenv("XDG_SESSION_TYPE");
  if (std::getenv("WAYLAND_DISPLAY") && (!session || std::string_view(session) != "x11"))
    wayland = wl_display_connect(nullptr);
  if (wayland) {
    obs_set_nix_platform(OBS_NIX_PLATFORM_WAYLAND);
    obs_set_nix_platform_display(wayland);
  } else {
    x11 = XOpenDisplay(nullptr);
    if (!x11)
      throw std::runtime_error("No graphical session available.");
    obs_set_nix_platform(OBS_NIX_PLATFORM_X11_EGL);
    obs_set_nix_platform_display(x11);
  }
}
void modulesReady() {
}
void pumpPlatform(void (*tick)()) {
  // PipeWire portal replies arrive on the default GLib context.
  for (int i = 0; i < 32 && g_main_context_iteration(nullptr, FALSE); ++i) {
  }
  if (wayland) {
    wl_display_flush(wayland);
    pollfd fd{wl_display_get_fd(wayland), POLLIN, 0};
    if (poll(&fd, 1, 0) > 0 && (fd.revents & POLLIN))
      wl_display_dispatch(wayland);
    else
      wl_display_dispatch_pending(wayland);
  }
  if (x11) {
    XEvent event;
    for (int i = 0; i < 32 && XPending(x11); ++i)
      XNextEvent(x11, &event);
  }
  tick();
}
void closePlatform() {
  if (wayland)
    wl_display_disconnect(wayland);
  if (x11)
    XCloseDisplay(x11);
}
} // namespace stream3::engine
int main(int argc, const char **argv) {
  return stream3::engine::run(argc, argv);
}
