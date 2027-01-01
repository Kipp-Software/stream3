// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "engine.hpp"
#include "ipc-auth.hpp"
#include <cerrno>
#include <cstring>
#include <fcntl.h>
#include <signal.h>
#include <sys/file.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>
#include <utility>

namespace stream3::engine::ipc {
struct Handle {
  int fd{-1};
  explicit Handle(int value = -1) : fd(value) {}
  Handle(const Handle &) = delete;
  Handle &operator=(const Handle &) = delete;
  Handle(Handle &&other) noexcept : fd(std::exchange(other.fd, -1)) {}
  Handle &operator=(Handle &&other) noexcept {
    if (fd >= 0)
      ::close(fd);
    fd = std::exchange(other.fd, -1);
    return *this;
  }
  ~Handle() {
    if (fd >= 0)
      ::close(fd);
  }
  explicit operator bool() const { return fd >= 0; }
};

inline int processId() {
  return static_cast<int>(getpid());
}

inline std::string socketDirectory(const std::string &id) {
  // sun_path is shorter than many valid application support paths.
  if (!isHex(id, 32))
    throw std::runtime_error("Invalid engine socket identity");
  return "/tmp/stream3-engine-" + id;
}

inline void clearSocket(const std::string &id) {
  if (!isHex(id, 32))
    return;
  const auto path = socketDirectory(id);
  Handle dir(open(path.c_str(), O_RDONLY | O_NOFOLLOW | O_DIRECTORY | O_CLOEXEC));
  struct stat info{};
  if (!dir || fstat(dir.fd, &info) || info.st_uid != geteuid() || (info.st_mode & 077))
    return;
  if (!fstatat(dir.fd, "control.sock", &info, AT_SYMLINK_NOFOLLOW) && S_ISSOCK(info.st_mode) &&
      info.st_uid == geteuid())
    unlinkat(dir.fd, "control.sock", 0);
  rmdir(path.c_str());
}

inline Handle acquire() {
  struct stat info{};
  if (lstat(root().c_str(), &info) || !S_ISDIR(info.st_mode) || info.st_uid != geteuid() ||
      chmod(root().c_str(), 0700))
    throw std::runtime_error("Engine requires a private profile directory");
  // Never unlink the guard: competing owners must always lock the same inode.
  Handle guard(
      open((root() / "engine.guard").c_str(), O_CREAT | O_RDWR | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK, 0600));
  if (!guard || fstat(guard.fd, &info) || !S_ISREG(info.st_mode) || info.st_uid != geteuid() ||
      info.st_nlink != 1 || (info.st_mode & 077) || flock(guard.fd, LOCK_EX | LOCK_NB))
    throw std::runtime_error("Production engine profile is already in use or inaccessible");

  // Clean up only the previous, dead owner of this locked profile.
  Handle file(open((root() / "engine.lock").c_str(), O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK));
  if (file && !fstat(file.fd, &info) && S_ISREG(info.st_mode) && info.st_uid == geteuid() &&
      info.st_size > 0 && info.st_size < 64) {
    char text[64]{};
    const auto n = read(file.fd, text, sizeof(text) - 1);
    if (n > 0) {
      char *end = nullptr;
      const long previous = strtol(text, &end, 10);
      if (end && *end == '\n' && previous >= 2 && previous <= INT32_MAX &&
          kill(static_cast<pid_t>(previous), 0) == -1 && errno == ESRCH)
        clearSocket(end + 1);
    }
  }
  return guard;
}

inline void publish(const char *name, const std::string &value) {
  const auto temp = root() / ".engine-publish";
  unlink(temp.c_str());
  Handle file(open(temp.c_str(), O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0600));
  if (!file || write(file.fd, value.data(), value.size()) != static_cast<ssize_t>(value.size()) ||
      rename(temp.c_str(), (root() / name).c_str())) {
    unlink(temp.c_str());
    throw std::runtime_error("Could not publish production engine ownership");
  }
}

inline bool makeNonblocking(int fd) {
  if (fcntl(fd, F_SETFD, FD_CLOEXEC) || fcntl(fd, F_SETFL, O_NONBLOCK))
    return false;
#ifdef __APPLE__
  const int enabled = 1;
  if (setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &enabled, sizeof(enabled)))
    return false;
#endif
  return true;
}

inline Handle listenLocal(const std::string &id) {
  const auto path = socketDirectory(id);
  if (mkdir(path.c_str(), 0700))
    throw std::runtime_error("Could not create private engine socket directory");
  try {
    const auto socketPath = path + "/control.sock";
    sockaddr_un address{};
    if (socketPath.size() >= sizeof(address.sun_path))
      throw std::runtime_error("Invalid engine socket path");
    address.sun_family = AF_UNIX;
    std::memcpy(address.sun_path, socketPath.c_str(), socketPath.size() + 1);
    Handle listener(socket(AF_UNIX, SOCK_STREAM, 0));
    if (!listener)
      throw std::runtime_error("Could not create private engine socket");
    if (!makeNonblocking(listener.fd))
      throw std::runtime_error("Could not configure engine socket");
    if (bind(listener.fd, reinterpret_cast<const sockaddr *>(&address), sizeof(address)) ||
        chmod(socketPath.c_str(), 0600) || listen(listener.fd, 16))
      throw std::runtime_error("Could not open private engine socket");
    return listener;
  } catch (...) {
    clearSocket(id);
    throw;
  }
}

inline Handle acceptLocal(Handle &listener, const std::string &) {
  Handle peer(accept(listener.fd, nullptr, nullptr));
  if (!peer)
    return Handle();
#ifdef __APPLE__
  uid_t uid;
  gid_t gid;
  if (getpeereid(peer.fd, &uid, &gid) || uid != geteuid())
    return Handle();
#else
  ucred creds{};
  socklen_t size = sizeof(creds);
  if (getsockopt(peer.fd, SOL_SOCKET, SO_PEERCRED, &creds, &size) || creds.uid != geteuid())
    return Handle();
#endif
  // A client can disconnect between accept and SO_NOSIGPIPE on macOS.
  // Discard that peer without taking down the listener and active outputs.
  if (!makeNonblocking(peer.fd))
    return Handle();
  return peer;
}

// A positive byte count is progress. Zero means try next tick. Negative is terminal.
inline int count(ssize_t result) {
  if (result > 0)
    return static_cast<int>(result);
  return result < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR) ? 0 : -1;
}
inline int receive(Handle &peer, char *data, size_t size) {
  return count(recv(peer.fd, data, size, 0));
}
inline int sendSome(Handle &peer, const char *data, size_t size) {
#ifdef __APPLE__
  return count(send(peer.fd, data, size, 0));
#else
  return count(send(peer.fd, data, size, MSG_NOSIGNAL));
#endif
}
} // namespace stream3::engine::ipc
