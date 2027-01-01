import { systemCredential } from "../system-vault.ts";
export interface ObsPasswordVault {
  remove?(): Promise<void>;
  read(address: string): Promise<string | null>;
  write(address: string, password: string): Promise<void>;
}

// Keep the password out of SQLite, renderer snapshots, and overlay exports.
export function systemObsVault(
  hostId: string,
  connectionId: string,
): ObsPasswordVault {
  const entry = () =>
    systemCredential("app.stream3.obs", `${hostId}:${connectionId}`);
  return {
    remove: () => entry().deleteCredential(),
    async read(address) {
      const raw = await entry().getPassword();
      if (!raw) return null;
      const saved = JSON.parse(raw);
      if (
        typeof saved.address !== "string" ||
        typeof saved.password !== "string"
      )
        throw new Error("Saved OBS settings are invalid");
      return saved.address === address ? saved.password : null;
    },
    async write(address, password) {
      await entry().setPassword(JSON.stringify({ address, password }));
    },
  };
}
