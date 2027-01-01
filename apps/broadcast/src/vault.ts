import { systemCredential } from "@stream3/live/system-vault";
export interface BroadcastVault {
  read(id: string): Promise<string | null>;
  write(id: string, value: string): Promise<void>;
  remove(id: string): Promise<void>;
}
/** Stream keys and temporary engine recovery settings never enter Studio data. */
export function systemBroadcastVault(hostId: string): BroadcastVault {
  const entry = (id: string) =>
    systemCredential("app.stream3.broadcast", `${hostId}:${id}`);
  return {
    read: async (id) => (await entry(id).getPassword()) ?? null,
    write: async (id, value) => {
      await entry(id).setPassword(value);
    },
    remove: async (id) => {
      await entry(id).deleteCredential();
    },
  };
}
