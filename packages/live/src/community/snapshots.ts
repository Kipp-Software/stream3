import type {
  CommunityRequest,
  CommunityRequestInput,
  CommunityRequestOutput,
} from "@stream3/contracts";
import { OperationError } from "@stream3/workflows/errors";
import type { communityRequestTransport } from "./requests.ts";

type Reader = {
  resolve: (result: CommunityRequestOutput) => void;
  reject: (error: unknown) => void;
};
type Flight = {
  readers: Set<Reader>;
  abort: AbortController;
};

/** One Live settings owner. Only already-authorized leases may join. No result cache. */
export function sharedSnapshotRequests(
  send: ReturnType<typeof communityRequestTransport>,
) {
  const flights = new Map<string, Flight>();
  return (
    rule: CommunityRequest,
    input: CommunityRequestInput,
    secret: string | undefined,
    reference: string | undefined,
    signal: AbortSignal,
  ) => {
    if (!rule.snapshot) return send(rule, input, secret, signal);
    if (
      rule.method !== "GET" ||
      rule.setup ||
      rule.returnHttpErrors ||
      input.body !== undefined ||
      !!rule.secret !== !!secret ||
      !!rule.secret !== !!reference
    )
      throw new OperationError("failure", "Invalid snapshot read");
    signal.throwIfAborted();
    // Matching includes the resolved origin, allowed parameters and complete
    // projection. Vault references are scoped and replaced on credential edits.
    const key = JSON.stringify([
      { ...rule, id: undefined },
      reference ? [input.appId, reference] : null,
      Object.entries(input.parameters).sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      ),
    ]);
    const existing = flights.get(key);
    const flight: Flight = existing ?? {
      readers: new Set(),
      abort: new AbortController(),
    };
    return new Promise<CommunityRequestOutput>((resolve, reject) => {
      function cancel() {
        reader.reject(new OperationError("failure", "Snapshot read cancelled"));
        if (!flight.readers.size) {
          if (flights.get(key) === flight) flights.delete(key);
          flight.abort.abort();
        }
      }
      function detach() {
        signal.removeEventListener("abort", cancel);
        flight.readers.delete(reader);
      }
      const reader: Reader = {
        resolve(result) {
          detach();
          resolve(structuredClone(result));
        },
        reject(error) {
          detach();
          reject(error);
        },
      };
      flight.readers.add(reader);
      signal.addEventListener("abort", cancel, { once: true });
      if (existing) return;
      flights.set(key, flight);
      function complete(deliver: (reader: Reader) => void) {
        if (flights.get(key) === flight) flights.delete(key);
        for (const item of flight.readers) deliver(item);
      }
      void Promise.resolve()
        .then(() => {
          flight.abort.signal.throwIfAborted();
          return send(rule, input, secret, flight.abort.signal);
        })
        .then(
          (result) => complete((item) => item.resolve(result)),
          (error) => complete((item) => item.reject(error)),
        );
    });
  };
}
