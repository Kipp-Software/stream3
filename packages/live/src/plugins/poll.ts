import { lookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import { get } from "node:https";
import { get as localGet } from "node:http";
import { mockApplicationEndpoint } from "@stream3/providers/testing-transport";
import { BlockList, isIP } from "node:net";

const privateAddresses = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  privateAddresses.addSubnet(address, prefix, "ipv4");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
privateAddresses.addSubnet("2001::", 23, "ipv6");
privateAddresses.addSubnet("2002::", 16, "ipv6");
privateAddresses.addSubnet("2001:db8::", 32, "ipv6");

export function isPublicPluginAddress(address: string) {
  const family = isIP(address);
  return family === 4
    ? !privateAddresses.check(address, "ipv4")
    : family === 6 &&
        globalV6.check(address, "ipv6") &&
        !privateAddresses.check(address, "ipv6");
}

/** Resolve once and pin the approved address to the request, including TLS SNI.
 * No redirects, credentials, cookies, executable code, or unbounded bodies. */
async function readPluginUrl(
  input: string,
  signal: AbortSignal,
  resolveHost: (host: string, signal: AbortSignal) => Promise<LookupAddress[]>,
  requestHttps: typeof get,
  authorization?: string,
  archive = false,
): Promise<Buffer> {
  const url = new URL(input);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.hash
  )
    throw new Error(
      "Plugin sources require a public HTTPS URL without credentials or a fragment.",
    );
  const requestSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(archive ? 30000 : 10000),
  ]);
  requestSignal.throwIfAborted();
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const endpoint = mockApplicationEndpoint(url);
  // The simulator transport accepts only a validated numeric loopback origin.
  // Do not resolve even a public hostname in isolated development.
  const simulated = endpoint.protocol === "http:";
  const addresses = simulated
    ? [{ address: endpoint.hostname, family: 4 }]
    : await resolveHost(host, requestSignal);
  requestSignal.throwIfAborted();
  if (
    !addresses.length ||
    (!simulated &&
      addresses.some(({ address }) => !isPublicPluginAddress(address)))
  )
    throw new Error("Plugin sources cannot access private network addresses.");
  return new Promise((resolve, reject) => {
    const request = (simulated ? localGet : requestHttps)(
      endpoint,
      {
        signal: requestSignal,
        family: addresses[0].family,
        headers: {
          "User-Agent": "stream3",
          ...(authorization === undefined
            ? {}
            : { Authorization: authorization }),
          Accept: archive ? "application/zip" : "application/json, text/plain",
        },
        lookup: (_hostname, _options, callback) =>
          callback(null, addresses[0].address, addresses[0].family),
      },
      (response) => {
        if (response.statusCode !== 200) {
          response.destroy();
          reject(
            new Error(`Plugin poll returned HTTP ${response.statusCode}.`),
          );
          return;
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        response.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > (archive ? 36 * 1024 * 1024 : 256 * 1024)) {
            response.destroy(
              new Error(
                archive
                  ? "App archive exceeds 36 MiB."
                  : "Plugin response exceeds 256 KB.",
              ),
            );
            return;
          }
          chunks.push(chunk);
        });
        response.on("error", reject);
        response.on("end", () => resolve(Buffer.concat(chunks)));
      },
    );
    request.on("error", reject);
  });
}

/** DNS lookup itself is not cancellable. Stop waiting immediately, and always
 * remove the abort listener while still observing late resolver rejections. */
function waitForResolution<A>(pending: Promise<A>, signal: AbortSignal) {
  return new Promise<A>((resolve, reject) => {
    const aborted = () => {
      signal.removeEventListener("abort", aborted);
      reject(signal.reason);
    };
    signal.addEventListener("abort", aborted, { once: true });
    pending.then(
      (value) => {
        signal.removeEventListener("abort", aborted);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", aborted);
        reject(error);
      },
    );
    if (signal.aborted) aborted();
  });
}

/** One owner per host, shared by polling sources. Reject
 * overload immediately: no waiting queue competes with streaming work. */
export function createPluginPollClient(
  options: {
    resolve?: (host: string) => Promise<LookupAddress[]>;
    request?: typeof get;
  } = {},
) {
  let activeReads = 0;
  let activeResolutions = 0;
  const resolve =
    options.resolve ?? ((host: string) => lookup(host, { all: true }));
  const busy = () =>
    new Error("Plugin polls are busy (4 maximum). Try again shortly.");
  const resolveHost = (host: string, signal: AbortSignal) => {
    signal.throwIfAborted();
    if (activeResolutions >= 4) return Promise.reject(busy());
    activeResolutions++;
    // Retain a DNS slot after cancellation until the native lookup finishes.
    // Repeated cancelled reads must not accumulate unlimited native jobs.
    const pending = Promise.resolve()
      .then(() => resolve(host))
      .finally(() => {
        activeResolutions--;
      });
    return waitForResolution(pending, signal);
  };
  const read = async (
    input: string,
    signal: AbortSignal,
    authorization?: string,
    archive = false,
  ) => {
    signal.throwIfAborted();
    if (activeReads >= 4) throw busy();
    activeReads++;
    try {
      return await readPluginUrl(
        input,
        signal,
        resolveHost,
        options.request ?? get,
        authorization,
        archive,
      );
    } finally {
      activeReads--;
    }
  };
  return {
    read: async (input: string, signal: AbortSignal) =>
      (await read(input, signal)).toString("utf8"),
    archive: (input: string, signal: AbortSignal) =>
      read(input, signal, undefined, true),
    readAuthorized: (
      input: string,
      signal: AbortSignal,
      authorization: string,
    ) =>
      read(input, signal, authorization).then((bytes) =>
        bytes.toString("utf8"),
      ),
  };
}
