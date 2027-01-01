import { createHash } from "node:crypto";
import { RequestError } from "@stream3/workflows/errors";
import { sql } from "drizzle-orm";
export const receiptId = (value: string, kind: "award" | "spend" | "bulk") => {
  const id = value.trim();
  if (
    !id ||
    id.length > 512 ||
    Array.from(id).some(
      (character) =>
        character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    throw new RequestError(
      `Use a nonempty ${kind} ID up to 512 characters without control characters.`,
      422,
    );
  return id;
};
export const integer = (value: string, signed = false) => {
  if (!/^-?\d+$/.test(value.trim()))
    throw new RequestError("Enter an integer point amount.", 422);
  const number = Number(value);
  if (!Number.isSafeInteger(number) || (!signed && number < 0))
    throw new RequestError(
      "Point amounts must be safe integers; balances cannot be negative.",
      422,
    );
  return number;
};
export const checkedBalance = (value: number) => {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new RequestError(
      "Point balance exceeds its bounds or has insufficient funds.",
      409,
    );
  return value;
};
export const multiplierValue = (value: string) => {
  const number = Number(value);
  if (!value.trim() || !Number.isFinite(number) || number < 0 || number > 1000)
    throw new RequestError("Use a multiplier from 0 to 1000.", 422);
  return number;
};
export const fingerprint = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const cutoffOperator = {
  "at-least": sql`>=`,
  "at-most": sql`<=`,
  above: sql`>`,
  below: sql`<`,
};
export function checkedRefundRoom(balance: number, pending: number) {
  if (!Number.isSafeInteger(balance + pending))
    throw new RequestError(
      "This credit leaves too little room to refund reserved points. Settle the reservations first.",
      409,
    );
}
export function exactUserId(userId: string) {
  if (
    !userId.trim() ||
    Buffer.byteLength(userId) > 200 ||
    Array.from(userId).some(
      (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
    )
  )
    throw new RequestError("Enter an exact platform user ID.", 422);
}
export function effectiveMultiplier(
  user: number,
  highest: number | undefined,
  count: number,
) {
  if (count > 256)
    throw new RequestError("Group multiplier capacity exceeded.", 409);
  return user * (highest ?? 1);
}
