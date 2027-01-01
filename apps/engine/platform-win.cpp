// SPDX-License-Identifier: GPL-2.0-or-later
#include "platform.hpp"
#include "engine.hpp"
#include <windows.h>
#include <objbase.h>

namespace stream3::engine {
void openPlatform() {
  if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE)))
    throw std::runtime_error("Could not initialize COM.");
}
void modulesReady() {
}
void pumpPlatform(void (*tick)()) {
  MSG msg{};
  for (int i = 0; i < 32 && PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE); ++i) {
    if (msg.message == WM_QUIT)
      retire();
    TranslateMessage(&msg);
    DispatchMessageW(&msg);
  }
  tick();
}
void closePlatform() {
  CoUninitialize();
}
} // namespace stream3::engine
int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
  const char *args[] = {"stream3-engine", nullptr};
  return stream3::engine::run(1, args);
}
