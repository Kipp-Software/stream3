// SPDX-License-Identifier: GPL-2.0-or-later
#include "scenes.hpp"
#include <obs-audio-controls.h>
#include <array>
#include <chrono>
#include <mutex>
#include <unordered_map>

namespace stream3::engine::scenes {
namespace {
using Clock = std::chrono::steady_clock;
using namespace std::chrono_literals;

struct Signal {
  const char *name;
  const char *event;
};
Signal inputs[]{{"activate", "InputActiveStateChanged"},
                {"deactivate", "InputActiveStateChanged"},
                {"show", "InputShowStateChanged"},
                {"hide", "InputShowStateChanged"},
                {"media_started", "MediaInputPlaybackStarted"},
                {"media_ended", "MediaInputPlaybackEnded"},
                {"save", nullptr}};
Signal transitions[]{{"transition_start", "SceneTransitionStarted"},
                     {"transition_stop", "SceneTransitionEnded"},
                     {"transition_video_stop", "SceneTransitionVideoEnded"}};

void notify(void *opaque, calldata_t *data) noexcept {
  try {
    const auto &signal = *static_cast<const Signal *>(opaque);
    auto *source = static_cast<obs_source_t *>(calldata_ptr(data, "source"));
    if (!source || obs_source_removed(source))
      return;
    if (!signal.event) {
      // A portal selection can update its token asynchronously.
      sourceSaved();
      return;
    }
    const std::string_view name(signal.name);
    auto event = identity(source, name.starts_with("transition_") ? "transition" : "input");
    if (name == "activate" || name == "deactivate")
      event["videoActive"] = name == "activate";
    if (name == "show" || name == "hide")
      event["videoShowing"] = name == "show";
    emit(signal.event, std::move(event));
  } catch (...) {
    // Never unwind across a libobs callback.
  }
}

template <size_t N> void watch(obs_source_t *source, Signal (&signals)[N], bool enabled) {
  auto *handler = obs_source_get_signal_handler(source);
  for (auto &signal : signals) {
    if (enabled)
      signal_handler_connect(handler, signal.name, notify, &signal);
    else
      signal_handler_disconnect(handler, signal.name, notify, &signal);
  }
}

struct Meter {
  using Samples = std::array<std::array<float, 3>, MAX_AUDIO_CHANNELS>;
  std::mutex mutex;
  Clock::time_point last{};
  Samples samples{};
  Samples latest{};
  bool sampled = false;
  obs_volmeter_t *meter = nullptr;

  // Keep the highest peaks between pushes, without blocking the audio thread.
  static void sample(void *opaque, const float *magnitude, const float *peak, const float *raw) noexcept {
    auto &self = *static_cast<Meter *>(opaque);
    std::unique_lock lock(self.mutex, std::try_to_lock);
    if (!lock)
      return;
    self.last = Clock::now();
    for (size_t i = 0; i < self.samples.size(); ++i) {
      auto &channel = self.samples[i];
      channel = {magnitude[i], std::max(peak[i], channel[1]), std::max(raw[i], channel[2])};
    }
  }

  static Samples quiet() {
    Samples levels;
    for (auto &channel : levels)
      channel.fill(-INFINITY);
    return levels;
  }

  explicit Meter(obs_source_t *source)
      : samples(quiet()), latest(quiet()), meter(obs_volmeter_create(OBS_FADER_LOG)) {
    if (meter && obs_volmeter_attach_source(meter, source))
      obs_volmeter_add_callback(meter, sample, this);
  }
  ~Meter() {
    if (meter) {
      obs_volmeter_remove_callback(meter, sample, this);
      obs_volmeter_destroy(meter);
    }
  }
  Meter(const Meter &) = delete;
  Meter &operator=(const Meter &) = delete;

  // Roll over at the same cadence whether the consumer polls or listens.
  // A direct read never consumes peaks intended for another consumer.
  void advance(Clock::time_point now) {
    std::lock_guard lock(mutex);
    latest = now - last < 200ms ? samples : quiet();
    sampled = last != Clock::time_point{};
    samples = quiet();
  }

  Json levels() {
    auto current = latest;
    if (!sampled) {
      std::lock_guard lock(mutex);
      current = samples;
    }
    auto result = Json::array();
    auto count = meter ? std::clamp(obs_volmeter_get_nr_channels(meter), 0, MAX_AUDIO_CHANNELS) : 0;
    for (int i = 0; i < count; ++i) {
      for (auto &value : current[i])
        value = std::isfinite(value) ? std::pow(10.0f, value / 20.0f) : 0.0f;
      result.push_back(current[i]);
    }
    return result;
  }
};
std::unordered_map<obs_source_t *, Meter> meters;
Clock::time_point next{};

} // namespace

void watchInput(obs_source_t *source) {
  watch(source, inputs, true);
  if (audio(source))
    meters.try_emplace(source, source);
}

void unwatchInput(obs_source_t *source) {
  watch(source, inputs, false);
  meters.erase(source);
}

void watchTransition(obs_source_t *source, bool enabled) {
  watch(source, transitions, enabled);
}

void stopEvents() {
  for (const auto &source : sources())
    if (input(source))
      unwatchInput(source);
}

void sendMeters() {
  auto now = Clock::now();
  if (meters.empty() || now < next)
    return;
  next = now + 50ms;
  for (auto &[_, meter] : meters)
    meter.advance(now);
  if (subscribed("InputVolumeMeters"))
    emit("InputVolumeMeters", inputMeters());
}

Json inputMeters() {
  auto list = Json::array();
  for (auto &[source, meter] : meters) {
    auto row = identity(source, "input");
    row["inputLevelsMul"] = meter.levels();
    list.push_back(std::move(row));
  }
  Json result;
  result["inputs"] = std::move(list);
  return result;
}
} // namespace stream3::engine::scenes
