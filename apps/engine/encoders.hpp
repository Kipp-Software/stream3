// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "engine.hpp"
#include <obs.h>
#include <util/platform.h>
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <memory>

namespace stream3::engine::media {

template <typename T, void (*Release)(T *)> struct ObsRelease {
  void operator()(T *value) const {
    if (value)
      Release(value);
  }
};
template <typename T, void (*Release)(T *)> using ObsRef = std::unique_ptr<T, ObsRelease<T, Release>>;
using ObsData = ObsRef<obs_data_t, obs_data_release>;
using ObsArray = ObsRef<obs_data_array_t, obs_data_array_release>;
using Canvas = ObsRef<obs_canvas_t, obs_canvas_release>;
using Encoder = ObsRef<obs_encoder_t, obs_encoder_release>;
using Output = ObsRef<obs_output_t, obs_output_release>;
using Service = ObsRef<obs_service_t, obs_service_release>;

inline uint64_t now() {
  return std::chrono::duration_cast<std::chrono::milliseconds>(
             std::chrono::steady_clock::now().time_since_epoch())
      .count();
}

inline std::string timecode(uint64_t milliseconds) {
  char value[48]{};
  std::snprintf(value, sizeof(value), "%02llu:%02u:%02u.%03u",
                static_cast<unsigned long long>(milliseconds / 3600000), unsigned(milliseconds / 60000 % 60),
                unsigned(milliseconds / 1000 % 60), unsigned(milliseconds % 1000));
  return value;
}

inline std::string uuid() {
  char *id = os_generate_uuid();
  if (!id)
    throw std::runtime_error("Could not generate an output identifier.");
  std::string result(id);
  bfree(id);
  return result;
}

inline std::string utf8(const std::filesystem::path &path) {
  auto text = path.u8string();
  return {reinterpret_cast<const char *>(text.data()), text.size()};
}

inline ObsData from_json(const Json &value) {
  return ObsData(value.is_object() ? obs_data_create_from_json(value.dump().c_str()) : nullptr);
}

inline Json to_json(obs_data_t *value) {
  return Json::parse(obs_data_get_json(value));
}

inline Encoder aac(const std::string &name, size_t mixer = 0, obs_data_t *settings = nullptr) {
  ObsData defaults(obs_data_create());
  obs_data_set_int(defaults.get(), "bitrate", 160);
  Encoder encoder(obs_audio_encoder_create("ffmpeg_aac", name.c_str(), settings ? settings : defaults.get(),
                                           mixer, nullptr));
  if (encoder)
    obs_encoder_set_audio(encoder.get(), obs_get_audio());
  return encoder;
}

inline Encoder recording_aac(const std::string &name, size_t mixer) {
#ifdef __APPLE__
  // CoreAudio supports the fixed local AAC-LC format. Provider-negotiated
  // tracks keep their own settings and encoder.
  if (obs_get_encoder_codec("CoreAudio_AAC")) {
    ObsData settings(obs_data_create());
    obs_data_set_int(settings.get(), "bitrate", 160);
    obs_data_set_bool(settings.get(), "allow he-aac", false);
    Encoder encoder(obs_audio_encoder_create("CoreAudio_AAC", name.c_str(), settings.get(), mixer, nullptr));
    if (encoder) {
      obs_encoder_set_audio(encoder.get(), obs_get_audio());
      return encoder;
    }
  }
#endif
  return aac(name, mixer);
}

inline Service rtmp(const std::string &name, const std::string &server, const std::string &key) {
  ObsData settings(obs_data_create());
  obs_data_set_string(settings.get(), "server", server.c_str());
  obs_data_set_string(settings.get(), "key", key.c_str());
  return Service(obs_service_create("rtmp_custom", name.c_str(), settings.get(), nullptr));
}

inline std::vector<std::string> encoder_devices(obs_properties_t *properties) {
  // Copy before device/profile callbacks mutate the property lists.
  auto device = properties ? obs_properties_get(properties, "vaapi_device") : nullptr;
  if (!device)
    return {""};
  std::vector<std::string> devices;
  if (obs_property_get_type(device) == OBS_PROPERTY_LIST &&
      obs_property_list_format(device) == OBS_COMBO_FORMAT_STRING)
    for (size_t i = 0; i < obs_property_list_item_count(device); i++)
      if (!obs_property_list_item_disabled(device, i))
        devices.emplace_back(obs_property_list_item_string(device, i));
  return devices;
}
inline bool supports_cbr(obs_properties_t *properties, obs_data_t *settings) {
  // VAAPI populates rate modes only after the device/profile callbacks run.
  if (properties)
    obs_properties_apply_settings(properties, settings);
  auto rate = properties ? obs_properties_get(properties, "rate_control") : nullptr;
  bool found = false;
  if (rate && obs_property_get_type(rate) == OBS_PROPERTY_LIST &&
      obs_property_list_format(rate) == OBS_COMBO_FORMAT_STRING)
    for (size_t i = 0; i < obs_property_list_item_count(rate); i++)
      if (!obs_property_list_item_disabled(rate, i) &&
          !std::strcmp(obs_property_list_item_string(rate, i), "CBR"))
        found = true;
  return found;
}

// Probe by starting the actual output. An installed hardware plugin can
// advertise H.264 even when all its encoder sessions are already in use.
template <class Start>
bool start_h264(const std::string &name, obs_canvas_t *canvas, uint32_t width, uint32_t height, uint32_t fps,
                uint32_t bitrate, Start start) {
  obs_video_info info{};
  if (!canvas || !obs_canvas_get_video(canvas) || !obs_canvas_get_video_info(canvas, &info) ||
      !info.output_width || !info.output_height || !info.fps_den || !fps)
    return false;
  const double scale =
      std::min({1.0, double(width) / info.output_width, double(height) / info.output_height});
  const auto out_width = uint32_t(info.output_width * scale) / 2 * 2,
             out_height = uint32_t(info.output_height * scale) / 2 * 2;
  const auto divisor = uint32_t(std::ceil(double(info.fps_num) / info.fps_den / fps));
  for (const char *id :
       {"com.apple.videotoolbox.videoencoder.ave.avc", "obs_nvenc_h264_tex", "jim_nvenc", "h264_texture_amf",
        "obs_qsv11_v2", "ffmpeg_vaapi_tex", "ffmpeg_vaapi", "obs_x264"}) {
    const char *codec = obs_get_encoder_codec(id);
    if (!codec || std::strcmp(codec, "h264"))
      continue;
    ObsRef<obs_properties_t, obs_properties_destroy> properties(obs_get_encoder_properties(id));
    const auto devices = encoder_devices(properties.get());
    const bool vaapi = properties && obs_properties_get(properties.get(), "vaapi_device");
    for (const auto &path : devices) {
      ObsData settings(obs_encoder_defaults(id));
      if (!settings)
        settings.reset(obs_data_create());
      if (vaapi)
        obs_data_set_string(settings.get(), "vaapi_device", path.c_str());
      if (!supports_cbr(properties.get(), settings.get()))
        continue;
      obs_data_set_string(settings.get(), "rate_control", "CBR");
      obs_data_set_int(settings.get(), "bitrate", bitrate);
      obs_data_set_int(settings.get(), "keyint_sec", 2);
      // VideoToolbox's reordered H.264 exceeds MediaMTX's DTS reconstruction
      // limit. Use its boolean property; "bf" is ignored by this encoder.
      if (!std::strcmp(id, "com.apple.videotoolbox.videoencoder.ave.avc"))
        obs_data_set_bool(settings.get(), "bframes", false);
      else if (!std::strcmp(id, "obs_x264"))
        obs_data_set_string(settings.get(), "preset", "veryfast");
      Encoder encoder(obs_video_encoder_create(id, name.c_str(), settings.get(), nullptr));
      if (!encoder)
        continue;
      obs_encoder_set_video(encoder.get(), obs_canvas_get_video(canvas));
      if (out_width != info.output_width || out_height != info.output_height)
        obs_encoder_set_scaled_size(encoder.get(), out_width, out_height);
      obs_encoder_set_preferred_video_format(encoder.get(), VIDEO_FORMAT_NV12);
      obs_encoder_set_preferred_color_space(encoder.get(), VIDEO_CS_709);
      obs_encoder_set_preferred_range(encoder.get(), VIDEO_RANGE_PARTIAL);
      obs_encoder_set_frame_rate_divisor(encoder.get(), std::max(1u, divisor));
      if (start(encoder.get(), std::strcmp(id, "obs_x264") != 0))
        return true;
    }
  }
  return false;
}

} // namespace stream3::engine::media
