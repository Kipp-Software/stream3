// SPDX-License-Identifier: GPL-2.0-or-later
#import <AVFoundation/AVFoundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <Security/AuthSession.h>
#include <sys/sysctl.h>
#include "capture-access.hpp"

// A CGWindowID only identifies a window within this login. A backup may
// come from another boot or computer, even when the numeric IDs coincide.
std::string capture_window_owner(uint32_t window) {
  if (!window || !CGPreflightScreenCaptureAccess())
    return {};
  SecuritySessionId session = noSecuritySession;
  char boot[64]{};
  size_t size = sizeof(boot);
  if (SessionGetInfo(callerSecuritySession, &session, nullptr) != errSessionSuccess ||
      session == noSecuritySession || sysctlbyname("kern.bootsessionuuid", boot, &size, nullptr, 0) ||
      !size || size >= sizeof(boot) || !boot[0])
    return {};
  auto windows = CGWindowListCopyWindowInfo(kCGWindowListOptionIncludingWindow, window);
  if (!windows)
    return {};
  int pid = 0;
  if (CFArrayGetCount(windows) == 1) {
    auto info = static_cast<CFDictionaryRef>(CFArrayGetValueAtIndex(windows, 0));
    auto owner = static_cast<CFNumberRef>(CFDictionaryGetValue(info, kCGWindowOwnerPID));
    if (owner)
      CFNumberGetValue(owner, kCFNumberIntType, &pid);
  }
  CFRelease(windows);
  if (pid <= 0)
    return {};
  return std::string(boot) + "/" + std::to_string(session) + "/" + std::to_string(pid);
}

// Query the signed process that actually captures the source. Opening the
// permissions dashboard must never request any of these grants.
const char *capture_access_status(CaptureDevice device, bool request) {
  if (device == CaptureDevice::Screen) {
    if (CGPreflightScreenCaptureAccess())
      return "authorized";
    // Preflight alone cannot distinguish denial from no previous prompt.
    if (!request)
      return "undetermined";
    return CGRequestScreenCaptureAccess() ? "authorized" : "denied";
  }
  AVMediaType type = device == CaptureDevice::Microphone ? AVMediaTypeAudio : AVMediaTypeVideo;
  switch ([AVCaptureDevice authorizationStatusForMediaType:type]) {
  case AVAuthorizationStatusAuthorized:
    return "authorized";
  case AVAuthorizationStatusDenied:
    return "denied";
  case AVAuthorizationStatusRestricted:
    return "restricted";
  case AVAuthorizationStatusNotDetermined:
    if (request)
      [AVCaptureDevice requestAccessForMediaType:type
                               completionHandler:^(BOOL){
                               }];
    return "undetermined";
  }
  return "restricted";
}
