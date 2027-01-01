import { decodeInput, type ApiInput } from "@stream3/contracts";
import { ApiError, type Stream3Client } from "@stream3/client";

export type OwnerControlAttempt = {
  key: string;
  label: string;
  createdAt: number;
  input: ApiInput<"/api/automations/run">;
};
type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
// Admission receipts live for 30 days. Never redispatch an older unresolved request.
const retryWindow = 29 * 86400000;
export function ownerControlAttempts(
  storage: Storage,
  hostId: string,
  installationId: string,
) {
  const storageKey =
    "stream3-owner-control:" + JSON.stringify([hostId, installationId]);
  const load = (): OwnerControlAttempt | null => {
    const raw = storage.getItem(storageKey);
    if (raw === null) return null;
    if (raw.length > 128 * 1024)
      throw new Error(
        "Saved action attempt is invalid; inspect its outcome before clearing local recovery data.",
      );
    const value: unknown = JSON.parse(raw);
    if (
      !value ||
      typeof value !== "object" ||
      !("version" in value) ||
      value.version !== 1 ||
      !("key" in value) ||
      typeof value.key !== "string" ||
      !("label" in value) ||
      typeof value.label !== "string" ||
      !("createdAt" in value) ||
      typeof value.createdAt !== "number" ||
      !Number.isSafeInteger(value.createdAt) ||
      !("input" in value)
    )
      throw new Error(
        "Saved action attempt is invalid; inspect its outcome before clearing local recovery data.",
      );
    return {
      key: value.key,
      label: value.label,
      createdAt: value.createdAt,
      input: decodeInput("/api/automations/run", value.input),
    };
  };
  function current(requestId: string) {
    const pending = load();
    if (pending?.input.requestId !== requestId)
      throw new Error(
        "The saved request changed in another window. Check the current status.",
      );
    return pending;
  }
  async function check(
    client: Pick<Stream3Client, "request">,
    requestId: string,
  ) {
    const { input, createdAt } = current(requestId);
    const receipt = await client.request("/api/automations/run-receipt", {
      id: input.id,
      requestId,
      dryRun: input.dryRun,
    });
    if (receipt.status === "accepted") {
      current(requestId);
      storage.removeItem(storageKey);
      return receipt;
    }
    const age = Date.now() - createdAt;
    return {
      status: "missing" as const,
      retryable: age >= 0 && age < retryWindow,
    };
  }
  return {
    lockKey: storageKey,
    load,
    check,
    forget(requestId: string) {
      current(requestId);
      storage.removeItem(storageKey);
    },
    async execute(
      client: Pick<Stream3Client, "request">,
      candidate: OwnerControlAttempt,
      retry = false,
    ) {
      const pending = retry ? current(candidate.input.requestId) : load();
      if (pending && pending.input.requestId !== candidate.input.requestId)
        throw new Error(
          `Resolve ${pending.label} before starting another action.`,
        );
      // Persist before dispatch. Storage failure prevents an untracked side effect.
      if (!pending)
        storage.setItem(
          storageKey,
          JSON.stringify({ version: 1, ...candidate }),
        );
      const attempt = pending ?? candidate;
      const receipt = await check(client, attempt.input.requestId);
      if (receipt.status === "accepted") return { runId: receipt.runId };
      if (!receipt.retryable)
        throw new Error(
          "This action's receipt may have expired. Inspect its run history before clearing this request.",
        );
      try {
        const result = await client.request(
          "/api/automations/run",
          attempt.input,
        );
        storage.removeItem(storageKey);
        return result;
      } catch (cause) {
        // A first-call admission rejection is definitive. A failed recovery keeps
        // its original identity, including when the deployed revision has changed.
        if (
          !pending &&
          cause instanceof ApiError &&
          cause.code !== "incompatible" &&
          [400, 403, 404, 409, 422].includes(cause.status)
        )
          storage.removeItem(storageKey);
        throw cause;
      }
    },
  };
}
