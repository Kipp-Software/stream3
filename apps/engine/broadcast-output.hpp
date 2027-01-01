// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "enhanced-output.hpp"
#include "output-settings.hpp"
#include "portrait.hpp"
#include <array>

namespace stream3::engine::media {

// One monotonic clock for the primary across IPC and RTMP reconnects.
struct StreamClock {
  std::optional<uint64_t> started;
  std::string session_id;
  void start(uint64_t time) {
    if (started)
      return;
    started = time;
    session_id = std::to_string(std::chrono::duration_cast<std::chrono::microseconds>(
                                    std::chrono::system_clock::now().time_since_epoch())
                                    .count()) +
                 "-" + std::to_string(time);
  }
  void stop() { started.reset(); }
  uint64_t elapsed(uint64_t time) const { return started ? time - *started : 0; }
};

inline bool relay_address(const std::string &server, const std::string &key) {
  const std::string prefix = "rtmp://127.0.0.1:";
  if (!server.starts_with(prefix) || key.empty() || key.size() > 128)
    return false;
  const auto port = server.substr(prefix.size());
  if (port.empty() || port.size() > 5 || port.find_first_not_of("0123456789") != std::string::npos)
    return false;
  if (std::stoul(port) == 0 || std::stoul(port) > 65535)
    return false;
  return key.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_") ==
         std::string::npos;
}

inline bool valid_owner(const std::string &id) {
  if (id.size() != 36)
    return false;
  for (size_t i = 0; i < id.size(); ++i) {
    bool dash = i == 8 || i == 13 || i == 18 || i == 23;
    if (dash ? id[i] != '-' : !std::isxdigit(static_cast<unsigned char>(id[i])))
      return false;
  }
  return true;
}

inline bool compatible_audio() {
  auto audio = obs_get_audio();
  return audio && audio_output_get_channels(audio) == 2 &&
         (audio_output_get_sample_rate(audio) == 44100 || audio_output_get_sample_rate(audio) == 48000);
}

inline double encoder_fps(obs_encoder_t *encoder) {
  auto video = obs_encoder_video(encoder);
  const auto *info = video ? video_output_get_info(video) : nullptr;
  return info && info->fps_den ? double(info->fps_num) / info->fps_den : 0;
}

struct Feed {
  Canvas canvas;
  Service service;
  Output output;
  uint32_t max_width = 0, max_height = 0, max_fps = 0, bitrate = 0;
  bool hardware = false;
  bool draining = false;
  std::atomic<bool> stopped{false};

  static void on_stop(void *ctx, calldata_t *) { static_cast<Feed *>(ctx)->stopped = true; }

  void clear() {
    if (output)
      signal_handler_disconnect(obs_output_get_signal_handler(output.get()), "stop", on_stop, this);
    output.reset();
    service.reset();
    canvas.reset();
    draining = false;
  }

  ~Feed() { clear(); }

  void reap() {
    if (draining && stopped && !obs_output_active(output.get()))
      clear();
  }

  void stop() {
    if (!output)
      return clear();
    if (!draining && !stopped)
      obs_output_force_stop(output.get());
    draining = true;
    reap();
  }

  Json describe(const char *name) const {
    auto video = obs_output_get_video_encoder(output.get());
    return {{"feed", name},
            {"encoder", hardware ? "hardware" : "software"},
            {"maxWidth", max_width},
            {"maxHeight", max_height},
            {"maxFps", max_fps},
            {"bitrate", bitrate},
            {"width", obs_encoder_get_width(video)},
            {"height", obs_encoder_get_height(video)},
            {"fps", encoder_fps(video)},
            {"bytes", obs_output_get_total_bytes(output.get())},
            {"active", obs_output_active(output.get()) && !obs_canvas_removed(canvas.get())}};
  }

  bool start(const Json &data, Canvas source, obs_encoder_t *audio) {
    const std::string server = data.value("server", ""), key = data.value("key", "");
    const auto width = data.value("maxWidth", 0LL), height = data.value("maxHeight", 0LL);
    const auto fps = data.value("maxFps", 0LL), rate = data.value("bitrate", 0LL);
    if (!source || !audio || !relay_address(server, key) || width < 128 || width > 1920 || height < 128 ||
        height > 1920 || fps < 24 || fps > 60 || rate < 1000 || rate > 8000)
      return false;
    reap();
    if (draining)
      return false;
    if (output) {
      auto video = obs_output_get_video_encoder(output.get());
      return obs_output_active(output.get()) && obs_encoder_get_width(video) <= width &&
             obs_encoder_get_height(video) <= height && encoder_fps(video) <= fps && bitrate <= rate;
    }
    canvas = std::move(source);
    max_width = uint32_t(width);
    max_height = uint32_t(height);
    max_fps = uint32_t(fps);
    bitrate = uint32_t(rate);
    const auto name = "stream3-" + data.at("feed").get<std::string>();
    auto connect = [&](obs_encoder_t *encoder, bool accelerated) {
      auto route = rtmp(name, server, key);
      Output next(obs_output_create("rtmp_output", name.c_str(), nullptr, nullptr));
      if (!route || !next)
        return false;
      obs_output_set_service(next.get(), route.get());
      obs_output_set_video_encoder(next.get(), encoder);
      obs_output_set_audio_encoder(next.get(), audio, 0);
      obs_output_set_reconnect_settings(next.get(), 0, 1);
      stopped = false;
      signal_handler_connect(obs_output_get_signal_handler(next.get()), "stop", on_stop, this);
      if (!obs_output_start(next.get())) {
        signal_handler_disconnect(obs_output_get_signal_handler(next.get()), "stop", on_stop, this);
        return false;
      }
      service = std::move(route);
      output = std::move(next);
      hardware = accelerated;
      return true;
    };
    if (start_h264(name, canvas.get(), max_width, max_height, max_fps, bitrate, connect))
      return true;
    stop();
    return false;
  }
};

struct Lease {
  std::string owner;
  uint64_t deadline = 0;
  bool primary = false, dual = false;
  bool valid(uint64_t time) const { return !owner.empty() && time < deadline; }
  bool renew(const std::string &caller, uint64_t time) {
    if (!valid(time) || caller != owner)
      return false;
    deadline = time + 15000;
    return true;
  }
};

class BroadcastOutput {
  config_t *profile;
  Lease lease;
  ObsData layout;
  Canvas portrait_canvas;
  std::array<Feed, 2> feeds;
  std::string service_key;
  std::unique_ptr<enhanced::Negotiation> pending;
  std::unique_ptr<enhanced::Broadcast> primary, draining_primary;
  StreamClock clock;
  bool reconnecting = false;

  obs_output_t *stream() const { return primary ? primary->get() : nullptr; }

  void stream_event(const char *state) {
    emit("StreamStateChanged", {{"outputActive", clock.started.has_value()}, {"outputState", state}});
  }

  // Keep cancelled outputs and their encoder/service dependencies in their
  // bounded slots until libobs acknowledges stop, including during DNS lookup.
  void reap() {
    for (auto &feed : feeds)
      feed.reap();
    if (draining_primary && draining_primary->finished())
      draining_primary.reset();
    // The video mix must outlive the final encoder on the portrait canvas.
    if (portrait_canvas && !lease.dual && !draining_primary && !feeds[1].canvas &&
        !obs_canvas_video_active(portrait_canvas.get()))
      portrait_canvas.reset();
  }

  bool ensure_portrait() {
    if (!portrait_canvas)
      portrait_canvas.reset(portrait::create(layout.get()));
    return bool(portrait_canvas);
  }

  bool enhanced_enabled() const { return config_get_bool(profile, "Stream1", "EnableMultitrackVideo"); }

  bool vod_enabled() const {
    return config_get_bool(profile, "SimpleOutput", "UseAdvanced") &&
           config_get_bool(profile, "SimpleOutput", "VodTrackEnabled");
  }

  bool admitted() const {
    return lease.primary && lease.valid(now()) && !service_key.empty() && enhanced_enabled() &&
           (!lease.dual || portrait_canvas);
  }

  bool start_primary() {
    if (pending || primary || !admitted() || !compatible_audio())
      return false;
    auto next = std::make_unique<enhanced::Negotiation>();
    auto payload =
        enhanced::request(service_key, vod_enabled(), lease.dual ? portrait_canvas.get() : nullptr);
    if (!admitted() || !next->begin(payload))
      return false;
    pending = std::move(next);
    stream_event("starting");
    return true;
  }

  bool start_feed(const Json &input) {
    const auto name = input.value("feed", "");
    if ((name != "program" && name != "portrait") || !compatible_audio())
      return false;
    const bool vertical = name == "portrait";
    if (vertical && !ensure_portrait())
      return false;
    Canvas source(vertical ? obs_canvas_get_ref(portrait_canvas.get()) : obs_get_main_canvas());
    // The independent feeds share one AAC mix, never a recording encoder
    // that could be paused or a VOD encoder routed to a different mix.
    const auto &other = feeds[vertical ? 0 : 1];
    Encoder audio;
    if (other.output && !other.draining)
      audio.reset(obs_encoder_get_ref(obs_output_get_audio_encoder(other.output.get(), 0)));
    if (!audio)
      audio = aac("stream3-live-audio");
    return feeds[vertical ? 1 : 0].start(input, std::move(source), audio.get());
  }

  bool arm(const std::string &caller, const Json &input, Json &reply) {
    const auto mode = input.value("mode", "");
    const auto key = input.value("key", "");
    const bool dual = input.value("dual", false);
    reap();
    if (busy() || !valid_owner(caller) ||
        (mode != "twitch" && mode != "feeds") || (dual && mode != "twitch") ||
        (mode == "twitch" && (!enhanced::clean(key) || !enhanced_enabled())) ||
        (mode == "feeds" && input.contains("key")))
      return false;
    layout = from_json(input.value("layout", Json(nullptr)));
    if (!layout || (dual && !ensure_portrait())) {
      layout.reset();
      reply["reason"] = "portrait";
      return false;
    }
    lease = Lease{caller, now() + 30000, mode == "twitch", dual};
    service_key = key;
    return true;
  }

  void describe(Json &reply) const {
    auto audio = obs_get_audio();
    obs_video_info main{};
    const bool landscape = obs_get_video_info(&main) && main.output_width > main.output_height;
    const auto settings = outputs::read(profile, main);
    reply["available"] = true;
    reply["audio"] = {{"channels", audio ? audio_output_get_channels(audio) : 0},
                      {"sampleRate", audio ? audio_output_get_sample_rate(audio) : 0}};
    reply["size"] = settings.size;
    reply["fps"] = settings.fps;
    reply["bitrate"] = settings.bitrate;
    reply["enhanced"] = settings.enhanced;
    reply["profileKnown"] = outputs::supported(settings);
    reply["mainLandscape"] = landscape;
    reply["portrait"] = landscape && main.base_width > main.base_height &&
                        (obs_get_source_output_flags(portrait::source_id) & OBS_SOURCE_VIDEO);
    Json tracks = Json::array();
    auto output = stream();
    if (output && obs_output_active(output)) {
      for (size_t i = 0; i < MAX_OUTPUT_VIDEO_ENCODERS; ++i) {
        auto encoder = obs_output_get_video_encoder2(output, i);
        if (encoder)
          tracks.push_back({{"width", obs_encoder_get_width(encoder)},
                            {"height", obs_encoder_get_height(encoder)},
                            {"codec", obs_encoder_get_codec(encoder)}});
      }
    }
    const auto bytes = output ? obs_output_get_total_bytes(output) : 0;
    const char *state = !output && !pending      ? "idle"
                        : reconnecting           ? "reconnecting"
                        : clock.started && bytes ? "sending"
                                                 : "connecting";
    reply["primary"] = {{"bytes", bytes}, {"state", state}};
    reply["tracks"] = std::move(tracks);
    Json routes = Json::array();
    if (feeds[0].output && !feeds[0].draining)
      routes.push_back(feeds[0].describe("program"));
    if (feeds[1].output && !feeds[1].draining)
      routes.push_back(feeds[1].describe("portrait"));
    reply["outputs"] = std::move(routes);
    reply["message"] = "";
  }

public:
  explicit BroadcastOutput(config_t *active) : profile(active) {}

  bool leased() const { return !lease.owner.empty(); }
  bool active() const { return clock.started.has_value(); }
  bool sending() const {
    return active() || std::any_of(feeds.begin(), feeds.end(), [](const auto &feed) {
             return feed.output && obs_output_active(feed.output.get());
           });
  }
  bool busy() const {
    return leased() || pending || primary || draining_primary || portrait_canvas || feeds[0].output ||
           feeds[1].output;
  }

  void stop_primary() {
    const bool started = pending || primary;
    lease.primary = lease.dual = false;
    service_key.clear();
    pending.reset();
    if (primary) {
      primary->stop();
      draining_primary = std::move(primary);
    }
    clock.stop();
    reconnecting = false;
    reap();
    if (started)
      stream_event("stopped");
  }

  void release() {
    lease = {};
    stop_primary();
    for (auto &feed : feeds)
      feed.stop();
    layout.reset();
    reap();
  }

  // Discard the transfer before constructing encoders. Revalidate after
  // setup as it may take time to initialize hardware. No automatic fallback.
  void negotiated(const Json &config) {
    pending.reset();
    try {
      auto next = std::make_unique<enhanced::Broadcast>();
      if (admitted() &&
          next->prepare(config, service_key, vod_enabled(), lease.dual ? portrait_canvas.get() : nullptr) &&
          admitted() && next->start()) {
        service_key.clear();
        primary = std::move(next);
        return;
      }
    } catch (const Json::exception &) {
      // Untrusted provider data can contain secrets. Never log the response.
    }
    lease.primary = lease.dual = false;
    service_key.clear();
    stream_event("stopped");
  }

  void tick(bool poll_negotiation = true) {
    if (leased() && !lease.valid(now()))
      release();
    if (pending && poll_negotiation) {
      auto config = pending->poll();
      if (config)
        negotiated(*config);
    }
    if (primary && primary->finished())
      stop_primary();
    if (auto output = stream(); output && obs_output_active(output)) {
      const bool retry = obs_output_reconnecting(output);
      if (!active() && !retry) {
        clock.start(now());
        stream_event("started");
      } else if (active() && reconnecting != retry) {
        stream_event(retry ? "reconnecting" : "reconnected");
      }
      reconnecting = retry;
    }
    reap();
  }

  Json stream_clock() const {
    Json result{{"active", active()}, {"durationMs", clock.elapsed(now())}};
    if (active())
      result["sessionId"] = clock.session_id;
    return result;
  }

  Json stream_status() const {
    auto output = stream();
    const auto duration = clock.elapsed(now());
    return {{"outputActive", active()},
            {"outputReconnecting", reconnecting},
            {"outputDuration", duration},
            {"outputTimecode", timecode(duration)},
            {"outputBytes", output ? obs_output_get_total_bytes(output) : 0},
            {"outputSkippedFrames", output ? obs_output_get_frames_dropped(output) : 0},
            {"outputTotalFrames", output ? obs_output_get_total_frames(output) : 0},
            {"outputCongestion", output ? obs_output_get_congestion(output) : 0}};
  }

  Json command(const std::string &method, const Json &input) {
    Json result = Json::object();
    const auto caller = input.value("owner", "");
    bool success = false;
    if (method == "arm")
      success = arm(caller, input, result);
    else if (method == "status")
      success = true;
    else if (lease.renew(caller, now())) {
      if (method == "release") {
        release();
        success = true;
      } else if (method == "heartbeat")
        success = true;
      else if (method == "startPrimary")
        success = start_primary();
      else if (method == "stopPrimary") {
        stop_primary();
        result["primaryStopped"] = true;
        success = true;
      } else if (method == "feed")
        success = start_feed(input);
      else if (method == "stopFeed") {
        const auto name = input.value("feed", "");
        if (name == "program" || name == "portrait") {
          feeds[name == "program" ? 0 : 1].stop();
          success = true;
        }
      }
    }
    describe(result);
    result["success"] = success;
    return result;
  }
};

} // namespace stream3::engine::media
