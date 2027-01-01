// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "engine.hpp"
#include <obs.hpp>
#include <algorithm>
#include <cmath>
#include <memory>
#include <string_view>

namespace stream3::engine {
std::vector<std::string> sceneMethods();

namespace scenes {
constexpr size_t maxInputs = 256, maxScenes = 128, maxItems = 256, maxFilters = 64;

// All graph members belong to the owner thread. Other threads may only
// notify the event sink or supply a meter sample for the next tick.
const std::vector<OBSSource> &sources();
obs_source_t *lookup(const Json &data, std::string prefix);
void checkName(const std::string &name, obs_source_t *except = nullptr);
void addSource(obs_source_t *source);
void removeSource(obs_source_t *source);
bool placed(obs_source_t *source);
obs_scene_t *sceneFor(const Json &data, bool group = false);
int64_t place(obs_scene_t *scene, obs_source_t *source, bool enabled);
std::vector<OBSSceneItem> items(obs_scene_t *scene);
void unplaceAll(obs_source_t *source);

extern const std::vector<std::string> itemMethods, inputMethods, imageMethods;
Json itemRequest(const std::string &method, const Json &data);
Json inputRequest(const std::string &method, const Json &data);
Json imageRequest(const std::string &method, const Json &data);
Json screenCaptureTargets(obs_source_t *source);
Json prepareMediaFrame(obs_source_t *source);

void sourceSaved();
void watchInput(obs_source_t *source);
void unwatchInput(obs_source_t *source);
void watchTransition(obs_source_t *source, bool enabled);
void stopEvents();
void sendMeters();
Json inputMeters();

inline bool contains(const std::vector<std::string> &methods, const std::string &method) {
  return std::find(methods.begin(), methods.end(), method) != methods.end();
}

inline std::string text(const Json &data, const char *key, size_t limit = 800) {
  auto it = data.find(key);
  if (it != data.end() && it->is_string()) {
    const auto &value = it->get_ref<const std::string &>();
    if (value.size() <= limit && value.find('\0') == std::string::npos &&
        value.find_first_not_of(" \r\n\t") != std::string::npos)
      return value;
  }
  fail(400, std::string("Invalid or missing ") + key);
}

inline bool flag(const Json &data, const char *key) {
  auto it = data.find(key);
  if (it == data.end() || !it->is_boolean())
    fail(400, std::string("Expected a boolean ") + key);
  return it->get<bool>();
}

inline double number(const Json &data, const char *key, double low, double high) {
  auto it = data.find(key);
  if (it != data.end() && it->is_number()) {
    double value = it->get<double>();
    if (std::isfinite(value) && value >= low && value <= high)
      return value;
  }
  fail(402, std::string("Invalid or out-of-range ") + key);
}

inline int64_t integer(const Json &data, const char *key, int64_t low, int64_t high) {
  const double value = number(data, key, static_cast<double>(low), static_cast<double>(high));
  if (std::trunc(value) != value)
    fail(400, std::string("Expected an integer ") + key);
  return static_cast<int64_t>(value);
}

inline const Json &object(const Json &data, const char *key) {
  auto it = data.find(key);
  if (it == data.end() || !it->is_object())
    fail(400, std::string("Expected an object ") + key);
  return *it;
}

inline OBSDataAutoRelease settings(const Json &value) {
  if (!value.is_object())
    fail(400, "Expected a settings object.");
  OBSDataAutoRelease result = obs_data_create_from_json(value.dump().c_str());
  if (!result)
    fail(400, "Invalid source settings.");
  return result;
}

inline Json toJson(obs_data_t *data, bool defaults = false) {
  if (!data)
    return Json::object();
  const char *json = defaults ? obs_data_get_json_with_defaults(data) : obs_data_get_json(data);
  if (!json)
    fail(703, "Could not read source settings.");
  return Json::parse(json);
}

inline Json identity(obs_source_t *source, const std::string &prefix) {
  return {{prefix + "Name", obs_source_get_name(source)}, {prefix + "Uuid", obs_source_get_uuid(source)}};
}

struct Graphics {
  Graphics() { obs_enter_graphics(); }
  ~Graphics() { obs_leave_graphics(); }
  Graphics(const Graphics &) = delete;
  Graphics &operator=(const Graphics &) = delete;
};

inline bool input(obs_source_t *source) {
  return obs_source_get_type(source) == OBS_SOURCE_TYPE_INPUT;
}

inline bool audio(obs_source_t *source) {
  return (obs_source_get_output_flags(source) & OBS_SOURCE_AUDIO) != 0;
}
} // namespace scenes
} // namespace stream3::engine
