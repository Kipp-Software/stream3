// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <array>
#include <cstdint>
#include <cstring>
#include <string>

namespace stream3::engine {
// One sample, retained privately until the next readback or video reset.
// Compare all visible bytes. Never infer a still from source or scene IDs.
class PreviewImage {
public:
  static constexpr uint32_t width = 640, height = 360, pitch = width * 4;

  bool read(const uint8_t *mapped, uint32_t stride) noexcept {
    if (!mapped || stride < pitch)
      return false;
    // A packed surface takes one comparison. Ignore any padding on pitched
    // surfaces and copy only from the first changed row.
    const uint32_t rows = stride == pitch ? height : 1;
    for (uint32_t y = 0; y < height; y += rows) {
      auto *dst = pixels.data() + y * pitch;
      const auto *src = mapped + size_t(y) * stride;
      if (!jpeg.empty() && !std::memcmp(dst, src, rows * pitch))
        continue;
      jpeg.clear();
      std::memcpy(dst, src, rows * pitch);
    }
    return true;
  }

  template <class Encode> const std::string &encoded(Encode encode) {
    if (jpeg.empty())
      jpeg = encode(pixels.data());
    return jpeg;
  }

private:
  std::array<uint8_t, height * pitch> pixels;
  std::string jpeg;
};
} // namespace stream3::engine
