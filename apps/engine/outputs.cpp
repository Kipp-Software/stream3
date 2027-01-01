// SPDX-License-Identifier: GPL-2.0-or-later
// The engine thread owns the profile and every output. Capture and render
// threads communicate completion through libobs signals and atomic flags.
#include "broadcast-output.hpp"
#include "local-output.hpp"
#include <cstdlib>
#ifndef _WIN32
#include <unistd.h>
#endif

namespace stream3::engine {
namespace {
using namespace media;
constexpr int broadcast_protocol = 1;

const std::vector<std::string> methods{"engineIdentity",
                                       "retireEngine",
                                       "configureOutput",
                                       "outputSettings",
                                       "streamClock",
                                       "arm",
                                       "heartbeat",
                                       "status",
                                       "release",
                                       "startPrimary",
                                       "stopPrimary",
                                       "feed",
                                       "stopFeed",
                                       "GetProfileList",
                                       "GetProfileParameter",
                                       "SetProfileParameter",
                                       "GetOutputList",
                                       "GetStreamStatus",
                                       "StopStream",
                                       "GetRecordStatus",
                                       "StartRecord",
                                       "StopRecord",
                                       "PauseRecord",
                                       "ResumeRecord",
                                       "CreateRecordChapter",
                                       "GetReplayBufferStatus",
                                       "StartReplayBuffer",
                                       "StopReplayBuffer",
                                       "SaveReplayBuffer",
                                       "GetLastReplayBufferReplay"};

std::string default_directory() {
#ifdef _WIN32
  PWSTR path = nullptr;
  const auto result = SHGetKnownFolderPath(FOLDERID_Videos, KF_FLAG_DEFAULT, nullptr, &path);
  const auto folder = SUCCEEDED(result) && path ? utf8(path) : "";
  CoTaskMemFree(path);
  if (outputs::directory(folder))
    return folder;
#else
  const char *home_path = std::getenv("HOME");
  if (home_path && outputs::directory(home_path)) {
    const std::string home(home_path);
#ifdef __APPLE__
    const auto folder = home + "/Movies";
#else
    const auto *config = std::getenv("XDG_CONFIG_HOME");
    std::ifstream dirs((config && config[0] == '/' ? std::string(config) : home + "/.config") +
                       "/user-dirs.dirs");
    for (std::string line; std::getline(dirs, line);) {
      constexpr std::string_view prefix = "XDG_VIDEOS_DIR=\"";
      if (line.starts_with(prefix) && line.ends_with('"') && line.size() > prefix.size()) {
        auto value = line.substr(prefix.size(), line.size() - prefix.size() - 1);
        if (value.starts_with("$HOME/"))
          value.replace(0, 5, home);
        if (outputs::directory(value))
          return value;
      }
    }
    const auto folder = home + "/Videos";
#endif
    return outputs::directory(folder) ? folder : home;
  }
#endif
  return utf8(root());
}

using Profile = ObsRef<config_t, config_close>;

Profile open_profile() {
  config_t *config = nullptr;
  if (config_open(&config, utf8(root() / "production.ini").c_str(), CONFIG_OPEN_ALWAYS) != CONFIG_SUCCESS)
    throw std::runtime_error("The output profile could not be opened.");
  Profile profile(config);
  config_set_default_int(config, "Video", "OutputCX", 1920);
  config_set_default_int(config, "Video", "OutputCY", 1080);
  config_set_default_int(config, "Video", "FPSCommon", 60);
  config_set_default_int(config, "SimpleOutput", "VBitrate", 6000);
  config_set_default_int(config, "SimpleOutput", "RecRBTime", 30);
  config_set_default_int(config, "SimpleOutput", "RecTracks", 1);
  config_set_default_bool(config, "SimpleOutput", "UseAdvanced", false);
  config_set_default_bool(config, "SimpleOutput", "VodTrackEnabled", false);
  config_set_default_string(config, "SimpleOutput", "FilePath", default_directory().c_str());
  config_set_default_string(config, "SimpleOutput", "RecFormat2", "hybrid_mp4");
  config_set_default_bool(config, "Stream1", "EnableMultitrackVideo", true);
  if (!outputs::reset(config))
    throw std::runtime_error("The output video mode could not be restored.");
  const auto monitor = outputs::text(config, "Audio", "MonitoringDeviceId");
  if (!monitor.empty() && monitor != "default" && obs_audio_monitoring_available()) {
    const auto devices = outputs::monitoring_devices();
    const auto current = outputs::find_device(devices, monitor);
    if (current == devices.end() || !outputs::set_monitor(*current)) {
      config_set_string(config, "Audio", "MonitoringDeviceId", "default");
      config_set_string(config, "Audio", "MonitoringDeviceName", "System default");
    }
  }
  return profile;
}

Json profile_parameter(config_t *profile, const Json &input, bool write) {
  const auto category = input.value("parameterCategory", ""), key = input.value("parameterName", "");
  const bool flag = key == "UseAdvanced" || key == "VodTrackEnabled";
  if (category != "SimpleOutput" || (!flag && (write || key != "RecTracks")))
    fail(400, "Only live and VOD audio routing can be changed here.");
  if (!write) {
    auto value = outputs::text(profile, category.c_str(), key.c_str());
    return {{"parameterValue", value}, {"defaultParameterValue", flag ? "false" : "1"}};
  }
  if (outputsBusy())
    fail(500, "Stop all outputs before changing audio routing.");
  const auto value =
      input.at("parameterValue").is_null() ? std::string("false") : input.value("parameterValue", "");
  if (value != "true" && value != "false")
    fail(400, "Choose true or false.");
  const auto old = config_get_bool(profile, category.c_str(), key.c_str());
  config_set_bool(profile, category.c_str(), key.c_str(), value == "true");
  if (config_save_safe(profile, "tmp", nullptr) != CONFIG_SUCCESS) {
    config_set_bool(profile, category.c_str(), key.c_str(), old);
    fail(700, "Audio routing could not be saved.");
  }
  return Json::object();
}

struct Production {
  const std::string instance = uuid();
  Profile profile = open_profile();
  LocalOutput recording{false}, replay{true};
  BroadcastOutput broadcast{profile.get()};

#ifdef __APPLE__
  // An idle viewer or reserved broadcast lease must not keep the Mac awake.
  // Ask once per output session, even if the OS denies the activity token.
  bool requested = false;
  ObsRef<os_performance_token_t, os_end_high_performance> activity;
  void updateActivity() {
    const bool running = recording.active() || replay.active() || broadcast.sending();
    if (requested == running)
      return;
    requested = running;
    activity.reset(running ? os_request_high_performance("stream3 active production") : nullptr);
  }
#endif

  bool busy() const {
    return recording.active() || replay.active() || broadcast.busy() || obs_video_active();
  }

  Json identity() const {
#ifdef _WIN32
    const auto pid = GetCurrentProcessId();
#else
    const auto pid = getpid();
#endif
    const bool local = recording.active() || replay.active();
    return {{"version", broadcast_protocol},
            {"success", true},
            {"processId", pid},
            {"instanceId", instance},
            {"canRetire", !busy()},
            {"busy", local},
            {"leased", broadcast.leased()},
            {"activity", recording.active() ? "recording"
                         : replay.active()  ? "replay"
                                            : "idle"}};
  }

  Json settings(const Json *input) const {
    ObsData data(input ? from_json(*input) : ObsData{});
    ObsData description(obs_data_create());
    const char *reason = input && !data    ? "invalid"
                         : input && busy() ? "busy"
                                           : outputs::settings(profile.get(), data.get(), description.get());
    auto result = reason ? Json{{"reason", reason}} : to_json(description.get());
    result["version"] = broadcast_protocol;
    result["success"] = !reason;
    return result;
  }
};

std::unique_ptr<Production> production;

} // namespace

void openOutputs() {
  portrait::register_source();
  production = std::make_unique<Production>();
}

void closeOutputs() {
  if (!production)
    return;
  production->broadcast.release();
  production->recording.close();
  production->replay.close();
  production.reset();
}

void tickOutputs() {
  if (!production)
    return;
  production->recording.tick();
  production->replay.tick();
  production->broadcast.tick();
#ifdef __APPLE__
  production->updateActivity();
#endif
}

bool outputsBusy() {
  return production && production->busy();
}

std::vector<std::string> outputMethods() {
  return methods;
}

std::optional<Json> outputRequest(const std::string &method, const Json &data) {
  if (std::find(methods.begin(), methods.end(), method) == methods.end())
    return std::nullopt;
  if (!production) {
    if (method == "engineIdentity" || method == "retireEngine")
      return Json{{"success", false}, {"version", broadcast_protocol}};
    fail(503, "The output engine is unavailable.");
  }
  auto &state = *production;
  auto &broadcast = state.broadcast;
  // Check lease expiry, but never advance a pending Twitch configuration
  // into transmission while handling an already queued cancellation.
  if (method == "release" || method == "stopPrimary")
    broadcast.tick(false);
  else
    tickOutputs();
  if (method == "engineIdentity")
    return state.identity();
  if (method == "retireEngine") {
    const bool accepted = !state.busy();
    if (accepted)
      retire();
    return Json{{"success", accepted}, {"version", broadcast_protocol}};
  }
  if (method == "outputSettings")
    return state.settings(nullptr);
  if (method == "configureOutput")
    return state.settings(&data);
  if (method == "streamClock")
    return broadcast.stream_clock();
  if (method == "GetProfileList")
    return Json{{"currentProfileName", "stream3"}, {"profiles", Json::array({"stream3"})}};
  if (method == "GetProfileParameter" || method == "SetProfileParameter")
    return profile_parameter(state.profile.get(), data, method == "SetProfileParameter");
  if (method == "GetOutputList") {
    Json outputs = Json::array();
    obs_enum_outputs(
        [](void *list, obs_output_t *output) {
          static_cast<Json *>(list)->push_back({{"outputName", obs_output_get_name(output)},
                                                {"outputKind", obs_output_get_id(output)},
                                                {"outputActive", obs_output_active(output)}});
          return true;
        },
        &outputs);
    if (broadcast.leased())
      outputs.push_back({{"outputName", "stream3-broadcast"}, {"outputActive", true}});
    return Json{{"outputs", std::move(outputs)}};
  }
  if (method == "GetStreamStatus")
    return broadcast.stream_status();
  if (method == "GetRecordStatus")
    return state.recording.status();
  if (method == "GetReplayBufferStatus")
    return state.replay.status();
  if (method == "GetLastReplayBufferReplay")
    return state.replay.last();
  if (method == "StopStream") {
    if (!broadcast.active())
      fail(501, "No active primary stream.");
    broadcast.stop_primary();
  } else if (method == "StartRecord")
    state.recording.start(state.profile.get());
  else if (method == "StopRecord")
    return state.recording.stop();
  else if (method == "PauseRecord" || method == "ResumeRecord")
    state.recording.pause(method == "PauseRecord");
  else if (method == "CreateRecordChapter")
    state.recording.chapter(data.value("chapterName", ""));
  else if (method == "StartReplayBuffer")
    state.replay.start(state.profile.get());
  else if (method == "StopReplayBuffer")
    return state.replay.stop();
  else if (method == "SaveReplayBuffer")
    state.replay.save();
  else {
    auto result = broadcast.command(method, data);
    result["version"] = broadcast_protocol;
    return result;
  }
  return Json::object();
}

} // namespace stream3::engine
