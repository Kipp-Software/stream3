// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
namespace stream3::engine {
void openPlatform();
void modulesReady();
void pumpPlatform(void (*tick)());
void closePlatform();
int run(int argc, const char *const *argv);
} // namespace stream3::engine
