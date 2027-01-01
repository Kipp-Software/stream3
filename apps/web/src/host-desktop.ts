import type { Stream3Client } from "@stream3/client";
import { isLoopback } from "@stream3/contracts";

// Permissions and recording paths belong to the computer running the engine.
export function hostDesktop(client: Stream3Client | null) {
  return typeof window !== "undefined" &&
    window.stream3 &&
    client &&
    isLoopback(new URL(client.session.url))
    ? window.stream3
    : undefined;
}
