// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <array>
#include <cstdint>
#include <stdexcept>
#include <string>
#include <string_view>
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <bcrypt.h>
#elif defined(__APPLE__)
#include <CommonCrypto/CommonHMAC.h>
#include <stdlib.h>
#else
#include <openssl/hmac.h>
#include <openssl/rand.h>
#endif

namespace stream3::engine::ipc {
inline std::string hex(const unsigned char *bytes, size_t length) {
  constexpr char digits[] = "0123456789abcdef";
  std::string encoded;
  encoded.reserve(length * 2);
  for (size_t i = 0; i < length; ++i) {
    encoded += digits[bytes[i] >> 4];
    encoded += digits[bytes[i] & 15];
  }
  return encoded;
}

inline bool isHex(std::string_view value, size_t length) {
  return value.size() == length && value.find_first_not_of("0123456789abcdef") == std::string_view::npos;
}

template <size_t N> std::string randomToken() {
  std::array<unsigned char, N> bytes;
#ifdef _WIN32
  if (BCryptGenRandom(nullptr, bytes.data(), N, BCRYPT_USE_SYSTEM_PREFERRED_RNG) < 0)
    throw std::runtime_error("Engine random generator unavailable");
#elif defined(__APPLE__)
  arc4random_buf(bytes.data(), bytes.size());
#else
  if (RAND_bytes(bytes.data(), N) != 1)
    throw std::runtime_error("Engine random generator unavailable");
#endif
  return hex(bytes.data(), bytes.size());
}

// Both sides prove knowledge of the private descriptor. Distinct labels bind
// the proofs to each direction, both nonces, the endpoint and the mask.
inline std::string proof(const std::string &secret, const std::string &message) {
  std::array<unsigned char, 32> digest;
#ifdef _WIN32
  BCRYPT_ALG_HANDLE provider{};
  if (BCryptOpenAlgorithmProvider(&provider, BCRYPT_SHA256_ALGORITHM, nullptr, BCRYPT_ALG_HANDLE_HMAC_FLAG) <
      0)
    throw std::runtime_error("Engine authentication unavailable");
  BCRYPT_HASH_HANDLE hash{};
  auto status = BCryptCreateHash(provider, &hash, nullptr, 0,
                                 reinterpret_cast<PUCHAR>(const_cast<char *>(secret.data())),
                                 static_cast<ULONG>(secret.size()), 0);
  if (status >= 0) {
    status = BCryptHashData(hash, reinterpret_cast<PUCHAR>(const_cast<char *>(message.data())),
                            static_cast<ULONG>(message.size()), 0);
    if (status >= 0)
      status = BCryptFinishHash(hash, digest.data(), static_cast<ULONG>(digest.size()), 0);
    BCryptDestroyHash(hash);
  }
  BCryptCloseAlgorithmProvider(provider, 0);
  if (status < 0)
    throw std::runtime_error("Engine authentication unavailable");
#elif defined(__APPLE__)
  CCHmac(kCCHmacAlgSHA256, secret.data(), secret.size(), message.data(), message.size(), digest.data());
#else
  if (!HMAC(EVP_sha256(), secret.data(), static_cast<int>(secret.size()),
            reinterpret_cast<const unsigned char *>(message.data()), message.size(), digest.data(), nullptr))
    throw std::runtime_error("Engine authentication unavailable");
#endif
  return hex(digest.data(), digest.size());
}

inline bool matches(const std::string &provided, const std::string &expected) {
  if (provided.size() != expected.size())
    return false;
  // Public fixed length. Compare every byte before returning.
  volatile unsigned difference = 0;
  for (size_t i = 0; i < provided.size(); ++i)
    difference = difference | static_cast<unsigned>(provided[i] ^ expected[i]);
  return difference == 0;
}
} // namespace stream3::engine::ipc
