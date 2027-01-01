// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <nlohmann/json.hpp>
#include <cstdint>
#include <filesystem>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace stream3::engine {
using Json = nlohmann::json;
struct RequestError : std::runtime_error {
  int code;
  RequestError(int code, const std::string &message) : std::runtime_error(message), code(code) {}
};
[[noreturn]] inline void fail(int code, const std::string &message) {
  throw RequestError(code, message);
}

// Only emit and dirty may be called on encoder, capture and render threads.
// All lifecycle operations and command dispatch belong to the engine thread.
const std::filesystem::path &root();
void dirty();
void retire();
bool resetVideo(uint32_t baseWidth, uint32_t baseHeight, uint32_t outputWidth, uint32_t outputHeight,
                uint32_t fps);
inline bool resetVideo(uint32_t width, uint32_t height, uint32_t fps) {
  return resetVideo(width, height, width, height, fps);
}

void lockOwner();
void startIpc();
void pollIpc();
void waitForIpc();
bool subscribed(std::string_view event);
void stopIpc();
void unlockOwner();
void emit(std::string event, Json data);
Json dispatch(const std::string &method, const Json &data);

void openScenes();
void closeScenes();
void saveScenes();
void tickScenes();
std::vector<std::string> sceneMethods();
std::optional<Json> sceneRequest(const std::string &method, const Json &data);

void openOutputs();
void closeOutputs();
void tickOutputs();
bool outputsBusy();
std::vector<std::string> outputMethods();
std::optional<Json> outputRequest(const std::string &method, const Json &data);

std::vector<uint8_t> encodeImage(const uint8_t *rgba, uint32_t width, uint32_t height, uint32_t stride,
                                 bool jpeg, int quality);
std::string base64(const std::vector<uint8_t> &bytes);
} // namespace stream3::engine
