// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "engine.hpp"

namespace stream3::engine::scenes {
// Keep ownership metadata outside plugin settings. Clear latent selections
// too, since changing the capture mode can reactivate a saved window.
inline void bindWindow(Json &record, bool restoring, std::string (*owner)(uint32_t)) {
  if (record.at("id") != "screen_capture" && record.value("versioned_id", "") != "screen_capture")
    return;
  auto &config = record.at("settings");
  if (!config.contains("window"))
    return;
  auto &id = config.at("window");
  std::string current;
  if (id.is_number_integer() && id > 0 && id <= UINT32_MAX)
    current = owner(id.get<uint32_t>());
  if (!restoring) {
    if (!current.empty())
      record["windowOwner"] = current;
    return;
  }
  // No proof of continuity means no capture until the operator picks a window.
  if (current.empty() || !record.contains("windowOwner") || record.at("windowOwner") != current)
    id = 0;
  record.erase("windowOwner");
}
} // namespace stream3::engine::scenes
