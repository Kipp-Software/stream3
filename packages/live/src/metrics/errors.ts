import type { AutomationInputAdmissionError } from "../activity-journal.ts";
import * as Data from "effect/Data";
export class MetricsError extends Data.TaggedError("MetricsError")<{
  readonly message: string;
  readonly retryable?: boolean;
  readonly persistence?: true;
  readonly admissionReason?: AutomationInputAdmissionError["reason"];
}> {}
export class SourceError extends Data.TaggedError("SourceError")<{
  readonly reason:
    | "auth"
    | "permission"
    | "rate-limit"
    | "quota"
    | "network"
    | "invalid-data"
    | "configuration";
  readonly message: string;
  readonly retryAfterMs?: number;
}> {}
