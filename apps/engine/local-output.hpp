// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "encoders.hpp"
#include "output-settings.hpp"
#include <atomic>

namespace stream3::engine::media {

// Recording and replay use independent encoders. Pausing a recording must
// never stop the live audio mix, the program feed or the replay clock.
class LocalOutput {
  const bool replay;
  Output output;
  bool stopping = false;
  std::string path, last_replay;
  uint64_t started = 0, paused = 0, excluded = 0, save_deadline = 0;
  uint64_t resumed = 0;
  bool pause_pending = false;
  std::atomic<bool> saved{false};

  static void on_saved(void *context, calldata_t *) { static_cast<LocalOutput *>(context)->saved = true; }

  void notify(const char *state) const {
    Json event{{"outputState", state}, {"outputActive", active()}};
    if (!replay)
      event["outputPath"] = path;
    emit(replay ? "ReplayBufferStateChanged" : "RecordStateChanged", std::move(event));
  }

  void finish_save() {
    if (!saved.exchange(false))
      return;
    save_deadline = 0;
    calldata_t args{};
    proc_handler_call(obs_output_get_proc_handler(output.get()), "get_last_replay", &args);
    const char *file = calldata_string(&args, "path");
    std::string result = file ? file : "";
    calldata_free(&args);
    if (result.empty())
      return;
    std::error_code error;
    const auto bytes = std::filesystem::file_size(outputs::utf8_path(result), error);
    if (!error && bytes) {
      last_replay = std::move(result);
      emit("ReplayBufferSaved", {{"savedReplayPath", last_replay}});
    }
  }

  void finish() {
    if (replay) {
      signal_handler_disconnect(obs_output_get_signal_handler(output.get()), "saved", on_saved, this);
      finish_save();
    }
    output.reset();
    stopping = false;
    started = paused = excluded = save_deadline = resumed = 0;
    pause_pending = false;
    notify("stopped");
    path.clear();
  }

  void check_active() const {
    if (!active() || stopping)
      fail(501, replay ? "The replay buffer is inactive." : "The recording is inactive.");
  }

public:
  explicit LocalOutput(bool is_replay) : replay(is_replay) {}

  bool active() const { return bool(output); }

  Json status() const {
    if (replay)
      return {{"outputActive", active()}};
    const auto duration = active() ? (paused ? paused : now()) - started - excluded : 0;
    return {{"outputActive", active()},
            {"outputPaused", paused != 0},
            {"outputDuration", duration},
            {"outputTimecode", timecode(duration)},
            {"outputBytes", active() ? obs_output_get_total_bytes(output.get()) : 0}};
  }

  void start(config_t *profile) {
    if (active())
      fail(500, "The selected output is already active.");
    obs_video_info video{};
    if (!obs_get_video_info(&video))
      fail(700, "Video is unavailable.");
    const auto current = outputs::read(profile, video);
    if (!outputs::supported(current))
      fail(700, "Check your video settings.");
    if (!outputs::directory(current.path))
      fail(700, "Choose an existing recording folder.");
    const bool mp4 = current.format == "hybrid_mp4";
    const auto *kind = replay ? "replay_buffer" : mp4 ? "mp4_output" : "ffmpeg_muxer";
    const auto *extension = mp4 ? "mp4" : "mkv";
    const auto *name = replay ? "stream3-replay" : "stream3-record";
    ObsData settings(obs_data_create());
    obs_data_set_string(settings.get(), "directory", current.path.c_str());
    obs_data_set_string(settings.get(), "extension", extension);
    obs_data_set_bool(settings.get(), "allow_spaces", true);
    if (replay) {
      obs_data_set_int(settings.get(), "max_time_sec", current.replay_seconds);
      obs_data_set_int(settings.get(), "max_size_mb", 512);
    } else {
      const std::string format = "stream3 %CCYY-%MM-%DD %hh-%mm-%ss " + uuid().substr(0, 8);
      char *filename = os_generate_formatted_filename(extension, true, format.c_str());
      if (!filename)
        fail(700, "Could not name the recording.");
      path = utf8(outputs::utf8_path(current.path) / outputs::utf8_path(filename));
      bfree(filename);
      obs_data_set_string(settings.get(), "path", path.c_str());
    }
    Canvas canvas(obs_get_main_canvas());
    auto start_encoder = [&](obs_encoder_t *encoder, bool) {
      Output next(obs_output_create(kind, name, settings.get(), nullptr));
      if (!next)
        return false;
      obs_output_set_video_encoder(next.get(), encoder);
      const auto tracks = config_get_uint(profile, "SimpleOutput", "RecTracks");
      size_t slot = 0;
      for (size_t i = 0; i < MAX_AUDIO_MIXES; ++i) {
        if (!(tracks & (1u << i)))
          continue;
        auto audio = recording_aac(name + std::string("-mix-") + std::to_string(i + 1), i);
        if (!audio)
          return false;
        obs_output_set_audio_encoder(next.get(), audio.get(), slot++);
      }
      if (!slot || !obs_output_start(next.get()))
        return false;
      output = std::move(next);
      return true;
    };
    if (!start_h264(name, canvas.get(), video.output_width, video.output_height, uint32_t(current.fps),
                    uint32_t(current.bitrate), start_encoder))
      fail(700, "Check the recording folder, free disk space and encoder availability.");
    if (replay) {
      last_replay.clear();
      signal_handler_connect(obs_output_get_signal_handler(output.get()), "saved", on_saved, this);
    }
    started = now();
    notify("started");
  }

  Json stop() {
    check_active();
    if (replay && save_deadline > now())
      fail(500, "Wait for the replay save to finish.");
    stopping = true;
    pause_pending = false;
    notify("stopping");
    obs_output_stop(output.get());
    return replay ? Json::object() : Json{{"outputPath", path}};
  }

  void pause(bool value) {
    check_active();
    pause_pending = false;
    if (value == (paused != 0))
      return;
    if (!obs_output_can_pause(output.get()))
      fail(700, "This recording cannot pause.");
    if (!obs_output_pause(output.get(), value)) {
      // An immediate second pause can arrive before both encoders have
      // consumed the resume timestamp. Report the actual state until they do.
      if (value && resumed && now() - resumed < 500) {
        pause_pending = true;
        return;
      }
      fail(700, "The recording could not change pause state.");
    }
    const auto time = now();
    if (value)
      paused = time;
    else {
      excluded += time - paused;
      resumed = time;
      paused = 0;
    }
    notify(value ? "paused" : "resumed");
  }

  void chapter(const std::string &name) {
    check_active();
    if (name.size() > 8000 || name.find('\0') != std::string::npos)
      fail(400, "Check the chapter name.");
    calldata_t args{};
    calldata_set_string(&args, "chapter_name", name.c_str());
    const bool ok = proc_handler_call(obs_output_get_proc_handler(output.get()), "add_chapter", &args);
    calldata_free(&args);
    if (!ok)
      fail(700, "Select Hybrid MP4 to add recording chapters.");
  }

  void save() {
    check_active();
    if (save_deadline > now())
      fail(500, "A replay is already being saved.");
    ObsData settings(obs_data_create());
    const std::string format = "stream3 Replay %CCYY-%MM-%DD %hh-%mm-%ss " + uuid().substr(0, 8);
    obs_data_set_string(settings.get(), "format", format.c_str());
    obs_output_update(output.get(), settings.get());
    calldata_t args{};
    const bool ok = proc_handler_call(obs_output_get_proc_handler(output.get()), "save", &args);
    calldata_free(&args);
    if (!ok)
      fail(700, "Could not save the replay.");
    save_deadline = now() + 30000;
  }

  Json last() const {
    if (last_replay.empty())
      fail(600, "No replay has been saved.");
    return {{"savedReplayPath", last_replay}};
  }

  void tick() {
    if (!output)
      return;
    if (replay)
      finish_save();
    // libobs sends its stop signal before the file writer is closed.
    // Wait until its encoder threads have detached before reporting idle.
    if (!obs_output_active(output.get()))
      finish();
    else if (pause_pending) {
      if (now() - resumed >= 500)
        pause_pending = false;
      else if (obs_output_pause(output.get(), true)) {
        pause_pending = false;
        paused = now();
        notify("paused");
      }
    }
  }

  void close() {
    if (!output)
      return;
    if (!stopping)
      obs_output_stop(output.get());
    finish();
  }
};

} // namespace stream3::engine::media
