import { fork, type ChildProcess } from "node:child_process";
import { CredentialError, keyringCode } from "./credential-error.ts";
// Bound credential admission and preserve ordering across callers. The native
// operation runs outside the application process so prompts cannot block exit.
let pending = 0;
let tail: Promise<unknown> = Promise.resolve();
export function credentialAccess<A>(work: () => Promise<A>): Promise<A> {
  if (pending >= 64)
    return Promise.reject(
      new Error("Credential service is busy; retry after resolving its prompt"),
    );
  pending++;
  const result = tail.then(work);
  tail = result
    .then(
      () => undefined,
      () => undefined,
    )
    .finally(() => {
      pending--;
    });
  return result;
}

type CredentialRequest = {
  service: string;
  account: string;
} & ({ operation: "get" | "delete" } | { operation: "set"; password: string });

/** One isolated native process per application process. No automatic retry of
 * writes after lost acknowledgement; the caller receives an uncertain failure. */
export function credentialProcess(
  entry = new URL(
    import.meta.url.endsWith(".ts")
      ? "./credential-worker.ts"
      : "./credential-worker.mjs",
    import.meta.url,
  ),
) {
  let child: ChildProcess | undefined;
  let stopped = false;
  let sequence = 0;
  let active:
    | {
        id: number;
        resolve: (value: string | null) => void;
        reject: (error: Error) => void;
      }
    | undefined;
  const fail = () => {
    active?.reject(
      new Error("Credential worker stopped; operation outcome is unknown"),
    );
    active = undefined;
  };
  const exit = () => {
    child?.kill("SIGKILL");
  };
  process.once("exit", exit);
  const close = () => {
    stopped = true;
    fail();
    exit();
    child = undefined;
    process.removeListener("exit", exit);
  };
  const request = (input: CredentialRequest) =>
    credentialAccess(() => {
      if (stopped)
        return Promise.reject(new Error("Credential service is closed"));
      if (!child) {
        const worker = fork(entry, [], {
          execArgv: entry.pathname.endsWith(".ts")
            ? ["--import", import.meta.resolve("tsx")]
            : [],
          stdio: ["ignore", "ignore", "ignore", "ipc"],
          env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        });
        child = worker;
        worker.unref();
        worker.channel?.unref();
        worker.on("message", (value: unknown) => {
          if (!value || typeof value !== "object") return;
          const message = value as Record<string, unknown>;
          if (!active || message.id !== active.id) return;
          const current = active;
          active = undefined;
          worker.channel?.unref();
          if ("error" in message)
            current.reject(
              message.error === "Busy"
                ? new Error("Credential worker is busy")
                : new CredentialError(keyringCode(message.error)),
            );
          else if (
            message.result === null ||
            typeof message.result === "string"
          )
            current.resolve(message.result);
          else current.reject(new Error("Invalid credential worker response"));
        });
        const lost = () => {
          if (child !== worker) return;
          child = undefined;
          fail();
        };
        worker.once("error", lost);
        worker.once("exit", lost);
      }
      return new Promise<string | null>((resolve, reject) => {
        const id = ++sequence;
        active = { id, resolve, reject };
        child!.channel?.ref();
        child!.send({ ...input, id }, (error) => {
          if (error && active?.id === id) fail();
        });
      });
    });
  return { request, close, [Symbol.dispose]: close };
}
let native: ReturnType<typeof credentialProcess> | undefined;
let closed = false;
export function closeSystemVault() {
  closed = true;
  native?.close();
  native = undefined;
}
export function systemCredential(service: string, account: string) {
  const request = (operation: CredentialRequest) => {
    if (closed)
      return Promise.reject(new Error("Credential service is closed"));
    native ??= credentialProcess();
    return native.request(operation);
  };
  return {
    getPassword: () => request({ service, account, operation: "get" }),
    setPassword: (password: string) =>
      request({ service, account, operation: "set", password }).then(
        () => undefined,
      ),
    deleteCredential: () =>
      request({ service, account, operation: "delete" }).then(() => undefined),
  };
}
