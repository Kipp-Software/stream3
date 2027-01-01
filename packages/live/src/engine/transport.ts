import * as Schema from "effect/Schema";
import { createHmac, timingSafeEqual } from "node:crypto";

// Private IDs only. Discovery cannot supply a path, URL, hostname or port.
export const engineProtocol = 1;
export const engineOutputProtocol = 1;
export const EngineAddressSchema = Schema.String.check(
  Schema.isMaxLength(39),
  Schema.isPattern(/^engine:[0-9a-f]{32}$/),
);
export const EngineSecretSchema = Schema.String.check(
  Schema.isMaxLength(64),
  Schema.isPattern(/^[0-9a-f]{64}$/),
);
export const isEngineToken = Schema.is(EngineSecretSchema);
export const frameLimit = 8 * 1024 * 1024;
export const writeLimit = 2 * frameLimit;
export const enginePath = (address: string) => {
  if (!Schema.is(EngineAddressSchema)(address))
    throw new Error("Invalid local production endpoint.");
  const id = address.slice(7);
  return process.platform === "win32"
    ? "\\\\.\\pipe\\stream3-engine-" + id
    : "/tmp/stream3-engine-" + id + "/control.sock";
};

export function engineProof(
  role: "client" | "server",
  address: string,
  secret: string,
  challenge: string,
  nonce: string,
  subscriptions: number,
) {
  return createHmac("sha256", secret)
    .update(
      [
        "stream3",
        engineProtocol,
        role,
        address.slice(7),
        challenge,
        nonce,
        subscriptions,
      ].join(":"),
    )
    .digest("hex");
}

export function matchesEngineProof(provided: unknown, expected: string) {
  return (
    isEngineToken(provided) &&
    timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
  );
}

export function encodeFrame(value: object) {
  const text = JSON.stringify(value);
  const size = Buffer.byteLength(text);
  if (size > frameLimit)
    throw new Error("The production engine request is too large.");
  const frame = Buffer.allocUnsafe(size + 4);
  frame.writeUInt32BE(size, 0);
  frame.write(text, 4);
  return frame;
}

export type Packet = Record<string, unknown>;
export const isPacket = (value: unknown): value is Packet =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export class FrameReader {
  private readonly header = Buffer.allocUnsafe(4);
  private readonly utf8 = new TextDecoder("utf-8", { fatal: true });
  private offset = 0;
  private payload?: Buffer;

  // One header and at most one payload per reader, even for byte-at-a-time
  // delivery. A single chunk may contain zero, one, or several whole frames.
  read(chunk: Buffer, accept: (packet: Packet) => void) {
    for (let i = 0; i < chunk.length;) {
      const target = this.payload ?? this.header;
      const n = Math.min(chunk.length - i, target.length - this.offset);
      chunk.copy(target, this.offset, i, i + n);
      i += n;
      this.offset += n;
      if (this.offset !== target.length) continue;
      this.offset = 0;
      if (this.payload) {
        this.payload = undefined;
        const data: unknown = JSON.parse(this.utf8.decode(target));
        if (!isPacket(data)) throw new Error("Invalid engine packet");
        accept(data);
      } else {
        const size = this.header.readUInt32BE();
        if (!size || size > frameLimit)
          throw new Error("Invalid engine packet size");
        this.payload = Buffer.allocUnsafe(size);
      }
    }
  }
}
