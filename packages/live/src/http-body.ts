import type { IncomingMessage } from "node:http";
import { RequestError } from "@stream3/workflows/errors";

export async function bodyText(req: IncomingMessage, limit: number) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part);
    size += chunk.length;
    if (size > limit) throw new RequestError("Request too large", 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}
export async function readBody(req: IncomingMessage, limit = 256000) {
  const text = await bodyText(req, limit);
  return text ? JSON.parse(text) : {};
}
