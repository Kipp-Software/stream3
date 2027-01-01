// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once

enum class CaptureDevice { Camera, Microphone, Screen };

#ifdef __APPLE__
#include <cstdint>
#include <string>
std::string capture_window_owner(uint32_t window);
const char *capture_access_status(CaptureDevice device, bool request);
#else
// Windows desktop policy and Linux portals do not expose this preflight.
// Device enumeration alone does not establish capture access.
inline const char *capture_access_status(CaptureDevice, bool) {
  return "unknown";
}
#endif
