import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { systemCredential } from "../system-vault.ts";
import type { AccountProvider, AccountRole } from "@stream3/contracts";
import type { AccountSession } from "@stream3/providers/accounts";

export type AccountCredentialKey =
  | AccountProvider
  | "twitch-bot"
  | "kick-bot"
  | "youtube-bot";
export const credentialProvider = (
  key: AccountCredentialKey,
): AccountProvider =>
  key === "twitch-bot"
    ? "twitch"
    : key === "kick-bot"
      ? "kick"
      : key === "youtube-bot"
        ? "youtube"
        : key;
export const credentialRole = (key: AccountCredentialKey): AccountRole =>
  key === "twitch-bot" || key === "kick-bot" || key === "youtube-bot"
    ? "bot"
    : "broadcaster";

export interface SessionVault {
  read(provider: AccountCredentialKey): Promise<AccountSession | null>;
  write(provider: AccountCredentialKey, session: AccountSession): Promise<void>;
  remove(provider: AccountCredentialKey): Promise<void>;
}
const keyPrefix = "stream3:session-key:v1:";
function sessionKey(raw: string) {
  const key = Buffer.from(raw.slice(keyPrefix.length), "base64");
  if (key.length !== 32)
    throw new Error("Saved account session key is invalid");
  return key;
}

// Lazy loading lets the local editor run when the OS credential service is unavailable.
// There is deliberately no plaintext or in-memory persistence fallback.
export function systemVault(
  hostId: string,
  credential: typeof systemCredential = systemCredential,
  directory: string | null = process.platform === "win32"
    ? join(
        process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"),
        "stream3",
        "account-sessions",
      )
    : null,
): SessionVault {
  const account = (provider: AccountCredentialKey) =>
    `${hostId}:${provider === "twitch-bot" ? "twitch:bot" : provider === "kick-bot" ? "kick:bot" : provider === "youtube-bot" ? "youtube:bot" : provider}`;
  const entry = (provider: AccountCredentialKey) =>
    credential("app.stream3.accounts", account(provider));
  const sessionPath = (provider: AccountCredentialKey) =>
    join(
      directory!,
      createHash("sha256").update(account(provider)).digest("hex"),
    );
  return {
    async read(provider) {
      const raw = await entry(provider).getPassword();
      if (!raw) return null;
      let json = raw;
      if (directory && raw.startsWith(keyPrefix)) {
        const encrypted = await readFile(sessionPath(provider));
        const decipher = createDecipheriv(
          "aes-256-gcm",
          sessionKey(raw),
          encrypted.subarray(0, 12),
        );
        decipher.setAuthTag(encrypted.subarray(12, 28));
        json = Buffer.concat([
          decipher.update(encrypted.subarray(28)),
          decipher.final(),
        ]).toString("utf8");
      }
      const value = JSON.parse(json) as AccountSession;
      if (
        value.provider !== credentialProvider(provider) ||
        typeof value.accessToken !== "string" ||
        typeof value.refreshToken !== "string" ||
        typeof value.accountId !== "string" ||
        !Number.isFinite(value.expiresAt) ||
        !Array.isArray(value.scopes)
      )
        throw new Error("Saved account session is invalid");
      return value;
    },
    async write(provider, session) {
      const json = JSON.stringify(session);
      const target = entry(provider);
      if (!directory) return target.setPassword(json);
      // A Windows credential holds at most 2,560 bytes. Keep a per-account
      // encryption key there and publish authenticated ciphertext by rename.
      // Accounts serializes writes, refreshes and disconnects for each role.
      const previous = await target.getPassword();
      const existingKey = previous?.startsWith(keyPrefix);
      const key = existingKey ? sessionKey(previous!) : randomBytes(32);
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const ciphertext = Buffer.concat([
        cipher.update(json, "utf8"),
        cipher.final(),
      ]);
      const path = sessionPath(provider);
      const temporary = path + ".tmp";
      await mkdir(directory, { recursive: true, mode: 0o700 });
      try {
        await writeFile(
          temporary,
          Buffer.concat([iv, cipher.getAuthTag(), ciphertext]),
          { mode: 0o600, flush: true },
        );
        await rename(temporary, path);
      } finally {
        await rm(temporary, { force: true });
      }
      // Legacy JSON remains readable until the new ciphertext is durable.
      if (!existingKey)
        await target.setPassword(keyPrefix + key.toString("base64"));
    },
    async remove(provider) {
      await entry(provider).deleteCredential();
      if (directory) {
        const path = sessionPath(provider);
        await rm(path, { force: true });
        await rm(path + ".tmp", { force: true });
      }
    },
  };
}
