// SPDX-License-Identifier: GPL-2.0-or-later
#include "image-store-protocol.hpp"
#include <cmath>
#include <cstring>
#include <stdexcept>
namespace stream3::images {
namespace {
std::string string(obs_data_t *data, const char *name, size_t limit) {
  obs_data_item_t *item = obs_data_item_byname(data, name);
  const bool valid = item && obs_data_item_gettype(item) == OBS_DATA_STRING;
  if (item)
    obs_data_item_release(&item);
  if (!valid)
    throw std::invalid_argument("invalid");
  const auto *value = obs_data_get_string(data, name);
  size_t size = 0;
  while (size <= limit && value[size])
    ++size;
  if (size > limit)
    throw std::invalid_argument("invalid");
  return std::string(value, size);
}
uint64_t number(obs_data_t *data, const char *name, uint64_t limit) {
  obs_data_item_t *item = obs_data_item_byname(data, name);
  const bool valid = item && obs_data_item_gettype(item) == OBS_DATA_NUMBER;
  if (item)
    obs_data_item_release(&item);
  if (!valid)
    throw std::invalid_argument("invalid");
  const double value = obs_data_get_double(data, name);
  if (!std::isfinite(value) || value < 0 || value > static_cast<double>(limit) || std::floor(value) != value)
    throw std::invalid_argument("invalid");
  return static_cast<uint64_t>(value);
}
obs_data_t *asset(const Asset &a) {
  auto *data = obs_data_create();
  obs_data_set_string(data, "digest", a.digest.c_str());
  obs_data_set_string(data, "format", a.format.c_str());
  obs_data_set_int(data, "size", static_cast<long long>(a.size));
  obs_data_set_string(data, "path", a.path.c_str());
  return data;
}
void set_asset(obs_data_t *out, const std::optional<Asset> &a) {
  auto *data = a ? asset(*a) : nullptr;
  obs_data_set_obj(out, "asset", data);
  if (data)
    obs_data_release(data);
}
void set_transfer(obs_data_t *out, const std::optional<Transfer> &t) {
  obs_data_t *data = nullptr;
  if (t) {
    data = obs_data_create();
    obs_data_set_string(data, "transferId", t->transfer_id.c_str());
    obs_data_set_string(data, "digest", t->digest.c_str());
    obs_data_set_string(data, "format", t->format.c_str());
    obs_data_set_int(data, "size", static_cast<long long>(t->size));
    obs_data_set_int(data, "received", static_cast<long long>(t->received));
  }
  obs_data_set_obj(out, "transfer", data);
  if (data)
    obs_data_release(data);
}
} // namespace
void request(Store &store, const char *method, obs_data_t *input, obs_data_t *output) {
  obs_data_set_int(output, "assetProtocol", 1);
  try {
    Request r;
    if (!std::strcmp(method, "imageStoreStatus"))
      r.method = Method::status;
    else if (!std::strcmp(method, "imageStoreList"))
      r.method = Method::list;
    else if (!std::strcmp(method, "imageStoreBegin"))
      r.method = Method::begin;
    else if (!std::strcmp(method, "imageStoreChunk"))
      r.method = Method::chunk;
    else if (!std::strcmp(method, "imageStoreCommit"))
      r.method = Method::commit;
    else if (!std::strcmp(method, "imageStoreAbort"))
      r.method = Method::abort;
    else if (!std::strcmp(method, "imageStoreDelete"))
      r.method = Method::erase;
    else
      throw std::invalid_argument("invalid");
    if (r.method == Method::begin || r.method == Method::chunk || r.method == Method::commit ||
        r.method == Method::abort)
      r.transfer_id = string(input, "transferId", 36);
    if (r.method == Method::begin || r.method == Method::commit || r.method == Method::erase)
      r.digest = string(input, "digest", 64);
    if (r.method == Method::begin || r.method == Method::commit) {
      r.format = string(input, "format", 4);
      r.size = number(input, "size", max_image_bytes);
    }
    if (r.method == Method::chunk) {
      r.offset = number(input, "offset", max_image_bytes);
      r.bytes = string(input, "bytes", ((max_chunk_bytes + 2) / 3) * 4);
    }
    auto result = store.call(r);
    if (!result.error.empty()) {
      obs_data_set_bool(output, "success", false);
      obs_data_set_string(output, "error", result.error.c_str());
      return;
    }
    obs_data_set_bool(output, "success", true);
    switch (r.method) {
    case Method::status: {
      obs_data_set_int(output, "fileCount", static_cast<long long>(result.file_count));
      obs_data_set_int(output, "totalBytes", static_cast<long long>(result.total_bytes));
      set_transfer(output, result.transfer);
      auto *limits = obs_data_create();
      obs_data_set_int(limits, "maxImageBytes", max_image_bytes);
      obs_data_set_int(limits, "maxChunkBytes", max_chunk_bytes);
      obs_data_set_int(limits, "maxFiles", max_files);
      obs_data_set_int(limits, "maxStoreBytes", max_store_bytes);
      obs_data_set_int(limits, "idleMs", idle_ms);
      obs_data_set_obj(output, "limits", limits);
      obs_data_release(limits);
      break;
    }
    case Method::list: {
      auto *list = obs_data_array_create();
      for (const auto &a : result.assets) {
        auto *data = asset(a);
        obs_data_array_push_back(list, data);
        obs_data_release(data);
      }
      obs_data_set_array(output, "assets", list);
      obs_data_array_release(list);
      break;
    }
    case Method::begin:
      set_transfer(output, result.transfer);
      set_asset(output, result.asset);
      break;
    case Method::chunk:
      set_transfer(output, result.transfer);
      break;
    case Method::commit:
      set_asset(output, result.asset);
      break;
    case Method::abort:
      obs_data_set_bool(output, "aborted", result.changed);
      break;
    case Method::erase:
      obs_data_set_bool(output, "deleted", result.changed);
      break;
    }
  } catch (...) {
    obs_data_set_bool(output, "success", false);
    obs_data_set_string(output, "error", "invalid");
  }
}
} // namespace stream3::images
