// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "engine.hpp"
#include <obs.h>
#include <util/config-file.h>
#include <algorithm>
#include <filesystem>
#include <string>
#include <vector>

namespace stream3::outputs {

struct Device {
  std::string id, name;
};

using Devices = std::vector<Device>;

inline auto find_device(const Devices &devices, const std::string &id) {
  return std::find_if(devices.begin(), devices.end(), [&](const Device &device) { return device.id == id; });
}

inline Devices monitoring_devices() {
  if (!obs_audio_monitoring_available())
    return {};
  Devices devices{{"default", "System default"}};
  obs_enum_audio_monitoring_devices(
      [](void *context, const char *name, const char *id) {
        auto &list = *static_cast<Devices *>(context);
        if (name && *name && id && *id && strlen(name) <= 4096 && strlen(id) <= 4096 &&
            find_device(list, id) == list.end())
          list.push_back({id, name});
        return list.size() < 256;
      },
      &devices);
  return devices;
}

struct Settings {
  long long revision = 0;
  std::string size;
  long long fps = 0, bitrate = 0, replay_seconds = 0;
  bool enhanced = false;
  std::string path, format;
  Device monitor;
};

inline std::string text(config_t *profile, const char *section, const char *key) {
  const auto *value = config_get_string(profile, section, key);
  return value ? value : "";
}

// Derive the video mode from the running renderer, so a failed change never
// presents the requested size or frame rate as the currently active mode.
inline Settings read(config_t *profile, const obs_video_info &video) {
  Settings current;
  if (video.output_width == 1280 && video.output_height == 720)
    current.size = "720p";
  if (video.output_width == 1920 && video.output_height == 1080)
    current.size = "1080p";
  if (video.fps_den && video.fps_num % video.fps_den == 0)
    current.fps = video.fps_num / video.fps_den;
  current.revision = config_get_int(profile, "Stream3", "OutputRevision");
  current.bitrate = config_get_int(profile, "SimpleOutput", "VBitrate");
  current.replay_seconds = config_get_int(profile, "SimpleOutput", "RecRBTime");
  current.enhanced = config_get_bool(profile, "Stream1", "EnableMultitrackVideo");
  current.path = text(profile, "SimpleOutput", "FilePath");
  current.format = text(profile, "SimpleOutput", "RecFormat2");
  current.monitor.id = text(profile, "Audio", "MonitoringDeviceId");
  current.monitor.name = text(profile, "Audio", "MonitoringDeviceName");
  if (current.monitor.id.empty())
    current.monitor = {"default", "System default"};
  return current;
}

inline bool supported(const Settings &value) {
  return (value.size == "720p" || value.size == "1080p") && (value.fps == 30 || value.fps == 60) &&
         value.bitrate >= 1000 && value.bitrate <= 6000;
}

inline void describe_video(obs_data_t *output, const Settings &current) {
  obs_data_set_string(output, "size", current.size.c_str());
  obs_data_set_int(output, "fps", current.fps);
  obs_data_set_int(output, "bitrate", current.bitrate);
  obs_data_set_bool(output, "enhanced", current.enhanced);
}

inline void describe(obs_data_t *output, const Settings &current, const Devices &devices) {
  describe_video(output, current);
  obs_data_set_int(output, "revision", current.revision);
  obs_data_set_int(output, "replaySeconds", current.replay_seconds);
  obs_data_set_string(output, "recordingPath", current.path.c_str());
  obs_data_set_string(output, "recordingFormat", current.format.c_str());
  obs_data_set_string(output, "monitoringDeviceId", current.monitor.id.c_str());
  auto list = obs_data_array_create();
  for (const auto &device : devices) {
    auto item = obs_data_create();
    obs_data_set_string(item, "id", device.id.c_str());
    obs_data_set_string(item, "name", device.name.c_str());
    obs_data_array_push_back(list, item);
    obs_data_release(item);
  }
  obs_data_set_array(output, "monitoringDevices", list);
  obs_data_array_release(list);
}

inline std::filesystem::path utf8_path(std::string_view value) {
  return std::filesystem::path(std::u8string(value.begin(), value.end()));
}

inline bool directory(const std::string &path) {
  if (path.empty() || path.size() > 4096 || path.find_first_of("\r\n") != std::string::npos)
    return false;
  try {
    const auto folder = utf8_path(path);
    std::error_code error;
    return folder.is_absolute() && std::filesystem::is_directory(folder, error);
  } catch (const std::filesystem::filesystem_error &) {
    return false;
  }
}

inline bool field(obs_data_t *input, const char *name, obs_data_type type) {
  auto item = obs_data_item_byname(input, name);
  if (!item)
    return false;
  const bool valid = obs_data_item_gettype(item) == type &&
                     (type != OBS_DATA_NUMBER || obs_data_item_numtype(item) == OBS_DATA_NUM_INT);
  obs_data_item_release(&item);
  return valid;
}

inline const char *validate(obs_data_t *input, const Settings &current, const Devices &devices,
                            Settings &next) {
  for (const char *name : {"revision", "fps", "bitrate", "replaySeconds"})
    if (!field(input, name, OBS_DATA_NUMBER))
      return "invalid";
  if (!field(input, "enhanced", OBS_DATA_BOOLEAN))
    return "invalid";
  if (obs_data_get_int(input, "revision") != current.revision)
    return "conflict";
  if (current.revision < 0 || current.revision >= 9007199254740991LL)
    return "invalid";
  next.revision = current.revision + 1;
  next.size = obs_data_get_string(input, "size");
  next.fps = obs_data_get_int(input, "fps");
  next.bitrate = obs_data_get_int(input, "bitrate");
  next.replay_seconds = obs_data_get_int(input, "replaySeconds");
  next.enhanced = obs_data_get_bool(input, "enhanced");
  next.path = obs_data_get_string(input, "recordingPath");
  next.format = obs_data_get_string(input, "recordingFormat");
  if (!supported(next) || next.replay_seconds < 5 || next.replay_seconds > 300 ||
      (next.format != "hybrid_mp4" && next.format != "mkv"))
    return "invalid";
  if (!directory(next.path))
    return "path";
  const std::string id = obs_data_get_string(input, "monitoringDeviceId");
  auto device = find_device(devices, id);
  if (device == devices.end()) {
    if (!devices.empty() || id != current.monitor.id)
      return "monitor";
    next.monitor = current.monitor;
  } else {
    next.monitor = *device;
  }
  return nullptr;
}

inline void write(config_t *profile, const Settings &settings) {
  // The scene canvas stays at 1920x1080. Only change output scaling, so
  // existing scene transforms and portrait regions stay in the same place.
  const bool hd = settings.size == "720p";
  config_set_int(profile, "Video", "OutputCX", hd ? 1280 : 1920);
  config_set_int(profile, "Video", "OutputCY", hd ? 720 : 1080);
  config_set_int(profile, "Video", "FPSType", 0);
  config_set_string(profile, "Video", "FPSCommon", settings.fps == 30 ? "30" : "60");
  config_set_int(profile, "SimpleOutput", "VBitrate", settings.bitrate);
  config_set_int(profile, "SimpleOutput", "RecRBTime", settings.replay_seconds);
  config_set_string(profile, "SimpleOutput", "FilePath", settings.path.c_str());
  config_set_string(profile, "SimpleOutput", "RecFormat2", settings.format.c_str());
  config_set_bool(profile, "Stream1", "EnableMultitrackVideo", settings.enhanced);
  config_set_string(profile, "Audio", "MonitoringDeviceId", settings.monitor.id.c_str());
  config_set_string(profile, "Audio", "MonitoringDeviceName", settings.monitor.name.c_str());
  config_set_int(profile, "Stream3", "OutputRevision", settings.revision);
}

inline bool reset(config_t *profile) {
  const auto width = config_get_int(profile, "Video", "OutputCX");
  const auto height = config_get_int(profile, "Video", "OutputCY");
  const auto fps = config_get_int(profile, "Video", "FPSCommon");
  if (!((width == 1280 && height == 720) || (width == 1920 && height == 1080)) || (fps != 30 && fps != 60))
    return false;
  obs_video_info video{};
  if (obs_get_video_info(&video) && video.base_width == 1920 && video.base_height == 1080 &&
      video.output_width == width && video.output_height == height && video.fps_den == 1 &&
      video.fps_num == fps)
    return true;
  return engine::resetVideo(1920, 1080, uint32_t(width), uint32_t(height), uint32_t(fps));
}

inline bool set_monitor(const Device &monitor) {
  return obs_set_audio_monitoring_device(monitor.name.c_str(), monitor.id.c_str());
}

template <class Reset, class Monitor, class Save>
bool apply(config_t *profile, const Settings &current, const Settings &next, Reset reset_outputs,
           Monitor set_device, Save save) {
  const bool video = current.size != next.size || current.fps != next.fps;
  const bool monitor = current.monitor.id != next.monitor.id;
  write(profile, next);
  if (reset_outputs(video) && (!monitor || set_device(next.monitor)) && save(profile))
    return true;
  write(profile, current);
  reset_outputs(video);
  if (monitor)
    set_device(current.monitor);
  return false;
}

inline const char *settings(config_t *profile, obs_data_t *input, obs_data_t *output) {
  obs_video_info video{};
  if (!profile || !obs_get_video_info(&video))
    return "apply";
  auto current = read(profile, video);
  if (!supported(current))
    return "apply";
  const auto devices = monitoring_devices();
  if (input) {
    Settings next;
    if (const char *reason = validate(input, current, devices, next))
      return reason;
    auto reset_and_verify = [&](bool change_video) {
      if ((change_video && !reset(profile)) || !obs_get_video_info(&video))
        return false;
      const auto measured = read(profile, video);
      return measured.size == next.size && measured.fps == next.fps;
    };
    if (!apply(profile, current, next, reset_and_verify, set_monitor,
               [](config_t *config) { return config_save_safe(config, "tmp", nullptr) == CONFIG_SUCCESS; }))
      return "apply";
    current = read(profile, video);
  }
  describe(output, current, devices);
  return nullptr;
}

} // namespace stream3::outputs
