/** RFC3339 timestamps with explicit offset and calendar validation; preserves source text. */
export function isProviderTimestamp(value: string): boolean {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:[Zz]|([+-])(\d{2}):(\d{2}))$/.exec(
      value,
    );
  if (!match) return false;
  const [, y, m, d, h, minute, second, , offsetHour, offsetMinute] = match;
  const year = Number(y),
    month = Number(m),
    day = Number(d);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= days[month - 1]! &&
    Number(h) <= 23 &&
    Number(minute) <= 59 &&
    Number(second) <= 59 &&
    Number(offsetHour ?? 0) <= 23 &&
    Number(offsetMinute ?? 0) <= 59 &&
    Number.isFinite(Date.parse(value))
  );
}

/** Input has passed RFC3339 calendar validation. Keep fractional ordering before JSON conversion. */
export function providerInstantNanoseconds(value: string): bigint {
  const fraction = /\.(\d{1,9})/.exec(value)?.[1] ?? "";
  const whole = value.replace(/\.\d{1,9}/, "");
  return BigInt(Date.parse(whole)) * 1000000n + BigInt(fraction.padEnd(9, "0"));
}
