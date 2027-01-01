// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "ipc-auth.hpp"
#include "engine.hpp"
#include <algorithm>
#include <aclapi.h>
#include <sddl.h>
#include <utility>

namespace stream3::engine::ipc {
struct Handle {
  HANDLE value{INVALID_HANDLE_VALUE};
  explicit Handle(HANDLE handle = INVALID_HANDLE_VALUE) : value(handle) {}
  Handle(const Handle &) = delete;
  Handle &operator=(const Handle &) = delete;
  Handle(Handle &&other) noexcept : value(std::exchange(other.value, INVALID_HANDLE_VALUE)) {}
  Handle &operator=(Handle &&other) noexcept {
    if (*this)
      CloseHandle(value);
    value = std::exchange(other.value, INVALID_HANDLE_VALUE);
    return *this;
  }
  ~Handle() {
    if (*this)
      CloseHandle(value);
  }
  explicit operator bool() const { return value != nullptr && value != INVALID_HANDLE_VALUE; }
};

struct PrivateAccess {
  SECURITY_ATTRIBUTES attrs{sizeof(SECURITY_ATTRIBUTES), nullptr, FALSE};
  PrivateAccess() {
    Handle token;
    DWORD length{};
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token.value))
      throw std::runtime_error("Could not check production engine identity");
    GetTokenInformation(token.value, TokenUser, nullptr, 0, &length);
    std::vector<BYTE> storage(length);
    LPWSTR sid{};
    if (!GetTokenInformation(token.value, TokenUser, storage.data(), length, &length) ||
        !ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER *>(storage.data())->User.Sid, &sid))
      throw std::runtime_error("Could not check production engine identity");
    const auto descriptor = std::wstring(L"D:P(A;OICI;GA;;;") + sid + L")";
    LocalFree(sid);
    if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(descriptor.c_str(), SDDL_REVISION_1,
                                                              &attrs.lpSecurityDescriptor, nullptr))
      throw std::runtime_error("Could not create private engine permissions");
  }
  ~PrivateAccess() { LocalFree(attrs.lpSecurityDescriptor); }
};
inline SECURITY_ATTRIBUTES *permissions() {
  static PrivateAccess access;
  return &access.attrs;
}

inline int processId() {
  return static_cast<int>(GetCurrentProcessId());
}
inline void clearSocket(const std::string &) {
} // Kernel retires the last pipe handle.

inline Handle acquire() {
  const auto flags = GetFileAttributesW(root().c_str());
  BOOL present{}, defaulted{};
  PACL acl{};
  if (flags == INVALID_FILE_ATTRIBUTES || !(flags & FILE_ATTRIBUTE_DIRECTORY) ||
      (flags & FILE_ATTRIBUTE_REPARSE_POINT) ||
      !GetSecurityDescriptorDacl(permissions()->lpSecurityDescriptor, &present, &acl, &defaulted) ||
      !present || !acl ||
      SetNamedSecurityInfoW(const_cast<wchar_t *>(root().c_str()), SE_FILE_OBJECT,
                            DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION, nullptr, nullptr,
                            acl, nullptr) != ERROR_SUCCESS)
    throw std::runtime_error("Engine requires a private profile directory");
  // No sharing. The kernel releases ownership on process death.
  Handle guard(CreateFileW((root() / "engine.guard").c_str(), GENERIC_READ | GENERIC_WRITE, 0, permissions(),
                           OPEN_ALWAYS, FILE_FLAG_OPEN_REPARSE_POINT, nullptr));
  BY_HANDLE_FILE_INFORMATION info{};
  if (!guard || !GetFileInformationByHandle(guard.value, &info) || info.nNumberOfLinks != 1 ||
      (info.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY)))
    throw std::runtime_error("Production engine profile is already in use or inaccessible");
  return guard;
}

inline void publish(const char *name, const std::string &value) {
  const auto temp = root() / ".engine-publish";
  DeleteFileW(temp.c_str());
  {
    Handle file(CreateFileW(temp.c_str(), GENERIC_WRITE, 0, permissions(), CREATE_NEW, FILE_ATTRIBUTE_NORMAL,
                            nullptr));
    DWORD written{};
    if (!file || !WriteFile(file.value, value.data(), static_cast<DWORD>(value.size()), &written, nullptr) ||
        written != value.size())
      throw std::runtime_error("Could not write production engine ownership");
  }
  if (!MoveFileExW(temp.c_str(), (root() / name).c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH))
    throw std::runtime_error("Could not publish production engine ownership");
}

inline Handle makePipe(const std::string &id, bool first) {
  if (!isHex(id, 32))
    throw std::runtime_error("Invalid engine pipe identity");
  const auto path = std::wstring(L"\\\\.\\pipe\\stream3-engine-") + std::wstring(id.begin(), id.end());
  // Byte mode supports partial writes under PIPE_NOWAIT. No blocking flush,
  // overlapped buffer lifetimes, inheritable handles or remote clients.
  Handle pipe(CreateNamedPipeW(path.c_str(), PIPE_ACCESS_DUPLEX | (first ? FILE_FLAG_FIRST_PIPE_INSTANCE : 0),
                               PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_NOWAIT | PIPE_REJECT_REMOTE_CLIENTS,
                               18, 65536, 65536, 0, permissions()));
  if (!pipe)
    throw std::runtime_error("Could not create private engine pipe");
  ConnectNamedPipe(pipe.value, nullptr);
  return pipe;
}
inline Handle listenLocal(const std::string &id) {
  return makePipe(id, true);
}

inline Handle acceptLocal(Handle &listener, const std::string &id) {
  if (ConnectNamedPipe(listener.value, nullptr))
    return Handle();
  const auto error = GetLastError();
  if (error == ERROR_PIPE_LISTENING)
    return Handle();
  auto next = makePipe(id, false);
  auto previous = std::exchange(listener, std::move(next));
  return error == ERROR_PIPE_CONNECTED ? std::move(previous) : Handle();
}

inline int receive(Handle &peer, char *data, size_t size) {
  DWORD received{};
  if (ReadFile(peer.value, data, static_cast<DWORD>(size), &received, nullptr))
    return static_cast<int>(received);
  return GetLastError() == ERROR_NO_DATA ? 0 : -1;
}
inline int sendSome(Handle &peer, const char *data, size_t size) {
  // Some nonblocking pipes make no progress when a write is larger than
  // the entire buffer. Peer::flush retains the offset across short writes.
  size = std::min<size_t>(size, 16 * 1024);
  DWORD sent{};
  if (WriteFile(peer.value, data, static_cast<DWORD>(size), &sent, nullptr))
    return static_cast<int>(sent);
  return -1;
}
} // namespace stream3::engine::ipc
