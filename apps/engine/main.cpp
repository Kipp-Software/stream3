// SPDX-License-Identifier: GPL-2.0-or-later
#include "engine.hpp"
#include "capture-request.hpp"
#include "image-store-protocol.hpp"
#include "platform.hpp"
#include "preview.hpp"
#include <obs.hpp>
#include <util/platform.h>
#include <curl/curl.h>
#include <algorithm>
#include <atomic>
#include <chrono>
#include <csignal>
#include <cstdlib>
#include <deque>
#include <fstream>
#include <future>
#include <mutex>
#include <thread>
#ifndef _WIN32
#include <sys/stat.h>
#endif

namespace stream3::engine {
namespace {
namespace fs = std::filesystem;
fs::path profile;
std::unique_ptr<images::Store> imagesStore;
os_cpu_usage_info_t *cpu;
volatile std::sig_atomic_t stopping = 0;
std::atomic_bool modified{false};
void interrupt(int) {
  stopping = 1;
}
std::string pathString(const fs::path &path) {
  auto text = path.u8string();
  return {reinterpret_cast<const char *>(text.data()), text.size()};
}

// Windows audio-device notifications use the libobs UI task queue. Run
// these on the same thread that owns profile changes and module lifetime.
std::thread::id owner;
std::mutex taskLock;
std::deque<std::packaged_task<void()>> tasks;
void schedule(obs_task_t task, void *context, bool wait) {
  if (wait && std::this_thread::get_id() == owner) {
    task(context);
    return;
  }
  std::packaged_task<void()> work([=] { task(context); });
  auto result = work.get_future();
  {
    std::lock_guard guard(taskLock);
    tasks.push_back(std::move(work));
  }
  if (wait)
    result.wait();
}
void drainTasks() {
  std::deque<std::packaged_task<void()>> work;
  {
    std::lock_guard guard(taskLock);
    work.swap(tasks);
  }
  for (auto &task : work)
    task();
}

// Output control and reads must remain available during a storage fault.
// Only the engine thread owns retries. dirty() can arrive during a save.
using SaveClock = std::chrono::steady_clock;
std::optional<SaveClock::time_point> retrySave;
void save(bool retiring = false) {
  if (!retiring && retrySave && SaveClock::now() < *retrySave)
    return;
  if (!modified.exchange(false))
    return;
  try {
    saveScenes();
    retrySave.reset();
  } catch (const std::exception &) {
    modified = true;
    if (!retrySave)
      std::fprintf(stderr, "Production scene changes are unsaved. Retrying.\n");
    retrySave = SaveClock::now() + std::chrono::seconds(3);
    if (retiring)
      fail(702, "Production scenes are unsaved. Check disk space and permissions before quitting.");
  }
}

const std::vector<std::string> storageMethods{"imageStoreStatus", "imageStoreList",   "imageStoreBegin",
                                              "imageStoreChunk",  "imageStoreCommit", "imageStoreAbort",
                                              "imageStoreDelete"};
Json version() {
  std::vector<std::string> methods{"GetVersion",          "GetStats",      "GetVideoSettings",
                                   "GetProgramFrame",     "captureAccess", "prepareMediaFrame",
                                   "screenCaptureTargets"};
  for (const auto &group : {sceneMethods(), outputMethods(), storageMethods})
    methods.insert(methods.end(), group.begin(), group.end());
  std::sort(methods.begin(), methods.end());
  methods.erase(std::unique(methods.begin(), methods.end()), methods.end());
  return {{"obsVersion", obs_get_version_string()},
          {"availableRequests", methods},
          {"supportedImageFormats", {"png", "jpeg", "jpg"}}};
}

Json stats() {
  const auto disk = os_get_free_disk_space(pathString(root()).c_str());
  auto *video = obs_get_video();
  return {{"sceneSaveFailed", retrySave.has_value()},
          {"activeFps", obs_get_active_fps()},
          {"cpuUsage", cpu ? os_cpu_usage_info_query(cpu) : 0.0},
          {"availableDiskSpace", double(disk) / 1048576},
          {"memoryUsage", double(os_get_proc_resident_size()) / 1048576},
          {"averageFrameRenderTime", double(obs_get_average_frame_time_ns()) / 1e6},
          {"renderSkippedFrames", obs_get_lagged_frames()},
          {"renderTotalFrames", obs_get_total_frames()},
          {"previewTotalFrames", previewTotalFrames()},
          {"outputSkippedFrames", video_output_get_skipped_frames(video)},
          {"outputTotalFrames", video_output_get_total_frames(video)}};
}
Json dimensions() {
  obs_video_info info{};
  if (!obs_get_video_info(&info))
    fail(503, "The video engine is unavailable.");
  return {{"baseWidth", info.base_width},     {"baseHeight", info.base_height},
          {"outputWidth", info.output_width}, {"outputHeight", info.output_height},
          {"fpsNumerator", info.fps_num},     {"fpsDenominator", info.fps_den}};
}

Json handle(const std::string &method, const Json &data) {
  if (method == "GetVersion")
    return version();
  if (method == "GetVideoSettings")
    return dimensions();
  if (method == "GetStats")
    return stats();
  if (method == "captureAccess")
    return captureAccess(data);
  if (auto result = sceneRequest(method, data))
    return *result;
  if (auto result = outputRequest(method, data))
    return *result;
  fail(204, "Unknown engine request.");
}
void loadModules() {
  OBSDataAutoRelease values = obs_data_create();
  obs_data_set_bool(values, "AbsoluteCoordinates", true);
  obs_data_set_bool(values, "BrowserHWAccel", false);
  obs_apply_private_data(values);
  // An unavailable optional hardware encoder may decline to load.
  // Only the core modules under this executable's release are admitted.
  obs_load_core_modules();
  obs_post_load_modules();
  for (const auto *module : {
           "obs-browser",
           "obs-ffmpeg",
           "obs-outputs",
           "obs-transitions",
           "obs-x264",
           "image-source",
           "obs-filters",
           "rtmp-services",
#ifdef _WIN32
           "win-wasapi",
           "win-dshow",
           "win-capture",
#elif defined(__APPLE__)
           "mac-avcapture",
           "mac-capture",
#endif
       }) {
    if (!obs_get_module(module))
      throw std::runtime_error(std::string("Missing production module ") + module);
  }
  modulesReady();
}
} // namespace

const fs::path &root() {
  return profile;
}
void dirty() {
  modified = true;
}
void retire() {
  stopping = 1;
}

bool resetVideo(uint32_t bw, uint32_t bh, uint32_t width, uint32_t height, uint32_t fps) {
  if (obs_video_active())
    return false;
  obs_video_info info{};
  info.graphics_module = GRAPHICS_MODULE;
  info.base_width = bw;
  info.base_height = bh;
  info.output_width = width;
  info.output_height = height;
  info.fps_num = fps;
  info.fps_den = 1;
  info.output_format = VIDEO_FORMAT_NV12;
  info.colorspace = VIDEO_CS_709;
  info.range = VIDEO_RANGE_PARTIAL;
  info.gpu_conversion = true;
  info.scale_type = OBS_SCALE_BICUBIC;
  obs_video_info previous{};
  const bool configured = obs_get_video_info(&previous);
  stopPreview();
  if (obs_reset_video(&info) == OBS_VIDEO_SUCCESS) {
    startPreview();
    return true;
  }
  if (configured && obs_reset_video(&previous) == OBS_VIDEO_SUCCESS)
    startPreview();
  else
    retire();
  return false;
}

Json dispatch(const std::string &method, const Json &data) {
  if (!data.is_object())
    fail(400, "Expected request fields.");
  try {
    if (method == "GetProgramFrame")
      return {{"imageData", programFrame()}};
    if (method.starts_with("imageStore")) {
      if (std::find(storageMethods.begin(), storageMethods.end(), method) == storageMethods.end())
        fail(204, "Unknown image request.");
      OBSDataAutoRelease input = obs_data_create_from_json(data.dump().c_str());
      OBSDataAutoRelease result = obs_data_create();
      if (!input || !result)
        fail(400, "Invalid image store fields.");
      images::request(*imagesStore, method.c_str(), input, result);
      return Json::parse(obs_data_get_json(result));
    }
    if (method == "retireEngine")
      save(true);
    auto result = handle(method, data);
    save();
    return result;
  } catch (const Json::exception &) {
    fail(400, "Invalid request fields.");
  }
}

int run(int argc, const char *const *argv) {
#ifdef _WIN32
  const auto *directory = _wgetenv(L"STREAM3_ENGINE_ROOT");
#else
  umask(0077);
  std::signal(SIGPIPE, SIG_IGN);
  const auto *directory = std::getenv("STREAM3_ENGINE_ROOT");
#endif
  if (!directory || !fs::path(directory).is_absolute())
    return 2;
  profile = directory;
  std::signal(SIGTERM, interrupt);
  std::signal(SIGINT, interrupt);
  owner = std::this_thread::get_id();
  bool platform = false, curl = false, started = false, loaded = false;
  int status = 0;
  std::ofstream journal;
  const char *phase = "ownership";
  try {
    fs::create_directories(root());
    lockOwner();
    // Only lifecycle phases are persisted. libobs diagnostics can include
    // private source URLs and are confined to the launcher's stderr.
    journal.open(root() / "engine.log", std::ios::trunc);
    phase = "platform";
    openPlatform();
    platform = true;
    curl = curl_global_init(CURL_GLOBAL_DEFAULT) == CURLE_OK;
    if (!curl)
      throw std::runtime_error("Could not initialize networking.");
    phase = "startup";
    fs::create_directories(root() / "modules");
    obs_set_cmdline_args(argc, argv);
    started = obs_startup("en-US", pathString(root() / "modules").c_str(), nullptr);
    if (!started)
      throw std::runtime_error("Could not initialize libobs.");
    obs_set_ui_task_handler(schedule);
    drainTasks();
    phase = "audio";
    obs_audio_info audio{48000, SPEAKERS_STEREO};
    if (!obs_reset_audio(&audio))
      throw std::runtime_error("Could not initialize audio.");
    phase = "video";
    if (!resetVideo(1920, 1080, 1920, 1080, 60))
      throw std::runtime_error("Could not initialize graphics.");
    phase = "modules";
    loadModules();
    phase = "outputs";
    openOutputs();
    phase = "scenes";
    imagesStore = std::make_unique<images::Store>(root() / "images");
    openScenes();
    loaded = true;
    save();
    cpu = os_cpu_usage_info_start();
    phase = "local connection";
    startIpc();
    phase = "running";
    journal << "ready" << std::endl;
    while (!stopping) {
      // Bound autoreleased capture objects to one turn of the Cocoa loop.
      pumpPlatform([] {
        drainTasks();
        pollIpc();
        tickOutputs();
        tickScenes();
        save();
      });
      waitForIpc();
    }
  } catch (const std::exception &e) {
    std::fprintf(stderr, "Production engine failed during %s: %s\n", phase, e.what());
    journal << "failed during " << phase << std::endl;
    status = 1;
  }
  stopIpc();
  if (started) {
    stopPreview();
    if (cpu)
      os_cpu_usage_info_destroy(cpu);
    closeOutputs();
    if (loaded)
      closeScenes();
    imagesStore.reset();
    // Source destructors can enqueue graphics work (notably win-capture).
    do {
      drainTasks();
    } while (obs_wait_for_destroy_queue());
    obs_shutdown();
    journal << "shutdown, remaining allocations " << bnum_allocs() << std::endl;
  }
  if (curl)
    curl_global_cleanup();
  if (platform)
    closePlatform();
  unlockOwner();
  return status;
}
} // namespace stream3::engine
