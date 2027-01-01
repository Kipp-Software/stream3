// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "capture-access.hpp"
#include "engine.hpp"

namespace stream3::engine {
using CaptureStatus = const char *(*)(CaptureDevice, bool);
inline Json captureAccess(const Json &input, CaptureStatus query = capture_access_status) {
  const auto device = input.value("device", "");
  CaptureDevice kind;
  if (device == "camera")
    kind = CaptureDevice::Camera;
  else if (device == "microphone")
    kind = CaptureDevice::Microphone;
  else if (device == "screen")
    kind = CaptureDevice::Screen;
  else
    return {{"success", false}, {"error", "Choose a camera, microphone or screen."}};
  return {{"status", query(kind, input.value("request", false))}, {"success", true}};
}
} // namespace stream3::engine
