import { systemCredential } from "../system-vault.ts";
export interface PluginWebhookVault {
  read(reference: string): Promise<string | null>;
  write(reference: string, token: string): Promise<void>;
  remove(reference: string): Promise<void>;
}

/** Verification tokens never enter the studio database or its backups. */
export function systemPluginWebhookVault(hostId: string): PluginWebhookVault {
  const entry = (reference: string) =>
    systemCredential("app.stream3.plugins", `${hostId}:${reference}`);
  return {
    async read(reference) {
      return (await entry(reference).getPassword()) ?? null;
    },
    async write(reference, token) {
      await entry(reference).setPassword(token);
    },
    async remove(reference) {
      await entry(reference).deleteCredential();
    },
  };
}
