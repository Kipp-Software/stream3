// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <cstdint>
#include <string>
namespace stream3::engine {
void startPreview();
void stopPreview();
std::string programFrame();
uint64_t previewTotalFrames();
} // namespace stream3::engine
