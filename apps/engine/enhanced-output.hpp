// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "enhanced-request.hpp"
#include <bpm.h>
#include <atomic>
#include <cctype>

namespace stream3::engine::enhanced {

using media::Encoder;
using media::ObsData;

struct Endpoint {
  std::string server, key;
};

inline bool clean(const std::string &value) {
  return !value.empty() && value.size() <= 8192 &&
         std::none_of(value.begin(), value.end(),
                      [](unsigned char c) { return c <= 32 || c == 127 || c == '#'; });
}

inline std::string encode_query(const std::string &value) {
  constexpr char hex[] = "0123456789ABCDEF";
  std::string result;
  for (unsigned char c : value) {
    if (std::isalnum(c) || c == '-' || c == '_' || c == '.' || c == '~')
      result += c;
    else {
      result += '%';
      result += hex[c >> 4];
      result += hex[c & 15];
    }
  }
  return result;
}

// Only the response to the fixed, authenticated HTTPS request supplies an
// ingest endpoint. Never substitute a URL from a profile or a worker command.
inline std::optional<Endpoint> endpoint(const Json &config, const std::string &original) {
  if (!clean(original))
    return std::nullopt;
  for (const auto &entry : config.at("ingest_endpoints")) {
    const auto protocol = entry.value("protocol", "");
    if (protocol != "RTMPS" && protocol != "rtmps")
      continue;
    const std::string url = entry.at("url_template");
    if (!url.starts_with("rtmps://") || !clean(url))
      continue;
    const auto path = url.find('/', 8);
    if (path == std::string::npos || path == 8)
      continue;
    const auto server = url.substr(0, std::min(url.find("/{stream_key}"), url.find('?')));
    if (server.find_first_of("@{}\\") != std::string::npos)
      continue;
    std::string key = original;
    if (entry.contains("authentication") && !entry.at("authentication").is_null()) {
      const std::string provided = entry.at("authentication");
      if (!provided.empty())
        key = provided;
    }
    if (!clean(key))
      return std::nullopt;
    key = key.substr(0, key.find('?'));
    auto append_query = [&](const std::string &query) {
      if (!query.empty())
        key += (key.find('?') == std::string::npos ? "?" : "&") + query;
    };
    for (const auto *source : {&url, &original}) {
      const auto query = source->find('?');
      if (query != std::string::npos)
        append_query(source->substr(query + 1));
    }
    if (config.contains("meta")) {
      const auto id = config.at("meta").value("config_id", "");
      if (!id.empty())
        append_query("clientConfigId=" + encode_query(id));
    }
    if (clean(key) && key.front() != '?')
      return Endpoint{server, key};
  }
  return std::nullopt;
}

// Verify all requested canvases before making any connection. Reject a
// landscape-only downgrade for an explicitly paired Twitch destination.
inline bool usable(const Json &config, bool dual, bool vod) {
  if (!config.is_object())
    return false;
  if (config.contains("status") && !config.at("status").is_null() &&
      config.at("status").value("result", "") != "success")
    return false;
  const auto &tracks = config.at("encoder_configurations");
  if (!tracks.is_array() || tracks.empty() || tracks.size() > MAX_OUTPUT_VIDEO_ENCODERS)
    return false;
  bool landscape = false, portrait = false;
  for (const auto &track : tracks) {
    const auto canvas = track.value("canvas_index", 0LL);
    const auto width = track.value("width", 0LL), height = track.value("height", 0LL);
    if (width < 2 || height < 2 || width > 4096 || height > 4096 || width % 2 || height % 2 ||
        track.value("type", "").empty())
      return false;
    if (canvas == 0 && width > height)
      landscape = true;
    else if (canvas == 1 && width < height && dual)
      portrait = true;
    else
      return false;
    if (track.contains("framerate") && !track.at("framerate").is_null()) {
      const auto &fps = track.at("framerate");
      auto n = fps.value("numerator", 0LL), d = fps.value("denominator", 0LL);
      if (n <= 0 || n > 1000000 || d <= 0 || d > n)
        return false;
    }
  }
  const auto &audio = config.at("audio_configurations");
  size_t slots = 0;
  for (auto kind : {"live", "vod"}) {
    if (!vod && std::string_view(kind) == "vod")
      break;
    const auto &mix = audio.at(kind);
    if (!mix.is_array() || mix.empty())
      return false;
    for (const auto &track : mix) {
      if (++slots > MAX_OUTPUT_AUDIO_ENCODERS || !track.is_object() || track.value("channels", 2LL) != 2)
        return false;
    }
  }
  return landscape && dual == portrait;
}

inline void set_vaapi_profile(Json &settings, std::string_view codec) {
  if (!settings.contains("profile") || !settings.at("profile").is_string())
    return;
  std::string profile = settings.at("profile");
  settings["profile_str"] = profile;
  std::transform(profile.begin(), profile.end(), profile.begin(),
                 [](unsigned char c) { return char(std::tolower(c)); });
  // FFmpeg profile IDs consumed by the VAAPI encoder's integer property.
  if (codec == "h264")
    settings["profile"] = profile == "high" ? 100 : profile == "constrained baseline" ? 578 : 77;
  else if (codec == "hevc")
    settings["profile"] = profile == "main 10" ? 2 : 1;
  else
    settings["profile"] = 0;
}

inline Encoder create_video(const Json &track, size_t index, obs_canvas_t *canvas) {
  obs_video_info info{};
  if (!canvas || !obs_canvas_get_video_info(canvas, &info) || !info.fps_den)
    return {};
  const std::string id = track.at("type");
  const auto *codec = obs_get_encoder_codec(id.c_str());
  if (!codec || (std::strcmp(codec, "h264") && std::strcmp(codec, "hevc") && std::strcmp(codec, "av1")))
    return {};
  auto input = track.value("settings", Json::object());
  if (input.is_null())
    input = Json::object();
  if (!input.is_object())
    return {};
  if (id.find("vaapi") != std::string::npos)
    set_vaapi_profile(input, codec);
  input["disable_scenecut"] = true;
  auto settings = media::from_json(input);
  if (!settings)
    return {};
  const auto name = "stream3-twitch-video-" + std::to_string(index);
  Encoder encoder(obs_video_encoder_create(id.c_str(), name.c_str(), settings.get(), nullptr));
  if (!encoder)
    return {};
  obs_encoder_set_video(encoder.get(), obs_canvas_get_video(canvas));
  obs_encoder_set_scaled_size(encoder.get(), track.at("width").get<uint32_t>(),
                              track.at("height").get<uint32_t>());
  const auto scale = track.value("gpu_scale_type", Json(nullptr));
  obs_encoder_set_gpu_scale_type(encoder.get(), scale == "OBS_SCALE_LANCZOS"    ? OBS_SCALE_LANCZOS
                                                : scale == "OBS_SCALE_BILINEAR" ? OBS_SCALE_BILINEAR
                                                : scale == "OBS_SCALE_AREA"     ? OBS_SCALE_AREA
                                                : scale == "OBS_SCALE_POINT"    ? OBS_SCALE_POINT
                                                : scale == "OBS_SCALE_DISABLE"  ? OBS_SCALE_DISABLE
                                                                                : OBS_SCALE_BICUBIC);
  const auto format = track.value("format", Json(nullptr));
  obs_encoder_set_preferred_video_format(encoder.get(), format == "VIDEO_FORMAT_P010"   ? VIDEO_FORMAT_P010
                                                        : format == "VIDEO_FORMAT_I010" ? VIDEO_FORMAT_I010
                                                        : format == "VIDEO_FORMAT_I420" ? VIDEO_FORMAT_I420
                                                        : format == "VIDEO_FORMAT_I444" ? VIDEO_FORMAT_I444
                                                                                        : VIDEO_FORMAT_NV12);
  const auto colors = track.value("colorspace", Json(nullptr));
  obs_encoder_set_preferred_color_space(encoder.get(), colors == "VIDEO_CS_2100_PQ"    ? VIDEO_CS_2100_PQ
                                                       : colors == "VIDEO_CS_2100_HLG" ? VIDEO_CS_2100_HLG
                                                       : colors == "VIDEO_CS_601"      ? VIDEO_CS_601
                                                       : colors == "VIDEO_CS_SRGB"     ? VIDEO_CS_SRGB
                                                                                       : VIDEO_CS_709);
  obs_encoder_set_preferred_range(encoder.get(), track.value("range", Json(nullptr)) == "VIDEO_RANGE_FULL"
                                                     ? VIDEO_RANGE_FULL
                                                     : VIDEO_RANGE_PARTIAL);
  if (track.contains("framerate") && !track.at("framerate").is_null()) {
    const auto &fps = track.at("framerate");
    const uint64_t source = uint64_t(info.fps_num) * fps.at("denominator").get<uint32_t>();
    const uint64_t target = uint64_t(info.fps_den) * fps.at("numerator").get<uint32_t>();
    obs_encoder_set_frame_rate_divisor(encoder.get(), std::max(1u, uint32_t(source / target)));
  }
  return encoder;
}

class Broadcast {
  media::ObsRef<obs_encoder_group_t, obs_encoder_group_destroy> group;
  media::Service service;
  media::Output output;
  bool dispatched = false;
  std::atomic<bool> stopped{false};
  std::atomic<unsigned> retries{0};

  static void on_stop(void *ctx, calldata_t *) { static_cast<Broadcast *>(ctx)->stopped = true; }
  static bool reconnect(void *ctx, obs_output_t *, int code) {
    return code != OBS_OUTPUT_INVALID_STREAM || static_cast<Broadcast *>(ctx)->retries++ < 5;
  }

  bool audio_encoders(const Json &mix, size_t mixer, size_t &slot) {
    for (const auto &track : mix) {
      const auto settings = media::from_json(track.value("settings", Json::object()));
      auto encoder = media::aac("stream3-twitch-audio-" + std::to_string(slot), mixer, settings.get());
      if (!encoder)
        return false;
      obs_output_set_audio_encoder(output.get(), encoder.get(), slot++);
    }
    return true;
  }

public:
  obs_output_t *get() const { return output.get(); }
  bool finished() const { return stopped && !obs_output_active(get()); }

  bool prepare(const Json &config, const std::string &key, bool vod, obs_canvas_t *portrait) {
    if (!usable(config, portrait != nullptr, vod))
      return false;
    auto destination = endpoint(config, key);
    if (!destination)
      return false;
    service = media::rtmp("stream3-twitch", destination->server, destination->key);
    group.reset(obs_encoder_group_create());
    output.reset(obs_output_create("rtmp_output", "stream3-twitch", nullptr, nullptr));
    if (!output || !group || !service)
      return false;
    obs_output_set_service(output.get(), service.get());
    media::Canvas main(obs_get_main_canvas());
    size_t index = 0;
    Json interpolation = Json::array();
    const auto &tracks = config.at("encoder_configurations");
    for (const auto &track : tracks) {
      auto encoder = create_video(track, index, track.value("canvas_index", 0) ? portrait : main.get());
      if (!encoder || !obs_encoder_set_group(encoder.get(), group.get()))
        return false;
      obs_output_set_video_encoder2(output.get(), encoder.get(), index++);
      const auto points = track.value("bitrate_interpolation_points", Json(nullptr));
      if (points.is_array() && !points.empty())
        interpolation.push_back(points);
    }
    if (interpolation.size() == tracks.size()) {
      ObsData params(obs_data_create());
      obs_data_set_string(params.get(), "interpolation_table_data", interpolation.dump().c_str());
      obs_output_update(output.get(), params.get());
    }
    const auto &audio = config.at("audio_configurations");
    size_t slot = 0;
    return audio_encoders(audio.at("live"), 0, slot) && (!vod || audio_encoders(audio.at("vod"), 1, slot));
  }

  bool start() {
    obs_output_set_reconnect_settings(output.get(), 20, 2);
    obs_output_set_reconnect_callback(output.get(), reconnect, this);
    signal_handler_connect(obs_output_get_signal_handler(output.get()), "stop", on_stop, this);
    obs_output_add_packet_callback(output.get(), bpm_inject, nullptr);
    dispatched = obs_output_start(output.get());
    return dispatched;
  }

  void stop() {
    // Also cancel the RTMP connecting state, before libobs reports active.
    if (dispatched && !stopped)
      obs_output_force_stop(output.get());
    dispatched = false;
  }

  ~Broadcast() {
    if (!output)
      return;
    stop();
    signal_handler_disconnect(obs_output_get_signal_handler(output.get()), "stop", on_stop, this);
    obs_output_remove_packet_callback(output.get(), bpm_inject, nullptr);
    bpm_destroy(output.get());
    output.reset();
  }
};

} // namespace stream3::engine::enhanced
