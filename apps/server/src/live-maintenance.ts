import { setTimeout as delay } from "node:timers/promises";
import { dirname } from "node:path";
import { readDescriptor as readBroadcastDescriptor } from "@stream3/live/broadcast/descriptor";
import { installationLease } from "@stream3/live/installation-lease";
import {
  type LiveStopRequest,
  processExists,
  readDescriptor,
  readInstallation,
} from "@stream3/live/installation";
import { RequestError } from "@stream3/workflows/errors";
import { assertEngineStopped } from "./persistence/production-storage.ts";
import { assertInstallationStopped } from "./persistence/installation-backup.ts";
import { liveServiceRegistered, removeLiveService } from "./live-supervisor.ts";

const systemServices = {
  registered: liveServiceRegistered,
  remove: removeLiveService,
};

type StopOptions = LiveStopRequest & {
  signal: AbortSignal;
  services?: typeof systemServices;
} & (
    | { intent: "maintenance"; offlineRepair?: boolean }
    | { offlineRepair?: never }
  );

/** Only a confirmed idle refusal can be retried by an update. */
export class LiveNotIdleError extends Error {}

async function requestStop(
  owner: NonNullable<Awaited<ReturnType<typeof readDescriptor>>>,
  installation: Awaited<ReturnType<typeof readInstallation>>,
  { intent, signal }: StopOptions,
) {
  if (owner.hostId !== installation.hostId)
    throw new RequestError("Live belongs to another installation", 409);
  const url = `http://127.0.0.1:${owner.port}`;
  const headers = { Authorization: `Bearer ${installation.controlToken}` };
  const health = await fetch(`${url}/internal/health`, {
    headers,
    signal,
    redirect: "error",
  });
  if (!health.ok) throw new RequestError("Cannot authenticate Live", 503);
  const identity = await health.json();
  if (identity.pid !== owner.pid || identity.hostId !== installation.hostId)
    throw new RequestError("Live ownership changed before stop", 409);

  const response = await fetch(`${url}/internal/stop`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ intent } satisfies LiveStopRequest),
    signal,
    redirect: "error",
  });
  const result = await response.json();
  if (response.status === 409 && intent === "maintenance")
    throw new LiveNotIdleError(result.error || "The show is not idle");
  if (!response.ok || result.accepted !== true)
    throw new RequestError(
      typeof result.error === "string"
        ? result.error
        : "Live did not confirm the stop request",
      response.status,
    );
}

/** A confirmed application shutdown may end broadcasts. Local repair authority
 * is only for an offline installation and is never sent to a running owner. */
export async function stopLive(directory: string, options: StopOptions) {
  const { signal, services = systemServices, offlineRepair, intent } = options;
  signal.throwIfAborted();
  const owner = await readDescriptor(directory);
  const installation = await readInstallation(directory).catch(
    async (error) => {
      if (
        (error as NodeJS.ErrnoException).code !== "ENOENT" ||
        owner ||
        offlineRepair ||
        (await services.registered(directory, signal))
      )
        throw error;
      return undefined;
    },
  );

  const running = owner && processExists(owner.pid);
  if (!running && intent === "shutdown") {
    // The executor can outlive Live and continue broadcasting independently.
    const worker = await readBroadcastDescriptor(directory);
    if (worker && processExists(worker.pid))
      throw new RequestError(
        "The broadcast executor is still running. Reconnect Live before shutting down.",
        503,
      );
  }
  if (!running) assertEngineStopped(directory);
  if (!installation) return;

  let completion = signal;
  if (running) {
    await requestStop(owner, installation, options);
    // Once accepted, finish owner exit and service removal even if the caller
    // cancels an update. Never signal a process after a lost acknowledgement.
    completion = AbortSignal.timeout(30000);
    while (processExists(owner.pid))
      await delay(100, undefined, { signal: completion });
  } else if (offlineRepair) {
    // An unusable installation can still have registered supervision. Hold
    // the lease through removal so a restart cannot acquire damaged data.
    using lease = installationLease(directory, "maintenance");
    void lease;
    assertInstallationStopped(dirname(directory), { damagedCurrent: true });
    signal.throwIfAborted();
    await services.remove(directory, signal);
    return;
  } else if (await services.registered(directory, signal)) {
    throw new RequestError(
      "Live is registered but cannot be authenticated. Reconnect before trying again.",
      503,
    );
  }
  completion.throwIfAborted();
  const replacement = await readDescriptor(directory);
  if (replacement && processExists(replacement.pid))
    throw new RequestError(
      "Another Live owner appeared during stop and has been left running",
      409,
    );
  assertEngineStopped(directory);
  await services.remove(directory, completion);
}
