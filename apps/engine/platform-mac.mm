// SPDX-License-Identifier: GPL-2.0-or-later
#include "platform.hpp"
#include <obs.h>
#include <util/platform.h>
#import <AppKit/AppKit.h>

// CEF expects the embedding application to track nested sendEvent: calls.
@interface Stream3Application : NSApplication
@property(nonatomic, assign) BOOL handlingSendEvent;
@end
@implementation Stream3Application
- (BOOL)isHandlingSendEvent {
  return self.handlingSendEvent;
}
- (void)sendEvent:(NSEvent *)event {
  BOOL previous = self.handlingSendEvent;
  self.handlingSendEvent = YES;
  @try {
    [super sendEvent:event];
  } @finally {
    self.handlingSendEvent = previous;
  }
}
@end

namespace stream3::engine {
static void (*pumpBrowser)();
void openPlatform() {
  [Stream3Application sharedApplication];
  [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
  [NSApp finishLaunching];
}
void modulesReady() {
  if (auto *module = obs_get_module("obs-browser"))
    pumpBrowser = reinterpret_cast<void (*)()>(os_dlsym(obs_get_module_lib(module), "stream3_browser_pump"));
}
void pumpPlatform(void (*tick)()) {
  @autoreleasepool {
    for (int i = 0; i < 32; ++i) {
      NSEvent *event = [NSApp nextEventMatchingMask:NSEventMaskAny
                                          untilDate:[NSDate distantPast]
                                             inMode:NSDefaultRunLoopMode
                                            dequeue:YES];
      if (!event)
        break;
      [NSApp sendEvent:event];
    }
    if (pumpBrowser)
      pumpBrowser();
    tick();
  }
}
void closePlatform() {
  pumpBrowser = nullptr;
}
} // namespace stream3::engine
int main(int argc, const char **argv) {
  @autoreleasepool {
    return stream3::engine::run(argc, argv);
  }
}
