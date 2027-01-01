import * as Schema from "effect/Schema";
import { addAbortSignal } from "node:stream";
import { connect, type TLSSocket } from "node:tls";
import { request, type IncomingMessage } from "node:http";
import {
  privateBridgeAddress,
  type HueCertificate,
  type HueCommand,
  type HueResource,
  type HueSwitch,
  HueResourceSchema,
  HueSwitchSchema,
  readHueCommand,
  resourceSnapshot,
  type CommunityRequestInput,
  type CommunityRequestOutput,
  type HueApproval,
} from "@stream3/contracts";
import { OperationError, RequestError } from "@stream3/workflows/errors";

const credential = /^[A-Za-z0-9_-]{8,128}$/;
type Dial = (address: string) => TLSSocket;
const dial: Dial = (host) =>
  connect({
    host,
    port: 443,
    minVersion: "TLSv1.2",
    // Private bridges use device certificates. No HTTP bytes are sent before
    // the full leaf certificate matches the owner's approved SHA-256 digest.
    rejectUnauthorized: false,
  });
async function open(dial: Dial, address: string, signal: AbortSignal) {
  if (!privateBridgeAddress(address))
    throw new Error("Choose a private IPv4 address.");
  signal.throwIfAborted();
  const socket = addAbortSignal(signal, dial(address));
  // Bound the TLS handshake and response headers even for long-lived switch streams.
  socket.setTimeout(6000, () =>
    socket.destroy(new Error("Hue connection timed out.")),
  );
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("error", reject);
      socket.once("close", () => reject(new Error("Disconnected")));
      socket.once("secureConnect", resolve);
    });
    const cert = socket.getPeerX509Certificate();
    if (
      !cert ||
      !(
        cert.validFromDate.getTime() <= Date.now() &&
        cert.validToDate.getTime() >= Date.now()
      )
    )
      throw new Error("Check bridge time and certificate.");
    const fingerprint = cert.fingerprint256.replaceAll(":", "");
    return {
      socket,
      certificate: {
        address,
        fingerprint,
        identity: cert.subject.replace(/[\r\n]/g, " ").slice(0, 120),
      },
    };
  } catch (error) {
    socket.destroy();
    throw error;
  }
}
type Apply = Extract<HueCommand, { type: "set" }>;
export function hueTarget(binding: HueApproval, input: CommunityRequestInput) {
  const command = readHueCommand(input);
  if (!binding.approved) throw Error("Approve a Hue bridge");
  if (command.type === "resources") return command;
  const light = binding.resources.find(
    (row) => row.kind === "light" && row.id === command.light,
  );
  if (
    light?.kind !== "light" ||
    (command.on &&
      ((command.hue !== undefined && !light.color) ||
        (command.bri !== undefined && !light.dimming)))
  )
    throw Error("Choose an approved Hue lamp with those capabilities.");
  return command;
}

// Hue v2 uses CIE xy for chromaticity. Brightness is controlled separately.
function xy(hue: number, saturation: number) {
  const h = (6 * hue) / 65535;
  function linear(channel: number) {
    const k = (h + channel) % 6;
    const v = 1 - (saturation / 254) * Math.max(0, Math.min(k, 4 - k, 1));
    return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92;
  }
  const r = linear(5),
    g = linear(3),
    b = linear(1);
  const x = r * 0.664511 + g * 0.154324 + b * 0.162028;
  const y = r * 0.283881 + g * 0.668433 + b * 0.047685;
  const z = r * 0.000088 + g * 0.07231 + b * 0.986039;
  return { x: x / (x + y + z), y: y / (x + y + z) };
}
function lampUpdate(command: Apply) {
  return {
    on: { on: command.on },
    ...(command.on && command.bri !== undefined
      ? { dimming: { brightness: (command.bri * 100) / 254 } }
      : {}),
    ...(command.on && command.hue !== undefined && command.sat !== undefined
      ? { color: { xy: xy(command.hue, command.sat) } }
      : {}),
  };
}
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function resources(raw: unknown) {
  const response = record(raw);
  if (
    !Array.isArray(response.errors) ||
    response.errors.length ||
    !Array.isArray(response.data) ||
    response.data.length > 8192
  )
    throw Error("Invalid Hue response");
  return response.data.map(record);
}
export function hueInventory(raw: unknown) {
  const rows = resources(raw);
  const parents = new Map<unknown, string>();
  for (const row of rows) {
    const name = record(row.metadata).name;
    if (row.type === "device" && typeof name === "string")
      parents.set(row.id, name);
  }
  const items: HueResource[] = [];
  for (const row of rows) {
    if (row.type !== "light" && row.type !== "button") continue;
    const metadata = record(row.metadata);
    const name =
      typeof metadata.name === "string" && metadata.name.trim()
        ? metadata.name
        : parents.get(record(row.owner).rid);
    const base = {
      id: row.id,
      name: (name?.trim() || String(row.type)).slice(0, 80),
    };
    const device =
      row.type === "light"
        ? { ...base, kind: "light", color: !!row.color, dimming: !!row.dimming }
        : { ...base, kind: "switch", button: metadata.control_id };
    if (!Schema.is(HueResourceSchema)(device)) throw Error("Invalid resource");
    items.push(device);
  }
  if (items.length > 2000) throw Error("Too many resources");
  return resourceSnapshot(
    items.sort(
      (a, b) =>
        a.kind.localeCompare(b.kind) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    ),
  );
}
type Event = { id: string; fields: HueSwitch };
export function hueSwitchUpdates(raw: unknown) {
  if (!Array.isArray(raw)) throw Error("Invalid Hue events");
  const updates: Event[] = [];
  for (const batch of raw.map(record)) {
    if (
      batch.type !== "update" ||
      typeof batch.id !== "string" ||
      !batch.id ||
      batch.id.length > 64 ||
      !Array.isArray(batch.data)
    )
      continue;
    for (const [i, row] of batch.data.map(record).entries()) {
      if (row.type !== "button") continue;
      const button = record(row.button);
      const fields = {
        switchId: row.id,
        action: record(button.button_report).event ?? button.last_event,
      };
      if (Schema.is(HueSwitchSchema)(fields))
        updates.push({ id: "hue:" + batch.id + ":" + i, fields });
    }
  }
  return updates;
}
async function readJson(stream: AsyncIterable<Uint8Array>, max: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.byteLength;
    if (size > max) throw Error("Too much data");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}
export function hueBridge(
  connect: Dial = dial,
  discover: typeof fetch = fetch,
) {
  async function pinned<T>(
    bridge: HueCertificate,
    signal: AbortSignal,
    method: "GET" | "PUT" | "POST",
    path: string,
    token: string | undefined,
    body: unknown,
    handle: (response: IncomingMessage) => Promise<T>,
    sending?: () => void,
  ) {
    if (token !== undefined && !credential.test(token))
      throw Error("Invalid key");
    const { socket, certificate } = await open(connect, bridge.address, signal);
    try {
      if (certificate.fingerprint !== bridge.fingerprint)
        throw Error("Check certificate");
      signal.throwIfAborted();
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const events = path === "/eventstream/clip/v2";
      const res = await new Promise<IncomingMessage>((resolve, reject) => {
        const req = request(
          {
            method,
            host: bridge.address,
            port: 443,
            path,
            signal,
            createConnection: () => socket,
            headers: {
              ...(token ? { "hue-application-key": token } : {}),
              ...(payload
                ? {
                    "Content-Type": "application/json",
                    "Content-Length": Buffer.byteLength(payload),
                  }
                : {}),
              Accept: events ? "text/event-stream" : "application/json",
              Connection: events ? "keep-alive" : "close",
            },
          },
          resolve,
        );
        req.once("error", reject);
        sending?.();
        req.end(payload);
      });
      if (res.statusCode !== 200) {
        res.destroy();
        throw Error("Unexpected response");
      }
      return await handle(res);
    } finally {
      socket.destroy();
    }
  }
  const scoped = (signal: AbortSignal) =>
    AbortSignal.any([signal, AbortSignal.timeout(6000)]);
  return {
    async discover(signal: AbortSignal) {
      try {
        const response = await discover("https://discovery.meethue.com/", {
          signal: scoped(signal),
          redirect: "error",
        });
        if (!response.ok || !response.body) throw Error();
        const data = await readJson(response.body, 32768);
        if (!Array.isArray(data)) throw Error();
        const addresses = new Set<string>();
        for (const item of data) {
          const ip = record(item).internalipaddress;
          if (typeof ip === "string" && privateBridgeAddress(ip))
            addresses.add(ip);
        }
        return { addresses: [...addresses].slice(0, 32) };
      } catch {
        throw new RequestError(
          "Bridge lookup failed. Enter a private IPv4 address.",
          422,
        );
      }
    },
    async inspect(address: string, signal: AbortSignal) {
      try {
        const { socket, certificate } = await open(
          connect,
          address,
          scoped(signal),
        );
        socket.destroy();
        return certificate;
      } catch {
        throw new RequestError(
          "Could not read a valid Hue certificate. Check the address, network and bridge clock.",
          422,
        );
      }
    },
    async pair(bridge: HueCertificate, signal: AbortSignal) {
      try {
        const reply = await pinned(
          bridge,
          scoped(signal),
          "POST",
          "/api",
          undefined,
          { devicetype: "stream3#live" },
          (res) => readJson(res, 16384),
        );
        const token =
          Array.isArray(reply) && record(record(reply[0]).success).username;
        if (typeof token !== "string" || !credential.test(token)) throw Error();
        return token;
      } catch {
        throw new RequestError(
          "Press the link button on the approved Hue bridge, then pair again.",
          422,
        );
      }
    },
    async catalog(bridge: HueCertificate, token: string, signal: AbortSignal) {
      try {
        return hueInventory(
          await pinned(
            bridge,
            scoped(signal),
            "GET",
            "/clip/v2/resource",
            token,
            undefined,
            (res) => readJson(res, 4 * 1024 * 1024),
          ),
        );
      } catch {
        throw new RequestError(
          "Could not list Hue devices. Check the certificate and bridge authorization.",
          422,
        );
      }
    },
    async watch(
      bridge: HueCertificate,
      token: string,
      signal: AbortSignal,
      receive: (event: Event) => Promise<void>,
    ) {
      await pinned(
        bridge,
        signal,
        "GET",
        "/eventstream/clip/v2",
        token,
        undefined,
        async (res) => {
          if (!res.headers["content-type"]?.startsWith("text/event-stream"))
            throw Error("Expected Hue events");
          res.setTimeout(120000, () => res.destroy());
          res.setEncoding("utf8");
          let pending = "";
          for await (const chunk of res) {
            pending += chunk;
            const blocks = pending.split(/\r?\n\r?\n/u);
            pending = blocks.pop()!;
            if (pending.length > 262144) throw Error("Hue event too large");
            for (const block of blocks) {
              if (block.length > 262144) throw Error("Hue event too large");
              const data = block
                .split(/\r?\n/u)
                .filter((line) => line.startsWith("data:"))
                .map((line) => line.slice(5))
                .join("\n");
              if (data)
                for (const event of hueSwitchUpdates(JSON.parse(data))) {
                  signal.throwIfAborted();
                  await receive(event);
                }
            }
          }
        },
      );
    },
    async apply(
      binding: HueApproval,
      token: string,
      input: CommunityRequestInput,
      signal: AbortSignal,
    ): Promise<CommunityRequestOutput> {
      let dispatched = false;
      try {
        const cmd = hueTarget(binding, input);
        if (cmd.type === "resources")
          return {
            status: 200,
            fields: {
              ...resourceSnapshot(binding.resources),
              resources: [...binding.resources],
            },
          };
        const result = await pinned(
          binding,
          scoped(signal),
          "PUT",
          "/clip/v2/resource/light/" + cmd.light,
          token,
          lampUpdate(cmd),
          (res) => readJson(res, 16384),
          () => {
            dispatched = true;
          },
        );
        const rows = resources(result);
        if (
          rows.length !== 1 ||
          rows[0]?.rtype !== "light" ||
          rows[0].rid !== cmd.light
        )
          throw Error("Incomplete acknowledgement");
        return { status: 200, fields: { confirmed: true } };
      } catch {
        throw new OperationError(
          dispatched ? "unknown" : "failure",
          dispatched
            ? "Hue did not confirm this change. Inspect the lamp before retrying."
            : "Check Hue approval, certificate, key and lamp settings.",
        );
      }
    },
  };
}
