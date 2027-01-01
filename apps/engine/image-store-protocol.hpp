// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "image-store.hpp"
#include <obs-data.h>
namespace stream3::images {
/** Called on the IPC worker, away from the engine and rendering threads. */
void request(Store &store, const char *method, obs_data_t *input, obs_data_t *output);
} // namespace stream3::images
