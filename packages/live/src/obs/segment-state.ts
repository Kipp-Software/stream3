import type { SegmentReceipt } from "@stream3/contracts";

export type SegmentChange = SegmentReceipt["changes"][number];

/** OBS round-trips floats with limited precision. Tracks are sets, not sequences. */
export function sameObsValue(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number")
    return Math.abs(a - b) < 0.001;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value) => b.includes(value));
  return JSON.stringify(a) === JSON.stringify(b);
}

export function settleChange(
  receipt: SegmentReceipt,
  index: number,
  status: SegmentChange["status"],
): SegmentReceipt {
  return {
    ...receipt,
    changes: receipt.changes.map((change, i) =>
      i === index ? { ...change, status } : change,
    ),
  };
}

export type ReturnDecision = "complete" | "restore" | "preserve";
export function decideReturn(
  change: SegmentChange,
  observation:
    | { kind: "missing" }
    | { kind: "value"; value: string | number | boolean },
): ReturnDecision {
  switch (change.status) {
    case "restored":
    case "preserved":
      return "complete";
    case "pending":
    case "applied":
      return observation.kind === "value" &&
        sameObsValue(observation.value, change.after)
        ? "restore"
        : "preserve";
    default:
      return unreachable(change.status);
  }
}
export function unreachable(value: never): never {
  throw new Error(`Unexpected production state: ${String(value)}`);
}
