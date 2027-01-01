import { systemCredential } from "../system-vault.ts";

export interface ObsRequestSecrets {
  read(name: string): Promise<string | null>;
  write(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
}
/** Named input values stay in the native credential store, outside drafts/traces/exports. */
export function systemObsRequestSecrets(hostId: string): ObsRequestSecrets {
  const entry = (name: string) =>
    systemCredential("app.stream3.obs.requests", `${hostId}:${name}`);
  return {
    read: (name) => entry(name).getPassword(),
    write: (name, value) => entry(name).setPassword(value),
    remove: (name) => entry(name).deleteCredential(),
  };
}
