/** Shared supervisor/guest budgets; no runtime or schema dependencies. */
export const scriptLimits = {
  source: 64000,
  artifact: 128000,
  calls: 32,
  wallMs: 10000,
  memoryBytes: 32 * 1024 * 1024,
  stackBytes: 512 * 1024,
  wasmInitialPages: 256,
  wasmMaximumPages: 1024,
  processes: 4,
  messageBytes: 262144,
  resultBytes: 65536,
  errorCharacters: 2000,
} as const;
