// SPDX-License-Identifier: GPL-2.0-or-later
#include "preview.hpp"
#include "preview-image.hpp"
#include "preview-color.hpp"
#include "engine.hpp"
#include <obs.h>
#include <util/platform.h>
#include <graphics/vec4.h>
#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstring>
#include <memory>
#include <mutex>
extern "C" {
#include <libavcodec/avcodec.h>
#include <libavutil/base64.h>
#include <libswscale/swscale.h>
}

namespace stream3::engine {
enum class ImageFormat { Png, Jpeg, Program };
static std::vector<uint8_t> encodeRgba(const uint8_t *, uint32_t, uint32_t, uint32_t, ImageFormat, int);

namespace {
template <typename T, void (*release)(T **)> struct Free {
  void operator()(T *object) const { release(&object); }
};
[[noreturn]] void encodeFailed() {
  fail(703, "The image could not be encoded.");
}

// The preview worker requests a single scaled readback. The render callback
// uses the finished mix, including transitions. It never blocks on a reader.
class ProgramFrames {
  static constexpr uint32_t width = PreviewImage::width, height = PreviewImage::height;
  static constexpr uint64_t period = 1000000000ULL / 12;
  enum class Stage { Idle, Render, Download, Ready, Failed, Closed };
  std::mutex mutex;
  std::condition_variable ready;
  Stage stage = Stage::Closed;
  std::unique_ptr<PreviewImage> image;
  uint64_t next = 0;
  gs_texrender_t *target = nullptr;
  gs_stagesurf_t *surface = nullptr;

  bool render(gs_texture_t *main) {
    if (!target)
      target = gs_texrender_create(GS_RGBA, GS_ZS_NONE);
    if (!surface)
      surface = gs_stagesurface_create(width, height, GS_RGBA);
    if (!target || !surface)
      return false;
    gs_texrender_reset(target);
    if (!gs_texrender_begin(target, width, height))
      return false;
    vec4 black;
    vec4_set(&black, 0.f, 0.f, 0.f, 1.f);
    gs_clear(GS_CLEAR_COLOR, &black, 0.f, 0);
    gs_ortho(0.f, float(gs_texture_get_width(main)), 0.f, float(gs_texture_get_height(main)), -100.f, 100.f);
    obs_render_main_texture();
    gs_texrender_end(target);
    gs_stage_texture(surface, gs_texrender_get_texture(target));
    return true;
  }
  bool download() {
    uint8_t *pixels{};
    uint32_t stride{};
    if (!gs_stagesurface_map(surface, &pixels, &stride))
      return false;
    const bool valid = image->read(pixels, stride);
    gs_stagesurface_unmap(surface);
    return valid;
  }
  static void rendered(void *object) { static_cast<ProgramFrames *>(object)->capture(); }
  void capture() {
    std::unique_lock lock(mutex, std::try_to_lock);
    if (!lock || (stage != Stage::Render && stage != Stage::Download))
      return;
    auto *main = obs_get_main_texture();
    if (!main || gs_get_render_target() != main)
      return;
    if (stage == Stage::Render) {
      const uint64_t now = os_gettime_ns();
      if (now < next)
        return;
      next = (now - next >= period ? now : next) + period;
      if (render(main)) {
        // Map only after the GPU has had a frame to finish the copy.
        stage = Stage::Download;
        return;
      }
      stage = Stage::Failed;
    } else {
      stage = download() ? Stage::Ready : Stage::Failed;
    }
    ready.notify_one();
  }
  uint64_t generation = 0;

public:
  std::string take() {
    std::unique_lock lock(mutex);
    if (stage != Stage::Idle)
      fail(703, "Program preview busy.");
    if (!image)
      image = std::make_unique<PreviewImage>();
    stage = Stage::Render;
    const auto expected = generation;
    const auto budget = std::chrono::milliseconds(next == 0 ? 1500 : 500);
    ready.wait_for(lock, budget,
                   [&] { return stage == Stage::Ready || stage == Stage::Failed || generation != expected; });
    if (generation != expected)
      fail(703, "Video configuration changed.");
    const bool received = stage == Stage::Ready;
    stage = Stage::Idle;
    if (!received)
      fail(703, "Program preview unavailable.");
    // The image worker owns the sample during encoding, so neither the
    // render thread nor a video reset has to wait on FFmpeg.
    auto sample = std::move(image);
    lock.unlock();
    auto result = sample->encoded([](const uint8_t *rgba) {
      return "data:image/jpeg;base64," +
             base64(encodeRgba(rgba, width, height, PreviewImage::pitch, ImageFormat::Program, 65));
    });
    lock.lock();
    if (generation != expected)
      fail(703, "Video configuration changed.");
    if (!image)
      image = std::move(sample);
    return result;
  }
  void start() {
    {
      std::lock_guard lock(mutex);
      stage = Stage::Idle;
      next = 0;
    }
    obs_add_main_rendered_callback(rendered, this);
  }
  void stop() {
    {
      std::lock_guard lock(mutex);
      if (stage == Stage::Closed)
        return;
      stage = Stage::Closed;
      ++generation;
      image.reset();
      ready.notify_all();
    }
    obs_remove_main_rendered_callback(rendered, this);
    if (target || surface) {
      obs_enter_graphics();
      gs_stagesurface_destroy(surface);
      gs_texrender_destroy(target);
      surface = nullptr;
      target = nullptr;
      obs_leave_graphics();
    }
  }
};
ProgramFrames program;
std::atomic<uint64_t> completedFrames{0};
} // namespace

void startPreview() {
  program.start();
}
void stopPreview() {
  program.stop();
}
std::string programFrame() {
  auto frame = program.take();
  completedFrames.fetch_add(1, std::memory_order_relaxed);
  return frame;
}
uint64_t previewTotalFrames() {
  return completedFrames.load(std::memory_order_relaxed);
}

std::string base64(const std::vector<uint8_t> &bytes) {
  if (bytes.size() > (INT_MAX / 4))
    encodeFailed();
  std::string encoded(AV_BASE64_SIZE(static_cast<int>(bytes.size())), '\0');
  if (!av_base64_encode(encoded.data(), static_cast<int>(encoded.size()), bytes.data(),
                        static_cast<int>(bytes.size())))
    encodeFailed();
  encoded.pop_back();
  return encoded;
}

std::vector<uint8_t> encodeImage(const uint8_t *rgba, uint32_t width, uint32_t height, uint32_t stride,
                                 bool jpeg, int quality) {
  return encodeRgba(rgba, width, height, stride, jpeg ? ImageFormat::Jpeg : ImageFormat::Png, quality);
}

static std::vector<uint8_t> encodeRgba(const uint8_t *rgba, uint32_t width, uint32_t height, uint32_t stride,
                                       ImageFormat format, int quality) {
  const bool jpeg = format != ImageFormat::Png;
  if (!rgba || !width || !height || width > 8192 || height > 8192 || stride < width * 4 || stride > INT_MAX)
    fail(400, "Invalid image dimensions.");
  const auto *codec = avcodec_find_encoder(jpeg ? AV_CODEC_ID_MJPEG : AV_CODEC_ID_PNG);
  if (!codec)
    encodeFailed();
  std::unique_ptr<AVCodecContext, Free<AVCodecContext, avcodec_free_context>> context(
      avcodec_alloc_context3(codec));
  std::unique_ptr<AVFrame, Free<AVFrame, av_frame_free>> frame(av_frame_alloc());
  std::unique_ptr<AVPacket, Free<AVPacket, av_packet_free>> packet(av_packet_alloc());
  if (!context || !frame || !packet)
    encodeFailed();
  context->width = static_cast<int>(width);
  context->height = static_cast<int>(height);
  context->time_base = {1, 1};
  context->thread_count = 1;
  context->pix_fmt = jpeg ? AV_PIX_FMT_YUV420P : AV_PIX_FMT_RGBA;
  context->color_range = AVCOL_RANGE_JPEG;
  if (jpeg) {
    context->flags |= AV_CODEC_FLAG_QSCALE;
    context->global_quality = FF_QP2LAMBDA * (2 + (100 - std::clamp(quality, 1, 100)) * 20 / 100);
  }
  if (avcodec_open2(context.get(), codec, nullptr) < 0)
    encodeFailed();
  frame->width = context->width;
  frame->height = context->height;
  frame->format = context->pix_fmt;
  frame->color_range = context->color_range;
  frame->quality = context->global_quality;
  frame->pts = 0;
  if (av_frame_get_buffer(frame.get(), 32) < 0)
    encodeFailed();
  bool converted = false;
#ifdef __APPLE__
  if (format == ImageFormat::Program && width == PreviewImage::width && height == PreviewImage::height)
    converted = convertPreview(rgba, stride, frame->data, frame->linesize);
#endif
  if (jpeg && !converted) {
    std::unique_ptr<SwsContext, decltype(&sws_freeContext)> color(
        sws_getContext(context->width, context->height, AV_PIX_FMT_RGBA, context->width, context->height,
                       context->pix_fmt, SWS_BILINEAR, nullptr, nullptr, nullptr),
        sws_freeContext);
    const auto *matrix = sws_getCoefficients(SWS_CS_ITU601);
    if (!color || sws_setColorspaceDetails(color.get(), matrix, 1, matrix, 1, 0, 1 << 16, 1 << 16) < 0)
      encodeFailed();
    const int strides[4] = {static_cast<int>(stride)};
    const uint8_t *planes[4] = {rgba};
    if (sws_scale(color.get(), planes, strides, 0, frame->height, frame->data, frame->linesize) !=
        frame->height)
      encodeFailed();
  } else if (!jpeg) {
    for (uint32_t y = 0; y < height; ++y)
      std::memcpy(frame->data[0] + size_t(y) * frame->linesize[0], rgba + size_t(y) * stride, width * 4);
  }
  if (avcodec_send_frame(context.get(), frame.get()) < 0 ||
      avcodec_receive_packet(context.get(), packet.get()) < 0 || packet->size < 1)
    encodeFailed();
  return {packet->data, packet->data + packet->size};
}
} // namespace stream3::engine
