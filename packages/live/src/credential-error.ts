import { credentialGuidance as guidance } from "@stream3/contracts/credential-guidance";

// Only these keyring codes may cross the worker boundary. Messages and causes
// from the native store can contain credential material.
type KeyringCode = keyof typeof guidance;

export function keyringCode(code: unknown): KeyringCode {
  return typeof code === "string" && Object.hasOwn(guidance, code)
    ? (code as KeyringCode)
    : "GenericFailure";
}

export class CredentialError extends Error {
  constructor(readonly code: KeyringCode) {
    super(guidance[code]);
  }
}

export function credentialMessage(
  error: unknown,
  context: string,
  fallback: string,
): string {
  const hint =
    error instanceof CredentialError && error.code !== "GenericFailure"
      ? guidance[error.code]
      : fallback;
  return `${context} ${hint}`;
}
