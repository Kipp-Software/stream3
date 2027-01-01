/** Parse canonical decimal text without rounding an unsafe integer through Number. */
export function parseWholeDecimal(
  value: number | string,
  label: string,
): number {
  let integer: bigint;
  if (typeof value === "string") {
    if (!/^-?(0|[1-9][0-9]*)$/.test(value))
      throw new Error(`${label} must resolve to a whole decimal integer.`);
    integer = BigInt(value);
  } else {
    if (!Number.isSafeInteger(value))
      throw new Error(`${label} must be a safe whole integer.`);
    integer = BigInt(value);
  }
  if (
    integer < BigInt(Number.MIN_SAFE_INTEGER) ||
    integer > BigInt(Number.MAX_SAFE_INTEGER)
  )
    throw new Error(`${label} must be a signed safe integer.`);
  return Number(integer);
}
