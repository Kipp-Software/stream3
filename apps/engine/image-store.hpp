// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <cstdint>
#include <filesystem>
#include <functional>
#include <memory>
#include <optional>
#include <string>
#include <vector>
namespace stream3::images {
constexpr uint64_t max_image_bytes = 8 * 1024 * 1024;
constexpr uint64_t max_chunk_bytes = 64 * 1024;
constexpr uint64_t max_files = 128;
constexpr uint64_t max_store_bytes = 256 * 1024 * 1024;
constexpr uint64_t idle_ms = 30000;
struct Asset {
  std::string digest, format;
  uint64_t size = 0;
  std::string path;
};
struct Transfer {
  std::string transfer_id, digest, format;
  uint64_t size = 0, received = 0;
};
enum class Method { status, list, begin, chunk, commit, abort, erase };
struct Request {
  Method method = Method::status;
  std::string transfer_id, digest, format, bytes;
  uint64_t size = 0, offset = 0;
};
struct Response {
  std::string error;
  std::optional<Transfer> transfer;
  std::optional<Asset> asset;
  std::vector<Asset> assets;
  uint64_t file_count = 0, total_bytes = 0;
  bool changed = false;
};
/** One admitted operation, no waiting queue; all filesystem work belongs to its worker. */
class Store {
public:
  using Clock = std::function<uint64_t()>;
  explicit Store(std::filesystem::path directory, Clock clock = {}, std::function<void()> before_work = {});
  ~Store();
  Store(const Store &) = delete;
  Store &operator=(const Store &) = delete;
  Response call(Request request);
  void close();

private:
  struct Impl;
  std::unique_ptr<Impl> impl;
};
std::string sha256(const std::vector<unsigned char> &bytes);
std::string raster_format(const std::vector<unsigned char> &bytes);
std::vector<unsigned char> decode_chunk(const std::string &encoded);
} // namespace stream3::images
