import { processExists } from "../broadcast/descriptor.ts";

// The native owner publishes this marker only while holding the OS lock on
// engine.guard. A live PID is only a hint. Crashes can leave the marker behind
// and the OS can reuse the PID. Never signal a process based on this file.
export function engineLockOwner(lock: string) {
  const first = lock.split("\n", 1)[0].trim();
  if (!/^[1-9]\d{0,9}$/.test(first)) return 0; // Lock being initialized.
  const pid = Number(first);
  if (pid < 2 || pid > 2147483647) return 0;
  return processExists(pid) ? pid : undefined;
}
