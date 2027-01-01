import { AsyncEntry } from "@napi-rs/keyring";
import { execFile } from "node:child_process";
import { keyringCode } from "./credential-error.ts";
const lifetime = new AbortController();

async function removeCredential(
  entry: AsyncEntry,
  service: string,
  account: string,
) {
  if (process.platform !== "darwin") {
    await entry.deleteCredential();
    return;
  }
  // Keychain entries created by a different runtime (Node vs Electron, or a
  // previous app release) can reject the addon's deletion. Apple's tool deletes
  // the exact generic-password item without reading its secret or changing ACLs.
  await new Promise<void>((resolve, reject) => {
    execFile(
      "/usr/bin/security",
      ["delete-generic-password", "-s", service, "-a", account],
      {
        timeout: 15000,
        killSignal: "SIGKILL",
        maxBuffer: 16384,
        signal: lifetime.signal,
      },
      (error) => {
        // errSecItemNotFound (-25300) is exit status 44. No other failure means absent.
        if (!error || error.code === 44) resolve();
        else reject(new Error("System credential deletion failed"));
      },
    );
  });
}

// Native credential prompts may block addon teardown. Only this disposable
// process loads the addon; it owns no application database or show resources.
process.once("disconnect", () => {
  lifetime.abort();
  process.kill(process.pid, "SIGKILL");
});
let busy = false;
process.on("message", async (input: unknown) => {
  if (!input || typeof input !== "object") return;
  const value = input as Record<string, unknown>;
  if (
    typeof value.id !== "number" ||
    typeof value.service !== "string" ||
    typeof value.account !== "string" ||
    (value.operation !== "get" &&
      value.operation !== "set" &&
      value.operation !== "delete") ||
    (value.operation === "set" && typeof value.password !== "string")
  )
    return;
  const id = value.id;
  if (busy) {
    process.send?.({ id, error: "Busy" });
    return;
  }
  busy = true;
  try {
    const entry = new AsyncEntry(value.service, value.account, {
      linux: { store: "secret-service" },
    });
    let result: string | null = null;
    if (value.operation === "get") result = (await entry.getPassword()) ?? null;
    else if (value.operation === "set")
      await entry.setPassword(value.password as string);
    else await removeCredential(entry, value.service, value.account);
    process.send?.({ id, result });
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? error.code
        : undefined;
    process.send?.({ id, error: keyringCode(code) });
  } finally {
    busy = false;
  }
});
