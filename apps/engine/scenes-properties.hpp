// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "scenes.hpp"
#include "capture-access.hpp"

namespace stream3::engine::scenes {
using Properties = std::unique_ptr<obs_properties_t, decltype(&obs_properties_destroy)>;

// Merely resolving a property list can query a physical device or prompt
// for screen access. All listing paths perform the same non-prompting check.
inline void requirePermission(std::string_view kind, const char *(*status)(CaptureDevice, bool)) {
  std::optional<CaptureDevice> device;
  if (kind == "screen_capture" || kind == "sck_audio_capture")
    device = CaptureDevice::Screen;
  if (kind == "macos-avcapture" || kind == "macos-avcapture-fast")
    device = CaptureDevice::Camera;
  if (kind == "coreaudio_input_capture")
    device = CaptureDevice::Microphone;
  if (!device)
    return;
  auto access = status(*device, false);
  if (!access || std::string_view(access) != "authorized")
    fail(604, "Allow access in Capture & devices, then refresh choices.");
}

inline bool validLabel(const char *value) {
  if (!value)
    return false;
  std::string_view label(value);
  return label.size() <= 4096 && label.find_first_not_of(" \t\n\r\f\v") != std::string_view::npos;
}

inline Json choices(obs_property_t *list, bool target) {
  if (!list || obs_property_get_type(list) != OBS_PROPERTY_LIST ||
      (target && obs_property_list_format(list) != OBS_COMBO_FORMAT_STRING))
    fail(604, "This source has no available choices.");
  auto rows = Json::array();
  const auto count = obs_property_list_item_count(list);
  for (size_t i = 0; i < count; ++i) {
    auto *label = obs_property_list_item_name(list, i);
    bool enabled = !obs_property_list_item_disabled(list, i);
    if (!validLabel(label) || (target && !enabled))
      continue;
    Json value;
    switch (obs_property_list_format(list)) {
    case OBS_COMBO_FORMAT_STRING: {
      // ScreenCaptureKit includes a null-valued placeholder.
      auto *id = obs_property_list_item_string(list, i);
      if (!validLabel(id))
        continue;
      value = id;
      break;
    }
    case OBS_COMBO_FORMAT_FLOAT:
      value = obs_property_list_item_float(list, i);
      break;
    case OBS_COMBO_FORMAT_INT:
      value = obs_property_list_item_int(list, i);
      break;
    case OBS_COMBO_FORMAT_BOOL:
      value = obs_property_list_item_bool(list, i);
      break;
    default:
      fail(604, "Unsupported property list format.");
    }
    if (rows.size() == 512)
      fail(604, "Too many available choices. Narrow the source selection.");
    if (target)
      rows.push_back({{"label", label}, {"value", value}});
    else
      rows.push_back({{"itemName", label}, {"itemValue", value}, {"itemEnabled", enabled}});
  }
  return rows;
}

enum class CaptureMode { Display, Application, ApplicationAudio };

inline Json captureTargets(obs_properties_t *properties, CaptureMode mode) {
  if (!properties)
    fail(604, "Could not list capture targets.");
  return {{"success", true},
          {"displays", mode == CaptureMode::ApplicationAudio
                           ? Json::array()
                           : choices(obs_properties_get(properties, "display_uuid"), true)},
          {"applications", mode == CaptureMode::Display
                               ? Json::array()
                               : choices(obs_properties_get(properties, "application"), true)}};
}
} // namespace stream3::engine::scenes
