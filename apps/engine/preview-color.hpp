// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#ifdef __APPLE__
#include "preview-image.hpp"
#include <Accelerate/Accelerate.h>

namespace stream3::engine {
// The program texture has already been composited over black. Ignore its
// alpha byte just as swscale does. FFmpeg still owns JPEG coding and quality.
inline bool convertPreview(const uint8_t *rgba, uint32_t stride, uint8_t *const *planes, const int *pitches) {
  constexpr auto w = PreviewImage::width, h = PreviewImage::height;
  static_assert(w % 2 == 0 && h % 2 == 0);
  if (stride < PreviewImage::pitch || pitches[0] < int(w) || pitches[1] < int(w / 2) ||
      pitches[2] < int(w / 2))
    return false;
  const vImage_YpCbCrPixelRange fullRange{0, 128, 255, 255, 255, 0, 255, 0};
  vImage_ARGBToYpCbCr info;
  if (vImageConvert_ARGBToYpCbCr_GenerateConversion(kvImage_ARGBToYpCbCrMatrix_ITU_R_601_4, &fullRange, &info,
                                                    kvImageARGB8888, kvImage420Yp8_Cb8_Cr8,
                                                    kvImageNoFlags) != kvImageNoError)
    return false;
  const vImage_Buffer input{const_cast<uint8_t *>(rgba), h, w, stride};
  const vImage_Buffer y{planes[0], h, w, size_t(pitches[0])};
  const vImage_Buffer cb{planes[1], h / 2, w / 2, size_t(pitches[1])};
  const vImage_Buffer cr{planes[2], h / 2, w / 2, size_t(pitches[2])};
  const uint8_t rgbaToArgb[]{3, 0, 1, 2};
  return vImageConvert_ARGB8888To420Yp8_Cb8_Cr8(&input, &y, &cb, &cr, &info, rgbaToArgb, kvImageDoNotTile) ==
         kvImageNoError;
}
} // namespace stream3::engine
#endif
