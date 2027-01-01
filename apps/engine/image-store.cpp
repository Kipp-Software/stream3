// SPDX-License-Identifier: GPL-2.0-or-later
#include "image-store.hpp"
#include "vendor/picosha2/picosha2.h"
#include <algorithm>
#include <array>
#include <chrono>
#include <condition_variable>
#include <cstring>
#include <future>
#include <map>
#include <mutex>
#include <stdexcept>
#include <thread>
#ifdef _WIN32
#include <windows.h>
#else
#include <dirent.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#endif
namespace stream3::images {
namespace fs = std::filesystem;
namespace {
struct Failure : std::runtime_error {
  using std::runtime_error::runtime_error;
};
[[noreturn]] void fail(const char *reason) {
  throw Failure(reason);
}
uint64_t monotonic() {
  return std::chrono::duration_cast<std::chrono::milliseconds>(
             std::chrono::steady_clock::now().time_since_epoch())
      .count();
}
bool digest_valid(const std::string &s) {
  return s.size() == 64 && s.find_first_not_of("0123456789abcdef") == std::string::npos;
}
bool uuid_valid(const std::string &s) {
  if (s.size() != 36)
    return false;
  for (size_t i = 0; i < s.size(); ++i) {
    if (i == 8 || i == 13 || i == 18 || i == 23) {
      if (s[i] != '-')
        return false;
    } else if (std::string("0123456789abcdef").find(s[i]) == std::string::npos)
      return false;
  }
  return s[14] == '4' && std::string("89ab").find(s[19]) != std::string::npos;
}
bool format_valid(const std::string &s) {
  return s == "png" || s == "jpeg" || s == "gif" || s == "webp";
}
void identity(const Request &r) {
  if (!uuid_valid(r.transfer_id) || !digest_valid(r.digest) || !format_valid(r.format) || !r.size ||
      r.size > max_image_bytes)
    fail("invalid");
}
void safe_entry(const fs::path &p, bool directory = false) {
  const auto s = fs::symlink_status(p);
  if (fs::is_symlink(s) || (directory ? !fs::is_directory(s) : !fs::is_regular_file(s)))
    fail("io");
#ifdef _WIN32
  const auto a = GetFileAttributesW(p.c_str());
  if (a == INVALID_FILE_ATTRIBUTES || (a & FILE_ATTRIBUTE_REPARSE_POINT))
    fail("io");
#endif
}
/** Opens only ordinary non-linked files; temp creation is exclusive. */
class File {
#ifdef _WIN32
  HANDLE handle = INVALID_HANDLE_VALUE;
#else
  int handle = -1;
#endif
public:
  File(const fs::path &path, bool create, bool writable = false, int directory_fd = -1) {
#ifdef _WIN32
    (void)directory_fd;
    handle = CreateFileW(path.c_str(), (create || writable) ? GENERIC_READ | GENERIC_WRITE : GENERIC_READ,
                         FILE_SHARE_READ, nullptr, create ? CREATE_NEW : OPEN_EXISTING,
                         FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
    if (handle == INVALID_HANDLE_VALUE)
      fail("io");
    BY_HANDLE_FILE_INFORMATION info{};
    if (!GetFileInformationByHandle(handle, &info) ||
        (info.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY)) ||
        info.nNumberOfLinks != 1) {
      CloseHandle(handle);
      handle = INVALID_HANDLE_VALUE;
      fail("io");
    }
#else
    handle = ::openat(directory_fd < 0 ? AT_FDCWD : directory_fd, path.c_str(),
                      (create     ? O_RDWR | O_CREAT | O_EXCL
                       : writable ? O_RDWR
                                  : O_RDONLY) |
                          O_NOFOLLOW | O_CLOEXEC,
                      0600);
    if (handle < 0)
      fail("io");
    struct stat info{};
    if (::fstat(handle, &info) || !S_ISREG(info.st_mode) || info.st_nlink != 1) {
      ::close(handle);
      handle = -1;
      fail("io");
    }
#endif
  }
  ~File() {
#ifdef _WIN32
    if (handle != INVALID_HANDLE_VALUE)
      CloseHandle(handle);
#else
    if (handle >= 0)
      ::close(handle);
#endif
  }
  File(const File &) = delete;
  File &operator=(const File &) = delete;
  void seek(uint64_t offset) {
#ifdef _WIN32
    LARGE_INTEGER where{};
    where.QuadPart = static_cast<LONGLONG>(offset);
    if (!SetFilePointerEx(handle, where, nullptr, FILE_BEGIN))
      fail("io");
#else
    if (::lseek(handle, static_cast<off_t>(offset), SEEK_SET) < 0)
      fail("io");
#endif
  }
  void write(uint64_t offset, const std::vector<unsigned char> &bytes) {
    seek(offset);
    size_t done = 0;
    while (done < bytes.size()) {
#ifdef _WIN32
      DWORD n = 0;
      if (!WriteFile(handle, bytes.data() + done, static_cast<DWORD>(bytes.size() - done), &n, nullptr) || !n)
        fail("io");
#else
      auto n = ::write(handle, bytes.data() + done, bytes.size() - done);
      if (n <= 0)
        fail("io");
#endif
      done += static_cast<size_t>(n);
    }
  }
  std::vector<unsigned char> read(uint64_t offset, size_t count) {
    seek(offset);
    std::vector<unsigned char> bytes(count);
    size_t done = 0;
    while (done < count) {
#ifdef _WIN32
      DWORD n = 0;
      if (!ReadFile(handle, bytes.data() + done, static_cast<DWORD>(count - done), &n, nullptr))
        fail("io");
#else
      auto n = ::read(handle, bytes.data() + done, count - done);
      if (n < 0)
        fail("io");
#endif
      if (!n)
        break;
      done += static_cast<size_t>(n);
    }
    bytes.resize(done);
    return bytes;
  }
  uint64_t size() {
#ifdef _WIN32
    LARGE_INTEGER value{};
    if (!GetFileSizeEx(handle, &value) || value.QuadPart < 0)
      fail("io");
    return static_cast<uint64_t>(value.QuadPart);
#else
    struct stat value{};
    if (::fstat(handle, &value) || value.st_size < 0)
      fail("io");
    return static_cast<uint64_t>(value.st_size);
#endif
  }
  void flush() {
#ifdef _WIN32
    if (!FlushFileBuffers(handle))
      fail("io");
#else
    if (::fsync(handle))
      fail("io");
#endif
  }
};
uint32_t be32(const unsigned char *p) {
  return (uint32_t(p[0]) << 24) | (uint32_t(p[1]) << 16) | (uint32_t(p[2]) << 8) | p[3];
}
uint32_t le32(const unsigned char *p) {
  return uint32_t(p[0]) | (uint32_t(p[1]) << 8) | (uint32_t(p[2]) << 16) | (uint32_t(p[3]) << 24);
}
uint32_t le24(const unsigned char *p) {
  return uint32_t(p[0]) | (uint32_t(p[1]) << 8) | (uint32_t(p[2]) << 16);
}
void dimensions(uint64_t w, uint64_t h) {
  if (!w || !h || w > 16384 || h > 16384 || w * h > 64 * 1024 * 1024)
    fail("invalid");
}
[[maybe_unused]] void sync_directory(const fs::path &directory) {
#ifndef _WIN32
  const int fd = ::open(directory.c_str(), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
  if (fd < 0)
    fail("io");
  const int result = ::fsync(fd);
  ::close(fd);
  if (result)
    fail("io");
#else
  (void)directory; // File data uses FlushFileBuffers; restart verifies published contents.
#endif
}
} // namespace
std::string sha256(const std::vector<unsigned char> &bytes) {
  return picosha2::hash256_hex_string(bytes);
}
std::vector<unsigned char> decode_chunk(const std::string &s) {
  if (s.empty() || s.size() > ((max_chunk_bytes + 2) / 3) * 4 || s.size() % 4)
    fail("invalid");
  const std::string alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::vector<unsigned char> bytes;
  bytes.reserve(s.size() / 4 * 3);
  for (size_t i = 0; i < s.size(); i += 4) {
    unsigned v[4]{};
    unsigned padding = 0;
    for (size_t k = 0; k < 4; ++k) {
      if (s[i + k] == '=') {
        if (i + 4 != s.size() || k < 2)
          fail("invalid");
        ++padding;
      } else {
        if (padding)
          fail("invalid");
        const auto n = alphabet.find(s[i + k]);
        if (n == std::string::npos)
          fail("invalid");
        v[k] = static_cast<unsigned>(n);
      }
    }
    if (padding > 2 || (padding == 2 && (v[1] & 15)) || (padding == 1 && (v[2] & 3)))
      fail("invalid");
    bytes.push_back(static_cast<unsigned char>((v[0] << 2) | (v[1] >> 4)));
    if (padding < 2)
      bytes.push_back(static_cast<unsigned char>((v[1] << 4) | (v[2] >> 2)));
    if (!padding)
      bytes.push_back(static_cast<unsigned char>((v[2] << 6) | v[3]));
  }
  if (bytes.size() > max_chunk_bytes)
    fail("invalid");
  return bytes;
}
std::string raster_format(const std::vector<unsigned char> &b) {
  if (b.size() < 12 || b.size() > max_image_bytes)
    fail("invalid");
  if (b.size() >= 33 && std::memcmp(b.data(), "\x89PNG\r\n\x1a\n", 8) == 0) {
    if (be32(b.data() + 8) != 13 || std::memcmp(b.data() + 12, "IHDR", 4))
      fail("invalid");
    dimensions(be32(b.data() + 16), be32(b.data() + 20));
    size_t p = 8;
    bool data = false, ended = false;
    while (p + 12 <= b.size()) {
      const size_t n = be32(b.data() + p);
      if (n > b.size() - p - 12)
        fail("invalid");
      const auto *type = b.data() + p + 4;
      if (!std::memcmp(type, "IDAT", 4) && n)
        data = true;
      if (!std::memcmp(type, "IEND", 4)) {
        if (n || p + 12 != b.size())
          fail("invalid");
        ended = true;
      }
      p += n + 12;
      if (ended)
        break;
    }
    if (!data || !ended || p != b.size())
      fail("invalid");
    return "png";
  }
  if (b.size() >= 13 && (!std::memcmp(b.data(), "GIF87a", 6) || !std::memcmp(b.data(), "GIF89a", 6))) {
    dimensions(b[6] | (uint32_t(b[7]) << 8), b[8] | (uint32_t(b[9]) << 8));
    size_t p = 13;
    if (b[10] & 128)
      p += 3 * (size_t(1) << ((b[10] & 7) + 1));
    bool image = false, ended = false;
    auto blocks = [&]() {
      while (p < b.size()) {
        const size_t n = b[p++];
        if (!n)
          return;
        if (n > b.size() - p)
          fail("invalid");
        p += n;
      }
      fail("invalid");
    };
    while (p < b.size()) {
      const auto type = b[p++];
      if (type == 0x3b) {
        ended = true;
        break;
      }
      if (type == 0x21) {
        if (p >= b.size())
          fail("invalid");
        ++p;
        blocks();
        continue;
      }
      if (type != 0x2c || b.size() - p < 9)
        fail("invalid");
      dimensions(b[p + 4] | (uint32_t(b[p + 5]) << 8), b[p + 6] | (uint32_t(b[p + 7]) << 8));
      const auto flags = b[p + 8];
      p += 9;
      if (flags & 128)
        p += 3 * (size_t(1) << ((flags & 7) + 1));
      if (p >= b.size() || b[p] < 2 || b[p] > 8)
        fail("invalid");
      ++p;
      blocks();
      image = true;
    }
    if (!image || !ended || p != b.size())
      fail("invalid");
    return "gif";
  }
  if (b[0] == 0xff && b[1] == 0xd8) {
    if (b[b.size() - 2] != 0xff || b.back() != 0xd9)
      fail("invalid");
    size_t p = 2;
    bool frame = false, scan = false;
    while (p + 4 <= b.size()) {
      if (b[p++] != 0xff)
        fail("invalid");
      while (p < b.size() && b[p] == 0xff)
        ++p;
      if (p >= b.size())
        break;
      const auto marker = b[p++];
      if (marker == 0xd9 || marker == 0x00)
        break;
      if (marker == 0x01 || (marker >= 0xd0 && marker <= 0xd7))
        continue;
      if (p + 2 > b.size())
        break;
      const size_t length = (size_t(b[p]) << 8) | b[p + 1];
      if (length < 2 || length > b.size() - p)
        fail("invalid");
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
        if (length < 8)
          fail("invalid");
        dimensions((uint32_t(b[p + 5]) << 8) | b[p + 6], (uint32_t(b[p + 3]) << 8) | b[p + 4]);
        frame = true;
      }
      if (marker == 0xda) {
        scan = true;
        break;
      }
      p += length;
    }
    if (frame && scan)
      return "jpeg";
    fail("invalid");
  }
  if (!std::memcmp(b.data(), "RIFF", 4) && !std::memcmp(b.data() + 8, "WEBP", 4)) {
    if (b.size() < 30 || uint64_t(le32(b.data() + 4)) + 8 != b.size())
      fail("invalid");
    size_t chunk = 12;
    bool pixels = false;
    while (chunk + 8 <= b.size()) {
      const size_t n = le32(b.data() + chunk + 4);
      if (n > b.size() - chunk - 8)
        fail("invalid");
      if (!std::memcmp(b.data() + chunk, "VP8 ", 4) || !std::memcmp(b.data() + chunk, "VP8L", 4) ||
          !std::memcmp(b.data() + chunk, "ANMF", 4))
        pixels = true;
      chunk += 8 + n + (n & 1);
    }
    if (chunk != b.size() || !pixels)
      fail("invalid");
    const auto first_length = le32(b.data() + 16);
    if (first_length < 10 && std::memcmp(b.data() + 12, "VP8L", 4))
      fail("invalid");
    if (first_length < 5)
      fail("invalid");
    const auto *p = b.data() + 20;
    if (!std::memcmp(b.data() + 12, "VP8X", 4))
      dimensions(1 + le24(p + 4), 1 + le24(p + 7));
    else if (!std::memcmp(b.data() + 12, "VP8L", 4) && p[0] == 0x2f)
      dimensions(1 + (p[1] | ((p[2] & 0x3f) << 8)),
                 1 + ((p[2] >> 6) | (uint32_t(p[3]) << 2) | ((p[4] & 15) << 10)));
    else if (!std::memcmp(b.data() + 12, "VP8 ", 4) && p[3] == 0x9d && p[4] == 1 && p[5] == 0x2a)
      dimensions((p[6] | (uint32_t(p[7]) << 8)) & 0x3fff, (p[8] | (uint32_t(p[9]) << 8)) & 0x3fff);
    else
      fail("invalid");
    return "webp";
  }
  fail("unsupported");
}
struct Store::Impl {
  fs::path directory;
  Clock clock;
  std::function<void()> before_work;
  std::map<std::string, Asset> assets;
  uint64_t total = 0, touched = 0;
  std::optional<Transfer> transfer;
  std::unique_ptr<File> file;
  std::string expired_id;
  std::mutex mutex;
  std::condition_variable condition;
  struct Job {
    Request request;
    std::promise<Response> result;
  };
  std::unique_ptr<Job> job;
  bool busy = false, closing = false;
  std::mutex close_mutex;
#ifndef _WIN32
  int directory_fd = -1;
#else
  HANDLE directory_handle = INVALID_HANDLE_VALUE;
  std::vector<HANDLE> directory_chain;
#endif
  std::thread worker;
  explicit Impl(fs::path path, Clock now, std::function<void()> hook)
      : directory(std::move(path)), clock(now ? std::move(now) : Clock(monotonic)),
        before_work(std::move(hook)), worker([this] { run(); }) {}
  ~Impl() {
    close();
#ifndef _WIN32
    if (directory_fd >= 0)
      ::close(directory_fd);
#else
    for (auto handle : directory_chain)
      CloseHandle(handle);
#endif
  }
  std::unique_ptr<File> open_file(const fs::path &path, bool create, bool writable = false) {
#ifndef _WIN32
    return std::make_unique<File>(path.filename(), create, writable, directory_fd);
#else
    root();
    return std::make_unique<File>(path, create, writable);
#endif
  }
  bool exists(const fs::path &path) {
#ifndef _WIN32
    struct stat info{};
    if (!::fstatat(directory_fd, path.filename().c_str(), &info, AT_SYMLINK_NOFOLLOW))
      return true;
    if (errno == ENOENT)
      return false;
    fail("io");
#else
    root();
    return fs::exists(path);
#endif
  }
  void ordinary(const fs::path &path) {
#ifndef _WIN32
    struct stat info{};
    if (::fstatat(directory_fd, path.filename().c_str(), &info, AT_SYMLINK_NOFOLLOW) ||
        !S_ISREG(info.st_mode))
      fail("io");
#else
    root();
    safe_entry(path);
#endif
  }
  void remove(const fs::path &path) {
    ordinary(path);
#ifndef _WIN32
    if (::unlinkat(directory_fd, path.filename().c_str(), 0))
      fail("io");
#else
    if (!fs::remove(path))
      fail("io");
#endif
  }
  bool equivalent(const fs::path &a, const fs::path &b) {
#ifndef _WIN32
    struct stat x{}, y{};
    if (::fstatat(directory_fd, a.filename().c_str(), &x, AT_SYMLINK_NOFOLLOW) ||
        ::fstatat(directory_fd, b.filename().c_str(), &y, AT_SYMLINK_NOFOLLOW))
      fail("io");
    return x.st_dev == y.st_dev && x.st_ino == y.st_ino;
#else
    root();
    return fs::equivalent(a, b);
#endif
  }
  void publish(const fs::path &a, const fs::path &b) {
#ifndef _WIN32
    if (::linkat(directory_fd, a.filename().c_str(), directory_fd, b.filename().c_str(), 0))
      fail("io");
    remove(a);
#else
    root();
    // Same directory and no REPLACE_EXISTING: publish atomically even on
    // volumes without hard links. The old temp name is consumed on success.
    if (!MoveFileExW(a.c_str(), b.c_str(), MOVEFILE_WRITE_THROUGH))
      fail("io");
#endif
  }
  void sync() {
#ifndef _WIN32
    if (::fsync(directory_fd))
      fail("io");
#else
    sync_directory(directory);
#endif
  }
  fs::path temporary() const { return directory / (".upload-" + transfer->transfer_id + ".tmp"); }
  void root() {
    safe_entry(directory, true);
#ifndef _WIN32
    if (directory_fd >= 0) {
      struct stat held{}, named{};
      if (::fstat(directory_fd, &held) || ::lstat(directory.c_str(), &named) || held.st_dev != named.st_dev ||
          held.st_ino != named.st_ino)
        fail("io");
    }
#else
    if (directory_handle != INVALID_HANDLE_VALUE) {
      BY_HANDLE_FILE_INFORMATION held{};
      HANDLE current =
          CreateFileW(directory.c_str(), FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                      OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
      BY_HANDLE_FILE_INFORMATION named{};
      bool valid = current != INVALID_HANDLE_VALUE && GetFileInformationByHandle(directory_handle, &held) &&
                   GetFileInformationByHandle(current, &named) &&
                   held.dwVolumeSerialNumber == named.dwVolumeSerialNumber &&
                   held.nFileIndexHigh == named.nFileIndexHigh && held.nFileIndexLow == named.nFileIndexLow;
      if (current != INVALID_HANDLE_VALUE)
        CloseHandle(current);
      if (!valid)
        fail("io");
    }
#endif
  }
  Asset inspect(const fs::path &path, const std::string &digest, const std::string &format) {
    ordinary(path);
    auto read = open_file(path, false);
    const auto size = read->size();
    if (!size || size > max_image_bytes)
      fail("io");
    const auto bytes = read->read(0, static_cast<size_t>(size) + 1);
    if (bytes.size() != size || sha256(bytes) != digest || raster_format(bytes) != format)
      fail("io");
    return {digest, format, bytes.size(), path.u8string()};
  }
  void initialize() {
    const auto directory_name = directory.u8string();
    if (!directory.is_absolute() || directory.u8string().size() > 1900 ||
        std::any_of(directory_name.begin(), directory_name.end(),
                    [](unsigned char c) { return c < 32 || c == 127; }))
      fail("io");
#ifndef _WIN32
    if (!fs::exists(directory))
      fs::create_directories(directory);
    root();
    directory_fd = ::open(directory.c_str(), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (directory_fd < 0)
      fail("io");
    if (::fchmod(directory_fd, 0700))
      fail("io");
#else
    // A user profile can be redirected. Resolve only the OS-provided roaming
    // data root, then pin the physical path and every app-owned subdirectory.
    wchar_t roaming[32768];
    const auto length = GetEnvironmentVariableW(L"APPDATA", roaming, 32768);
    if (length > 0 && length < 32768) {
      const fs::path profile(roaming);
      const auto suffix = directory.lexically_relative(profile);
      if (profile.is_absolute() && !suffix.empty() && *suffix.begin() != L".." &&
          directory == directory.lexically_normal()) {
        directory = fs::canonical(profile) / suffix;
      }
    }
    fs::path current = directory.root_path();
    auto pin = [&](const fs::path &path) {
      HANDLE h =
          CreateFileW(path.c_str(), FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                      OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
      if (h == INVALID_HANDLE_VALUE)
        fail("io");
      BY_HANDLE_FILE_INFORMATION info{};
      if (!GetFileInformationByHandle(h, &info) || !(info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) {
        CloseHandle(h);
        fail("io");
      }
      if (info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) {
        CloseHandle(h);
        fail("storage-layout");
      }
      directory_chain.push_back(h);
      directory_handle = h;
    };
    pin(current);
    for (const auto &part : directory.relative_path()) {
      if (part == "." || part == "..")
        fail("io");
      current /= part;
      if (!fs::exists(current))
        fs::create_directory(current);
      pin(current);
    }
    root();
#endif
    size_t entries = 0;
    std::vector<fs::path> committed, temporary;
    std::vector<fs::path> paths;
#ifndef _WIN32
    DIR *stream = ::fdopendir(::dup(directory_fd));
    if (!stream)
      fail("io");
    while (auto *entry = ::readdir(stream)) {
      const std::string name = entry->d_name;
      if (name == "." || name == "..")
        continue;
      if (paths.size() >= max_files + 1) {
        ::closedir(stream);
        fail("quota");
      }
      paths.push_back(directory / fs::u8path(name));
    }
    ::closedir(stream);
#else
    for (const auto &entry : fs::directory_iterator(directory)) {
      if (paths.size() >= max_files + 1)
        fail("quota");
      paths.push_back(entry.path());
    }
#endif
    for (const auto &path : paths) {
      if (++entries > max_files + 1)
        fail("quota");
      const auto name = path.filename().u8string();
      ordinary(path);
      if (name.size() == 48 && name.substr(0, 8) == ".upload-" && name.substr(44) == ".tmp" &&
          uuid_valid(name.substr(8, 36))) {
        temporary.push_back(path);
        continue;
      }
      const auto dot = name.find('.');
      if (dot != 64 || !digest_valid(name.substr(0, dot)) || !format_valid(name.substr(dot + 1)))
        fail("io");
      committed.push_back(path);
    }
    // A crash may leave both names of an atomically published hard link. Remove only recognized temps first.
    for (const auto &path : temporary) {
      remove(path);
    }
    for (const auto &path : committed) {
      const auto name = path.filename().u8string();
      const auto dot = name.find('.');
      auto value = inspect(path, name.substr(0, dot), name.substr(dot + 1));
      if (!assets.emplace(value.digest, value).second)
        fail("conflict");
      total += value.size;
      if (assets.size() > max_files || total > max_store_bytes)
        fail("quota");
    }
  }
  void retire() {
    if (!transfer)
      return;
    root();
    const auto path = temporary();
    file.reset();
    if (exists(path)) {
      remove(path);
    }
    const auto published = directory / (transfer->digest + "." + transfer->format);
    if (exists(published)) {
      auto asset = inspect(published, transfer->digest, transfer->format);
      if (asset.size != transfer->size)
        fail("io");
      if (assets.emplace(asset.digest, asset).second)
        total += asset.size;
    }
    transfer.reset();
  }
  void expire() {
    const auto now = clock();
    if (transfer && now >= touched && now - touched >= idle_ms) {
      expired_id = transfer->transfer_id;
      retire();
    }
  }
  Response execute(const Request &r) {
    root();
    expire();
    Response out;
    switch (r.method) {
    case Method::status:
      out.file_count = assets.size();
      out.total_bytes = total;
      out.transfer = transfer;
      return out;
    case Method::list:
      for (const auto &entry : assets)
        out.assets.push_back(entry.second);
      return out;
    case Method::begin: {
      identity(r);
      if (transfer) {
        if (transfer->transfer_id != r.transfer_id)
          fail("busy");
        if (transfer->digest != r.digest || transfer->format != r.format || transfer->size != r.size)
          fail("conflict");
        touched = clock();
        out.transfer = transfer;
        return out;
      }
      const auto found = assets.find(r.digest);
      if (found != assets.end()) {
        if (found->second.format != r.format || found->second.size != r.size)
          fail("conflict");
        out.asset = inspect(fs::u8path(found->second.path), r.digest, r.format);
        sync();
        return out;
      }
      if (assets.size() >= max_files || r.size > max_store_bytes - total)
        fail("quota");
      Transfer next{r.transfer_id, r.digest, r.format, r.size, 0};
      const auto path = directory / (".upload-" + r.transfer_id + ".tmp");
      auto created = open_file(path, true);
      transfer = std::move(next);
      file = std::move(created);
      touched = clock();
      out.transfer = transfer;
      return out;
    }
    case Method::chunk: {
      if (!uuid_valid(r.transfer_id))
        fail("invalid");
      if (!transfer)
        fail(r.transfer_id == expired_id ? "expired" : "not-found");
      if (transfer->transfer_id != r.transfer_id)
        fail("conflict");
      if (!file)
        fail("io");
      const auto bytes = decode_chunk(r.bytes);
      if (r.offset > transfer->received || r.offset > transfer->size ||
          bytes.size() > transfer->size - r.offset)
        fail("conflict");
      if (r.offset < transfer->received) {
        if (bytes.size() > transfer->received - r.offset || file->read(r.offset, bytes.size()) != bytes)
          fail("conflict");
      } else {
        file->write(r.offset, bytes);
        transfer->received += bytes.size();
      }
      touched = clock();
      out.transfer = transfer;
      return out;
    }
    case Method::commit: {
      identity(r);
      if (transfer && (transfer->transfer_id != r.transfer_id || transfer->digest != r.digest ||
                       transfer->format != r.format || transfer->size != r.size))
        fail("conflict");
      const auto found = assets.find(r.digest);
      if (found != assets.end()) {
        if (found->second.format != r.format || found->second.size != r.size)
          fail("conflict");
        out.asset = inspect(fs::u8path(found->second.path), r.digest, r.format);
        sync();
        return out;
      }
      if (!transfer)
        fail(r.transfer_id == expired_id ? "expired" : "not-found");
      if (transfer->digest != r.digest || transfer->format != r.format || transfer->size != r.size ||
          transfer->received != r.size)
        fail("conflict");
      const auto path = temporary();
      const auto published = directory / (r.digest + "." + r.format);
      // A failed publication may already have created the immutable destination. Reconcile it first.
      if (exists(published)) {
        ordinary(published);
        if (exists(path)) {
          ordinary(path);
          if (equivalent(path, published)) {
            file.reset();
            remove(path);
          }
        }
        auto asset = inspect(published, r.digest, r.format);
        if (asset.size != r.size)
          fail("conflict");
        file.reset();
        if (exists(path)) {
          remove(path);
        }
        assets.emplace(r.digest, asset);
        total += r.size;
        transfer.reset();
        sync();
        out.asset = asset;
        return out;
      }
      if (!file)
        file = open_file(path, false, true);
      auto bytes = file->read(0, static_cast<size_t>(r.size) + 1);
      if (bytes.size() != r.size || sha256(bytes) != r.digest || raster_format(bytes) != r.format)
        fail("invalid");
      file->flush();
      file.reset();
      root();
      safe_entry(path);
      publish(path, published);
      Asset asset = inspect(published, r.digest, r.format);
      if (asset.size != r.size)
        fail("io");
      assets.emplace(r.digest, asset);
      total += r.size;
      transfer.reset();
      sync();
      out.asset = asset;
      return out;
    }

    case Method::abort:
      if (!uuid_valid(r.transfer_id))
        fail("invalid");
      if (transfer && transfer->transfer_id != r.transfer_id)
        fail("conflict");
      out.changed = transfer.has_value();
      retire();
      return out;
    case Method::erase: {
      if (!digest_valid(r.digest))
        fail("invalid");
      if (transfer && transfer->digest == r.digest)
        fail("busy");
      const auto found = assets.find(r.digest);
      if (found == assets.end()) {
        sync();
        return out;
      }
      inspect(fs::u8path(found->second.path), r.digest, found->second.format);
      remove(fs::u8path(found->second.path));
      total -= found->second.size;
      assets.erase(found);
      sync();
      out.changed = true;
      return out;
    }
    }
    fail("invalid");
  }
  void run() {
    std::string initialization_error;
    try {
      initialize();
    } catch (const Failure &e) {
      initialization_error = e.what();
    } catch (...) {
      initialization_error = "io";
    }
    while (true) {
      std::unique_ptr<Job> current;
      {
        std::unique_lock<std::mutex> lock(mutex);
        condition.wait_for(lock, std::chrono::milliseconds(250),
                           [this] { return closing || job != nullptr; });
        if (job)
          current = std::move(job);
        else if (closing)
          break;
      }
      if (!current) {
        try {
          if (initialization_error.empty())
            expire();
        } catch (...) {
          initialization_error = "io";
        }
        continue;
      }
      Response response;
      try {
        if (before_work)
          before_work();
        if (!initialization_error.empty())
          throw Failure(initialization_error);
        response = execute(current->request);
      } catch (const Failure &e) {
        response.error = e.what();
      } catch (...) {
        response.error = "io";
      }
      {
        std::lock_guard<std::mutex> lock(mutex);
        busy = false;
      }
      current->result.set_value(std::move(response));
    }
    try {
      retire();
    } catch (...) {
    } // Only this owner's uncommitted temporary file is eligible for cleanup.
  }
  Response call(Request request) {
    std::future<Response> result;
    {
      std::lock_guard<std::mutex> lock(mutex);
      if (closing) {
        Response r;
        r.error = "closing";
        return r;
      }
      if (busy) {
        Response r;
        r.error = "busy";
        return r;
      }
      auto next = std::make_unique<Job>();
      next->request = std::move(request);
      result = next->result.get_future();
      job = std::move(next);
      busy = true;
    }
    condition.notify_one();
    return result.get();
  }
  void close() {
    std::lock_guard<std::mutex> joining(close_mutex);
    {
      std::lock_guard<std::mutex> lock(mutex);
      closing = true;
    }
    condition.notify_one();
    if (worker.joinable())
      worker.join();
  }
};
Store::Store(fs::path directory, Clock clock, std::function<void()> before_work)
    : impl(std::make_unique<Impl>(std::move(directory), std::move(clock), std::move(before_work))) {
}
Store::~Store() = default;
Response Store::call(Request request) {
  return impl->call(std::move(request));
}
void Store::close() {
  impl->close();
}
} // namespace stream3::images
