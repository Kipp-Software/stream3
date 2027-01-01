/** Numeric aliases must preserve the exact canonical decimal minor-unit value. */
export function charityMajorAmount(value: number, scale: number): number {
  const minor = BigInt(value),
    unit = 10n ** BigInt(scale);
  const decimal =
    scale === 0
      ? minor.toString()
      : `${minor / unit}.${(minor % unit).toString().padStart(scale, "0")}`;
  const major = Number(decimal);
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(major.toString());
  if (!match) throw Error("Invalid charity amount representation.");
  const fraction = match[2] ?? "";
  const coefficient = BigInt(match[1] + fraction);
  const exponent = Number(match[3] ?? 0) - fraction.length + scale;
  let restored: bigint;
  if (exponent >= 0) restored = coefficient * 10n ** BigInt(exponent);
  else {
    const divisor = 10n ** BigInt(-exponent);
    if (coefficient % divisor !== 0n)
      throw Error("Charity amount cannot round-trip exactly.");
    restored = coefficient / divisor;
  }
  if (restored !== minor)
    throw Error("Charity amount cannot round-trip exactly.");
  return major;
}
