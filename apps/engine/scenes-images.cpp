// SPDX-License-Identifier: GPL-2.0-or-later
#include "scenes-properties.hpp"
#include <cstring>
#include <fstream>

namespace stream3::engine::scenes {
const std::vector<std::string> imageMethods{"GetInputPropertiesListPropertyItems",
                                            "PressInputPropertiesButton", "GetSourceScreenshot",
                                            "SaveSourceScreenshot"};

namespace {
Properties propertiesFor(obs_source_t *source) {
  if (!input(source) || obs_obj_invalid(source))
    fail(604, "This input is unavailable.");
  requirePermission(obs_source_get_unversioned_id(source), capture_access_status);
  Properties properties(obs_source_properties(source), obs_properties_destroy);
  if (!properties)
    fail(604, "This source has no available properties.");
  return properties;
}

bool waiting(obs_source_t *source) {
  if (obs_source_active(source) || obs_source_showing(source))
    return false;
  const auto state = obs_source_media_get_state(source);
  return state == OBS_MEDIA_STATE_NONE || state == OBS_MEDIA_STATE_STOPPED || state == OBS_MEDIA_STATE_ENDED;
}

void invalidate(void *, calldata_t *data) {
  signal_handler_remove_current();
  auto *source = static_cast<obs_source_t *>(calldata_ptr(data, "source"));
  if (source && waiting(source))
    obs_source_output_video(source, nullptr);
}

void prepare(void *opaque) {
  auto *source = static_cast<obs_source_t *>(opaque);
  if (obs_source_get_width(source) || !waiting(source) || obs_source_media_get_duration(source) <= 0)
    return;
  calldata_t data;
  calldata_init(&data);
  bool video = proc_handler_call(obs_source_get_proc_handler(source), "get_nb_frames", &data) &&
               calldata_int(&data, "num_frames") > 0;
  calldata_free(&data);
  if (!video)
    return;
  // Only expose a frame the source already decoded. Never play or seek.
  // Clear the retained texture on the next file edit while still hidden.
  obs_source_show_preloaded_video(source);
  if (obs_source_get_width(source))
    signal_handler_connect(obs_source_get_signal_handler(source), "update", invalidate, nullptr);
}

[[noreturn]] void renderFailed() {
  fail(703, "Failed to render screenshot. Check the source and try again.");
}

std::vector<uint8_t> render(obs_source_t *source, uint32_t width, uint32_t height) {
  std::vector<uint8_t> rgba(static_cast<size_t>(width) * height * 4);
  Graphics guard;
  std::unique_ptr<gs_texrender_t, decltype(&gs_texrender_destroy)> target(
      gs_texrender_create(GS_RGBA, GS_ZS_NONE), gs_texrender_destroy);
  std::unique_ptr<gs_stagesurf_t, decltype(&gs_stagesurface_destroy)> surface(
      gs_stagesurface_create(width, height, GS_RGBA), gs_stagesurface_destroy);
  const auto srcWidth = obs_source_get_width(source), srcHeight = obs_source_get_height(source);
  if (!target || !surface || !srcWidth || !srcHeight || !gs_texrender_begin(target.get(), width, height))
    renderFailed();
  vec4 clear{};
  gs_clear(GS_CLEAR_COLOR, &clear, 0.f, 0);
  gs_ortho(0.f, static_cast<float>(srcWidth), 0.f, static_cast<float>(srcHeight), -100.f, 100.f);
  gs_blend_state_push();
  gs_blend_function(GS_BLEND_ONE, GS_BLEND_ZERO);
  obs_source_video_render(source);
  gs_blend_state_pop();
  gs_texrender_end(target.get());
  gs_stage_texture(surface.get(), gs_texrender_get_texture(target.get()));
  uint8_t *pixels = nullptr;
  uint32_t stride = 0;
  if (!gs_stagesurface_map(surface.get(), &pixels, &stride))
    renderFailed();
  bool valid = pixels && stride >= width * 4;
  if (valid)
    for (uint32_t y = 0; y < height; ++y)
      std::memcpy(rgba.data() + y * width * 4, pixels + static_cast<size_t>(y) * stride, width * 4);
  gs_stagesurface_unmap(surface.get());
  if (!valid)
    renderFailed();
  return rgba;
}

Json screenshot(const Json &data, bool save) {
  auto *source = lookup(data, "source");
  auto format = text(data, "imageFormat");
  const bool jpeg = format == "jpeg" || format == "jpg";
  if (!jpeg && format != "png")
    fail(400, "Select PNG or JPEG.");
  auto quality =
      data.contains("imageCompressionQuality") ? integer(data, "imageCompressionQuality", -1, 100) : -1;
  const auto sourceWidth = obs_source_get_width(source), sourceHeight = obs_source_get_height(source);
  if (!sourceWidth || !sourceHeight)
    renderFailed();
  uint64_t width = sourceWidth, height = sourceHeight;
  if (data.contains("imageWidth"))
    width = integer(data, "imageWidth", 8, 4096);
  if (data.contains("imageHeight"))
    height = integer(data, "imageHeight", 8, 4096);
  if (!data.contains("imageWidth"))
    width = (height * sourceWidth + sourceHeight / 2) / sourceHeight;
  if (!data.contains("imageHeight"))
    height = (width * sourceHeight + sourceWidth / 2) / sourceWidth;
  if (!width || !height || width > 8192 || height > 8192 || width * height > 16777216)
    fail(402, "Image dimensions exceed the screenshot limit.");
  auto w = static_cast<uint32_t>(width), h = static_cast<uint32_t>(height);
  const auto rgba = render(source, w, h);
  const auto bytes =
      encodeImage(rgba.data(), w, h, w * 4, jpeg, quality < 0 ? 85 : static_cast<int>(quality));
  if (!save) {
    // Leave room for Base64 expansion and the IPC frame envelope.
    if (bytes.size() > 5 * 1024 * 1024)
      fail(402, "Image exceeds the preview size limit.");
    std::string header = jpeg ? "data:image/jpeg;base64," : "data:image/png;base64,";
    return {{"imageData", header + base64(bytes)}};
  }
  const auto name = text(data, "imageFilePath", 16384);
  const std::filesystem::path path(std::u8string(name.begin(), name.end()));
  auto extension = path.extension().u8string();
  for (auto &c : extension)
    if (c >= u8'A' && c <= u8'Z')
      c = static_cast<char8_t>(c + (u8'a' - u8'A'));
  auto status = std::filesystem::symlink_status(path);
  if (!path.is_absolute() ||
      (jpeg ? extension != u8".jpeg" && extension != u8".jpg" : extension != u8".png") ||
      (std::filesystem::exists(status) && !std::filesystem::is_regular_file(status)))
    fail(400, "Choose an absolute path matching the screenshot format.");
  std::ofstream file(path, std::ios::binary);
  file.write(reinterpret_cast<const char *>(bytes.data()), static_cast<std::streamsize>(bytes.size()));
  file.close();
  if (!file)
    fail(702, "Could not save screenshot. Check the destination and permissions.");
  emit("ScreenshotSaved", {{"savedScreenshotPath", name}});
  return Json::object();
}
} // namespace

Json prepareMediaFrame(obs_source_t *source) {
  if (std::string_view(obs_source_get_unversioned_id(source)) != "ffmpeg_source")
    fail(604, "Choose a local media file.");
  OBSDataAutoRelease config = obs_source_get_settings(source);
  auto *file = obs_data_get_string(config, "local_file");
  if (!obs_data_get_bool(config, "is_local_file") || !file || !*file ||
      obs_data_get_bool(config, "close_when_inactive") || !obs_data_get_bool(config, "restart_on_activate"))
    fail(604, "This media source does not preload video when hidden.");
  if (!obs_data_get_bool(config, "looping") && !obs_data_get_bool(config, "clear_on_media_end"))
    fail(604, "Enable Loop or Hide when playback ends to preload a hidden video.");
  obs_queue_task(OBS_TASK_GRAPHICS, prepare, source, true);
  return {{"success", true}, {"ready", obs_source_get_width(source) && obs_source_get_height(source)}};
}

Json screenCaptureTargets(obs_source_t *source) {
  auto kind = std::string_view(obs_source_get_unversioned_id(source));
  bool audioCapture = kind == "sck_audio_capture";
  if (!audioCapture && kind != "screen_capture")
    fail(604, "Choose a macOS screen or audio capture source.");
  OBSDataAutoRelease config = obs_source_get_settings(source);
  auto type = obs_data_get_int(config, "type");
  if (audioCapture && type != 1)
    fail(604, "Choose application audio before choosing an application.");
  auto mode = audioCapture ? CaptureMode::ApplicationAudio
              : type == 2  ? CaptureMode::Application
                           : CaptureMode::Display;
  auto properties = propertiesFor(source);
  return captureTargets(properties.get(), mode);
}

Json imageRequest(const std::string &method, const Json &data) {
  if (method == "GetSourceScreenshot" || method == "SaveSourceScreenshot")
    return screenshot(data, method == "SaveSourceScreenshot");
  auto *source = lookup(data, "input");
  auto key = text(data, "propertyName");
  if (method == "PressInputPropertiesButton") {
    // Several Windows capture plugins expose blocking native setup dialogs.
    // Only the supported refresh and desktop portal actions may be invoked.
    std::string_view kind(obs_source_get_unversioned_id(source));
    if (!(kind == "browser_source" && key == "refreshnocache") &&
        !(kind == "pipewire-screen-capture-source" && key == "Reload"))
      fail(604, "This source action is unavailable.");
  }
  auto properties = propertiesFor(source);
  auto *property = obs_properties_get(properties.get(), key.c_str());
  if (!property)
    fail(600, "Source property no longer exists.");
  if (method == "GetInputPropertiesListPropertyItems")
    return {{"propertyItems", choices(property, false)}};
  if (obs_property_get_type(property) != OBS_PROPERTY_BUTTON || !obs_property_enabled(property) ||
      !obs_property_visible(property))
    fail(604, "This source action is unavailable.");
  obs_property_button_clicked(property, source);
  dirty();
  return Json::object();
}
} // namespace stream3::engine::scenes
