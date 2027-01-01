// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "encoders.hpp"
#include <curl/curl.h>
#include <fstream>
#include <set>
#ifdef _WIN32
#include <dxgi.h>
#include <shlobj.h>
#include <util/windows/win-version.h>
#elif defined(__APPLE__)
#include <sys/sysctl.h>
#else
#include <sys/utsname.h>
#endif

namespace stream3::engine::enhanced {

// The IVS request follows the libobs encoder configuration schema shipped
// with OBS 33.0.3. Collect capabilities only for an admitted Twitch start.
inline Json capabilities() {
  Json cpu{{"physical_cores", os_get_physical_cores()},
           {"logical_cores", os_get_logical_cores()},
           {"speed", nullptr},
           {"name", nullptr}};
  Json system{{"version", "unknown"}, {"name", "unknown"},
              {"build", 0},           {"release", "unknown"},
              {"revision", ""},       {"bits", 64},
              {"arm", false},         {"armEmulation", os_get_emulation_status()}};
  Json devices = Json::array();
#ifdef _WIN32
  win_version_info version{};
  get_win_ver(&version);
  system["name"] = "Windows";
  system["version"] = std::to_string(version.major) + "." + std::to_string(version.minor);
  system["build"] = version.build;
  system["revision"] = std::to_string(version.revis);
  system["arm"] = is_arm64_windows();
  constexpr auto cpu_path = L"HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0";
  DWORD mhz = 0, length = sizeof(mhz);
  if (RegGetValueW(HKEY_LOCAL_MACHINE, cpu_path, L"~MHz", RRF_RT_REG_DWORD, nullptr, &mhz, &length) ==
      ERROR_SUCCESS)
    cpu["speed"] = mhz;
  WCHAR name[256]{};
  length = sizeof(name);
  if (RegGetValueW(HKEY_LOCAL_MACHINE, cpu_path, L"ProcessorNameString", RRF_RT_REG_SZ, nullptr, name,
                   &length) == ERROR_SUCCESS)
    cpu["name"] = media::utf8(name);
  IDXGIFactory1 *factory = nullptr;
  if (SUCCEEDED(CreateDXGIFactory1(IID_PPV_ARGS(&factory)))) {
    for (UINT i = 0; i < 32; ++i) {
      IDXGIAdapter1 *adapter = nullptr;
      if (FAILED(factory->EnumAdapters1(i, &adapter)))
        break;
      DXGI_ADAPTER_DESC1 desc{};
      LARGE_INTEGER driver{};
      const bool hardware = SUCCEEDED(adapter->GetDesc1(&desc)) && !(desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE);
      const bool driver_known = SUCCEEDED(adapter->CheckInterfaceSupport(__uuidof(IDXGIDevice), &driver));
      adapter->Release();
      if (!hardware)
        continue;
      Json gpu{{"model", media::utf8(desc.Description)},
               {"vendor_id", desc.VendorId},
               {"device_id", desc.DeviceId},
               {"dedicated_video_memory", desc.DedicatedVideoMemory},
               {"shared_system_memory", desc.SharedSystemMemory},
               {"driver_version", nullptr}};
      if (driver_known) {
        gpu["driver_version"] =
            std::to_string(HIWORD(driver.HighPart)) + "." + std::to_string(LOWORD(driver.HighPart)) + "." +
            std::to_string(HIWORD(driver.LowPart)) + "." + std::to_string(LOWORD(driver.LowPart));
      }
      devices.push_back(std::move(gpu));
    }
    factory->Release();
  }
#elif defined(__APPLE__)
  auto sysinfo = [](const char *key) {
    char buffer[256]{};
    size_t length = sizeof buffer;
    return std::string(sysctlbyname(key, buffer, &length, nullptr, 0) == 0 ? buffer : "unknown");
  };
  system["name"] = "macOS";
  system["version"] = sysinfo("kern.osproductversion");
  system["revision"] = sysinfo("kern.osversion");
  system["arm"] = true;
  cpu["name"] = sysinfo("machdep.cpu.brand_string");
  devices.push_back({{"model", cpu["name"]},
                     {"vendor_id", 0x106b},
                     {"device_id", 0},
                     {"dedicated_video_memory", 0},
                     {"shared_system_memory", os_get_sys_total_size()},
                     {"driver_version", nullptr}});
#else
  utsname host{};
  system["name"] = "Linux";
  if (uname(&host) == 0) {
    system["version"] = host.release;
    system["arm"] = std::string_view(host.machine).starts_with("aarch");
  }
  std::ifstream processor("/proc/cpuinfo");
  for (std::string line; std::getline(processor, line);) {
    const auto offset = line.find(": ");
    if (offset != std::string::npos && line.starts_with("model name")) {
      cpu["name"] = line.substr(offset + 2, 256);
      break;
    }
  }
  obs_enter_graphics();
  const auto *renderer = gs_get_renderer();
  const auto *driver = gs_get_driver_version();
  const std::string model = renderer ? renderer : "Unknown";
  const std::string version = driver ? driver : "";
  const auto dedicated = uint64_t(gs_get_gpu_dmem()) * 1024;
  const auto shared = uint64_t(gs_get_gpu_smem()) * 1024;
  obs_leave_graphics();
  const auto vendor = model.find("NVIDIA") != std::string::npos  ? 0x10de
                      : model.find("Intel") != std::string::npos ? 0x8086
                      : model.find("AMD") != std::string::npos   ? 0x1002
                                                                 : 0;
  unsigned device = 0;
  // Do not guess a PCI device on a multi-adapter system.
  for (int i = 0; vendor && i < 32; ++i) {
    const auto path = "/sys/class/drm/card" + std::to_string(i) + "/device/";
    unsigned candidate = 0;
    if (!(std::ifstream(path + "vendor") >> std::hex >> candidate) || candidate != unsigned(vendor))
      continue;
    if (device) {
      device = 0;
      break;
    }
    std::ifstream(path + "device") >> std::hex >> device;
  }
  devices.push_back({{"model", model},
                     {"vendor_id", vendor},
                     {"device_id", device},
                     {"dedicated_video_memory", dedicated},
                     {"shared_system_memory", shared},
                     {"driver_version", version}});
#endif
  return {{"cpu", std::move(cpu)},
          {"gpu", std::move(devices)},
          {"system", std::move(system)},
          {"memory", {{"total", os_get_sys_total_size()}, {"free", os_get_sys_free_size()}}},
          {"gaming_features", nullptr}};
}

inline Json canvas_info(const obs_video_info &info) {
  return {{"width", info.output_width},
          {"height", info.output_height},
          {"canvas_width", info.base_width},
          {"canvas_height", info.base_height},
          {"framerate", {{"numerator", info.fps_num}, {"denominator", info.fps_den}}}};
}

inline Json request(const std::string &key, bool vod, obs_canvas_t *portrait) {
  obs_video_info video{};
  obs_audio_info2 audio{};
  if (!obs_get_video_info(&video) || !obs_get_audio_info2(&audio))
    return nullptr;
  Json canvases = Json::array({canvas_info(video)});
  if (portrait) {
    obs_video_info extra{};
    if (!obs_canvas_get_video_info(portrait, &extra))
      return nullptr;
    canvases.push_back(canvas_info(extra));
  }
  std::set<std::string> codecs;
  const char *id = nullptr;
  for (size_t i = 0; obs_enum_encoder_types(i, &id); ++i) {
    const auto *name = obs_get_encoder_codec(id);
    if (!name)
      continue;
    const std::string_view codec(name);
    if (codec == "h264" || codec == "av1")
      codecs.emplace(codec);
    if (codec == "hevc")
      codecs.emplace("h265");
  }
  return {{"service", "IVS"},
          {"schema_version", "2025-01-25"},
          {"authentication", key},
          {"client", {{"name", "stream3"}, {"version", STREAM3_APP_VERSION}, {"supported_codecs", codecs}}},
          {"capabilities", capabilities()},
          {"preferences",
           {{"maximum_aggregate_bitrate", nullptr},
            {"maximum_video_tracks", nullptr},
            {"vod_track_audio", vod},
            {"composition_gpu_index", video.adapter},
            {"audio_samples_per_sec", audio.samples_per_sec},
            {"audio_channels", get_audio_channels(audio.speakers)},
            {"audio_max_buffering_ms", audio.max_buffering_ms},
            {"audio_fixed_buffering", audio.fixed_buffering},
            {"canvases", std::move(canvases)}}}};
}

// A single transfer belongs to one lease. The engine thread pumps it and
// removes the handle on revocation. There are no detached continuations.
class Negotiation {
  CURLM *multi = curl_multi_init();
  CURL *http = curl_easy_init();
  curl_slist *headers = curl_slist_append(nullptr, "Content-Type: application/json");
  bool attached = false;
  std::string body, response;

  static size_t collect(char *data, size_t size, size_t count, void *context) {
    auto &text = static_cast<Negotiation *>(context)->response;
    if (!size || count > (1024 * 1024 - text.size()) / size)
      return 0;
    try {
      text.append(data, size * count);
    } catch (...) {
      return 0;
    }
    return size * count;
  }

public:
  Negotiation() = default;
  Negotiation(const Negotiation &) = delete;
  Negotiation &operator=(const Negotiation &) = delete;

  ~Negotiation() {
    if (attached)
      curl_multi_remove_handle(multi, http);
    if (http)
      curl_easy_cleanup(http);
    if (multi)
      curl_multi_cleanup(multi);
    curl_slist_free_all(headers);
  }

  bool begin(const Json &payload) {
    if (!multi || !http || !headers || !payload.is_object())
      return false;
    body = payload.dump();
    // This fixed HTTPS endpoint is the sole provider of Enhanced ingest URLs.
    // Never follow a redirect carrying the authentication key.
    if (curl_easy_setopt(http, CURLOPT_URL, "https://ingest.twitch.tv/api/v3/GetClientConfiguration") ||
        curl_easy_setopt(http, CURLOPT_USERAGENT, "stream3/libobs") ||
        curl_easy_setopt(http, CURLOPT_HTTPHEADER, headers) ||
        curl_easy_setopt(http, CURLOPT_POSTFIELDS, body.c_str()) ||
        curl_easy_setopt(http, CURLOPT_NOSIGNAL, 1L) || curl_easy_setopt(http, CURLOPT_TIMEOUT_MS, 5000L) ||
        curl_easy_setopt(http, CURLOPT_WRITEFUNCTION, collect) ||
        curl_easy_setopt(http, CURLOPT_WRITEDATA, this))
      return false;
    attached = curl_multi_add_handle(multi, http) == CURLM_OK;
    return attached;
  }

  // nullopt means pending, JSON null is a terminal failure.
  std::optional<Json> poll() {
    int running = 0;
    if (curl_multi_perform(multi, &running) != CURLM_OK)
      return Json(nullptr);
    if (running)
      return std::nullopt;
    int remaining = 0;
    CURLMsg *result = curl_multi_info_read(multi, &remaining);
    long code = 0;
    if (!result || result->msg != CURLMSG_DONE || result->data.result != CURLE_OK ||
        curl_easy_getinfo(http, CURLINFO_RESPONSE_CODE, &code) != CURLE_OK || code != 200)
      return Json(nullptr);
    auto config = Json::parse(response, nullptr, false);
    return config.is_object() ? std::move(config) : Json(nullptr);
  }
};

} // namespace stream3::engine::enhanced
