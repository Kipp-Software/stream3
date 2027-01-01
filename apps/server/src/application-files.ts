import type * as NativeFileSystem from "node:fs";
import nodeFileSystem from "node:fs/promises";
import { createRequire } from "node:module";

// Capacity checks and release copies must see the same physical files.
// Electron's default fs expands ASAR archives into virtual directories.
// Avoid changing process.noAsar for concurrent work.
export const applicationFiles = process.versions.electron
  ? (createRequire(process.execPath)("original-fs") as typeof NativeFileSystem)
      .promises
  : nodeFileSystem;
