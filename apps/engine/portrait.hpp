// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <obs.h>
#include <graphics/vec4.h>
#include <algorithm>
#include <array>
#include <charconv>
#include <cmath>
#include <memory>
#include <string>

namespace stream3::portrait {

struct Rect {
  double x, y, width, height;
};

struct Region {
  Rect crop, target, viewport;
};

struct Composition {
  uint32_t width, height;
  vec4 background;
  std::array<Region, 4> regions;
  size_t count;
};

inline Rect centered(Rect rectangle, double aspect) {
  const double width = std::min(rectangle.width, rectangle.height * aspect);
  const double height = std::min(rectangle.height, rectangle.width / aspect);
  return {rectangle.x + (rectangle.width - width) / 2, rectangle.y + (rectangle.height - height) / 2, width,
          height};
}

inline bool read_rect(obs_data_t *region, const char *key, uint32_t width, uint32_t height, Rect &out) {
  auto rect = obs_data_get_obj(region, key);
  if (!rect)
    return false;
  bool valid = true;
  for (const char *name : {"x", "y", "width", "height"}) {
    auto item = obs_data_item_byname(rect, name);
    if (!item || obs_data_item_gettype(item) != OBS_DATA_NUMBER)
      valid = false;
    if (item)
      obs_data_item_release(&item);
  }
  const double x = obs_data_get_double(rect, "x"), y = obs_data_get_double(rect, "y");
  const double w = obs_data_get_double(rect, "width"), h = obs_data_get_double(rect, "height");
  obs_data_release(rect);
  if (!valid || !(x >= 0 && y >= 0 && w >= 0.02 && h >= 0.02 && x + w <= 1.000001 && y + h <= 1.000001))
    return false;
  out = {x * width, y * height, w * width, h * height};
  return true;
}

inline bool parse(obs_data_t *layout, uint32_t program_width, uint32_t program_height, Composition &out) {
  if (!layout || program_width <= program_height || !program_height)
    return false;
  const std::string color = obs_data_get_string(layout, "background");
  if (color.size() != 7 || color.front() != '#')
    return false;
  uint32_t rgb = 0;
  const auto *end = color.data() + color.size();
  auto parsed = std::from_chars(color.data() + 1, end, rgb, 16);
  if (parsed.ec != std::errc{} || parsed.ptr != end)
    return false;
  vec4_from_rgba_srgb(&out.background, 0xff000000 | (rgb & 0xff00) | (rgb >> 16) | ((rgb & 0xff) << 16));
  out.width = program_height;
  out.height = program_width;
  std::unique_ptr<obs_data_array_t, decltype(&obs_data_array_release)> regions(
      obs_data_get_array(layout, "regions"), obs_data_array_release);
  if (!regions)
    return false;
  out.count = obs_data_array_count(regions.get());
  if (!out.count || out.count > out.regions.size())
    return false;
  for (size_t i = 0; i < out.count; ++i) {
    std::unique_ptr<obs_data_t, decltype(&obs_data_release)> region(obs_data_array_item(regions.get(), i),
                                                                    obs_data_release);
    if (!region)
      return false;
    auto &draw = out.regions[i];
    if (!read_rect(region.get(), "source", program_width, program_height, draw.crop) ||
        !read_rect(region.get(), "target", out.width, out.height, draw.target))
      return false;
    const std::string fit = obs_data_get_string(region.get(), "fit");
    draw.viewport = draw.target;
    if (fit == "contain")
      draw.viewport = centered(draw.target, draw.crop.width / draw.crop.height);
    else if (fit == "cover")
      draw.crop = centered(draw.crop, draw.target.width / draw.target.height);
    else
      return false;
  }
  return true;
}

inline void viewport(const Rect &target) {
  const int x = int(std::round(target.x)), y = int(std::round(target.y));
  gs_set_viewport(x, y, std::max(1, int(std::round(target.x + target.width)) - x),
                  std::max(1, int(std::round(target.y + target.height)) - y));
}

inline void fill(const Rect &target, const vec4 &background) {
  const bool previous = gs_framebuffer_srgb_enabled();
  gs_enable_framebuffer_srgb(true);
  viewport(target);
  gs_ortho(0, 1, 0, 1, -100, 100);
  auto effect = obs_get_base_effect(OBS_EFFECT_SOLID);
  gs_effect_set_vec4(gs_effect_get_param_by_name(effect, "color"), &background);
  while (gs_effect_loop(effect, "Solid"))
    gs_draw_sprite(nullptr, 0, 1, 1);
  gs_enable_framebuffer_srgb(previous);
}

// libobs renders the main mix before this private canvas. Reuse its final
// texture, including transitions and filters, without a second capture graph.
inline void render(void *data, gs_effect_t *) {
  const auto &composition = *static_cast<const Composition *>(data);
  gs_projection_push();
  gs_viewport_push();
  gs_matrix_push();
  gs_matrix_identity();
  fill({0, 0, double(composition.width), double(composition.height)}, composition.background);
  for (size_t i = 0; i < composition.count; ++i) {
    const auto &region = composition.regions[i];
    fill(region.target, composition.background);
    viewport(region.viewport);
    const auto &crop = region.crop;
    gs_ortho(float(crop.x), float(crop.x + crop.width), float(crop.y), float(crop.y + crop.height), -100,
             100);
    obs_render_main_texture();
  }
  gs_matrix_pop();
  gs_viewport_pop();
  gs_projection_pop();
}

constexpr const char *source_id = "stream3_portrait_program";

inline void register_source() {
  obs_source_info info{};
  info.id = source_id;
  info.type = OBS_SOURCE_TYPE_INPUT;
  info.output_flags = OBS_SOURCE_VIDEO | OBS_SOURCE_CUSTOM_DRAW | OBS_SOURCE_CAP_DISABLED;
  info.get_name = [](void *) { return "stream3 portrait"; };
  info.create = [](obs_data_t *settings, obs_source_t *) -> void * {
    obs_video_info video{};
    auto composition = std::make_unique<Composition>();
    if (!obs_get_video_info(&video) || !parse(settings, video.base_width, video.base_height, *composition))
      return nullptr;
    return composition.release();
  };
  info.destroy = [](void *data) { delete static_cast<Composition *>(data); };
  info.get_width = [](void *data) { return static_cast<Composition *>(data)->width; };
  info.get_height = [](void *data) { return static_cast<Composition *>(data)->height; };
  info.video_render = render;
  obs_register_source(&info);
}

inline obs_canvas_t *create(obs_data_t *layout) {
  obs_video_info video{};
  if (!layout || !obs_get_video_info(&video))
    return nullptr;
  std::swap(video.base_width, video.base_height);
  std::swap(video.output_width, video.output_height);
  std::unique_ptr<obs_source_t, decltype(&obs_source_release)> source(
      obs_source_create_private(source_id, "stream3 portrait", layout), obs_source_release);
  if (!source || obs_obj_invalid(source.get()) || obs_source_get_width(source.get()) != video.base_width ||
      obs_source_get_height(source.get()) != video.base_height)
    return nullptr;
  // DEVICE is transient and does not mix audio. Portrait shares program audio.
  auto canvas = obs_canvas_create_private("stream3 portrait", &video, DEVICE);
  if (!canvas || !obs_canvas_get_video(canvas)) {
    if (canvas)
      obs_canvas_release(canvas);
    return nullptr;
  }
  obs_canvas_set_channel(canvas, 0, source.get());
  return canvas;
}

} // namespace stream3::portrait
