/** Five-field cron. Lists, inclusive ranges and steps use the local calendar in an explicit IANA zone. */
function parseField(
  text: string,
  min: number,
  max: number,
): Set<number> | undefined {
  const result = new Set<number>();
  for (const part of text.split(",")) {
    const match = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!match) return;
    const step = match[2] === undefined ? 1 : Number(match[2]);
    if (step < 1 || step > max - min + 1) return;
    const bounds =
      match[1] === "*" ? [min, max] : match[1].split("-").map(Number);
    const low = bounds[0],
      high = bounds[1] ?? (match[2] ? max : low);
    if (low < min || high > max || high < low) return;
    for (let value = low; value <= high; value += step) result.add(value);
  }
  return result;
}
function parse(expression: string) {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5 || expression.length > 200) return;
  const fields = [
    [0, 59],
    [0, 23],
    [1, 31],
    [1, 12],
    [0, 7],
  ].map(([min, max], index) => parseField(parts[index], min, max));
  if (fields.some((field) => !field)) return;
  return { fields: fields as Set<number>[], parts };
}
export const validCronExpression = (expression: string) =>
  parse(expression) !== undefined;
export function validCronTimezone(timezone: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}
export function cronMatches(
  expression: string,
  timezone: string,
  at: number,
): boolean {
  return matcher(expression, timezone)(at);
}
function matcher(expression: string, timezone: string) {
  const schedule = parse(expression);
  if (!schedule) return () => false;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    minute: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
    day: "numeric",
    month: "numeric",
    weekday: "short",
  });
  return (at: number) => {
    const values = Object.fromEntries(
      formatter
        .formatToParts(new Date(at))
        .map(({ type, value }) => [type, value]),
    );
    const [minute, hour, day, month, weekday] = schedule.fields;
    const week = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
      values.weekday,
    );
    const dayMatches = day.has(Number(values.day));
    const weekdayMatches = weekday.has(week) || (week === 0 && weekday.has(7));
    const calendarMatches =
      schedule.parts[2] === "*"
        ? weekdayMatches
        : schedule.parts[4] === "*"
          ? dayMatches
          : dayMatches || weekdayMatches;
    return (
      minute.has(Number(values.minute)) &&
      hour.has(Number(values.hour)) &&
      month.has(Number(values.month)) &&
      calendarMatches
    );
  };
}
type Schedule = {
  expression: string;
  timezone: string;
  missed?: "skip" | "coalesce" | "catch-up";
  first?: "match" | "wait";
  liveOnly?: boolean;
};
/** Cursors are absolute minutes. DST folds have two distinct instants and skipped wall times have none.
 * Limit recovery to one day and at most 16 admissions per transaction. */
export function cronWindow(
  schedule: Schedule,
  last: number | undefined,
  now: number,
  live?: boolean,
) {
  const minute = Math.floor(now / 60000);
  const due: number[] = [];
  if (last !== undefined && minute <= last)
    return { cursor: last, due, expired: 0 };
  if (
    (schedule.liveOnly && live !== true) ||
    (last === undefined && schedule.first !== "match")
  )
    return { cursor: minute, due, expired: 0 };
  const missed = schedule.missed ?? "skip";
  const start = last === undefined || missed === "skip" ? minute : last + 1;
  const first = Math.max(start, minute - 1439);
  const expired = first - start;
  const match = matcher(schedule.expression, schedule.timezone);
  if (missed === "coalesce") {
    for (let i = minute; i >= first; i--)
      if (match(i * 60000)) {
        due.push(i * 60000);
        break;
      }
  } else {
    for (let i = first; i <= minute; i++) {
      if (match(i * 60000)) due.push(i * 60000);
      if (due.length === 16) return { cursor: i, due, expired };
    }
  }
  return { cursor: minute, due, expired };
}
